# app/routes/document_routes.py
import json
import os
import hashlib
import traceback
import unicodedata
import time
from contextlib import nullcontext
import aiofiles
import aiofiles.os
from shutil import copyfileobj
from typing import List, Iterable, TYPE_CHECKING, Literal, Optional
from concurrent.futures import ThreadPoolExecutor
from fastapi import (
    APIRouter,
    Request,
    Response,
    UploadFile,
    HTTPException,
    File,
    Form,
    Body,
    Query,
    status,
)
from langchain_core.documents import Document
from langchain_core.runnables import run_in_executor
from langchain_text_splitters import RecursiveCharacterTextSplitter
from functools import lru_cache, partial
import asyncio

if TYPE_CHECKING:
    from app.services.vector_store.async_pg_vector import AsyncPgVector
    from langchain_community.vectorstores.pgvector import PGVector as PgVector

from app.config import (
    logger,
    vector_store,
    RAG_UPLOAD_DIR,
    CHUNK_SIZE,
    CHUNK_OVERLAP,
    EMBEDDING_BATCH_SIZE,
)
from app.constants import ERROR_MESSAGES
from app.models import (
    StoreDocument,
    QueryRequestBody,
    DocumentResponse,
    QueryMultipleBody,
)
from app.services.vector_store.async_pg_vector import AsyncPgVector
from app.utils.document_loader import (
    get_loader,
    clean_text,
    process_documents,
    cleanup_temp_encoding_file,
)
from app.utils.pii_presidio import anonymize_text_if_enabled
from app.utils.pii_presidio import anonymize_text_if_enabled_with_stats
from app.utils.content_safety import (
    content_safety_detection,
    CONTENT_SAFETY_MAX_TEXT_CHARS,
    ContentSafetyError,
    ContentSafetyViolation,
)
from app.utils.lang_detect import (
    apply_inferred_en_fr_language,
    detect_en_or_fr_from_text,
)
from app.utils.health import is_health_ok
from app.utils.rag_perf import (
    REQUEST_TOTAL_STAGE,
    RAGPerformanceTrace,
    compact_text,
    emit_rag_perf_log,
)
from app.utils.service_metering import attach_service_usage_header
from app.utils.tbs_policy_crawl import tbs_policies_links_ordered_list
from app.preprocessor.crawler_extract_list import crawler_extract_list_of_urls

from pydantic import BaseModel, HttpUrl
from urllib.parse import urlparse
import trafilatura
import re

ALLOWED_HOSTS = {
    "www.tbs-sct.canada.ca",
    "tbs-sct.canada.ca",
    "www.canada.ca",
    "canada.ca",
}

# Load Env
ENV_AZ_STORAGE_ACCOUNT = os.getenv("AZURE_STORAGE_ACCOUNT")
ENV_AZ_STORAGE_CONN_STR = os.getenv("AZURE_STORAGE_CONNECTION_STR")

from azure.identity import DefaultAzureCredential
from azure.storage.blob import BlobServiceClient

class Crawler(BaseModel):
    base_url: str
    index_url: str

class CrawlerDefinition(BaseModel):
    name: str
    base_url: str
    document_selector: str
    doc_section_selector: str


class ExportLocalFile(BaseModel):
    """Configuration for saving files locally before uploading."""
    path: str = "/"
    enabled: str = "false"


class EmbedUrlRequest(BaseModel):
    container_name: str = ""
    path: str = ""
    extract_format: Literal["markdown", "json"] = "markdown"
    policy_urls: Optional[List[HttpUrl]] = None
    policy_crawler: Optional[Crawler] = None
    crawler_definition: Optional[CrawlerDefinition] = None
    export_local_file: Optional[ExportLocalFile] = None
    azure_blob_upload_enabled: Optional[str] = "true"

router = APIRouter()
EMPTY_EXTRACTED_TEXT_DETAIL = "The uploaded file did not contain any extractable text."


def _elapsed_seconds(start_time: float) -> float:
    """Return elapsed monotonic time in seconds."""
    return time.monotonic() - start_time


def calculate_num_batches(total: int, batch_size: int) -> int:
    """Calculate the number of batches needed to process total items."""
    if batch_size <= 0:
        return 1
    return (total + batch_size - 1) // batch_size


def get_user_id(request: Request, entity_id: str = None) -> str:
    """Extract user ID from request or entity_id."""
    if not hasattr(request.state, "user"):
        return entity_id if entity_id else "public"
    else:
        return entity_id if entity_id else request.state.user.get("id")


def _iter_nonempty_page_content(documents: Iterable[Document]):
    """Yield document content that contains non-whitespace text."""
    for doc in documents:
        content = getattr(doc, "page_content", None)
        if isinstance(content, str) and content.strip():
            yield content


def _collect_content_safety_text(
    documents: Iterable[Document], max_chars: int = CONTENT_SAFETY_MAX_TEXT_CHARS
) -> str:
    """
    Collect only the text needed for Content Safety checks.

    This avoids concatenating an entire large corpus when the downstream API only
    needs a bounded sample.
    """
    parts: list[str] = []
    total_chars = 0

    for content in _iter_nonempty_page_content(documents):
        if parts:
            if total_chars >= max_chars - 1:
                break
            parts.append("\n")
            total_chars += 1

        remaining = max_chars - total_chars
        if remaining <= 0:
            break

        chunk = content[:remaining]
        if not chunk:
            break

        parts.append(chunk)
        total_chars += len(chunk)
        if len(chunk) < len(content):
            break

    return "".join(parts)


def _sum_document_chars(documents: Iterable[Document]) -> int:
    """Return the total number of text characters across documents."""
    total = 0
    for doc in documents:
        content = getattr(doc, "page_content", None)
        if isinstance(content, str):
            total += len(content)
    return total


def _get_cached_query_embedding_with_perf(
    query: str,
    perf: RAGPerformanceTrace | None = None,
):
    """Resolve a cached query embedding while recording cache behavior and timing."""
    cache_info = getattr(get_cached_query_embedding, "cache_info", None)
    before = cache_info() if cache_info else None
    cache_hit = False
    stage_cm = (
        perf.stage("query_embedding", query_length=len(query))
        if perf
        else nullcontext(None)
    )
    with stage_cm as stage:
        embedding = get_cached_query_embedding(query)
        after = cache_info() if cache_info else None
        cache_hit = bool(before and after and after.hits > before.hits)
        if stage is not None:
            stage.set(
                cache_hit=cache_hit,
                embedding_dimensions=len(embedding) if embedding is not None else 0,
            )
    if perf:
        perf.set_attributes(
            query_embedding_cache_hit=cache_hit,
            embedding_dimensions=len(embedding) if embedding is not None else 0,
        )
    return embedding


def _ensure_extractable_text(text: str, *, file_id: str, context: str) -> None:
    """Raise a user-facing error when a file loads but produces no usable text."""
    if text.strip():
        return

    logger.warning("No extractable text found during %s | file_id=%s", context, file_id)
    raise HTTPException(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        detail=EMPTY_EXTRACTED_TEXT_DETAIL,
    )


async def save_upload_file_async(
    file: UploadFile,
    temp_file_path: str,
    perf: RAGPerformanceTrace | None = None,
) -> float:
    """Save uploaded file asynchronously."""
    start_time = time.monotonic()
    total_bytes = 0
    stage_cm = (
        perf.stage(
            "upload_save",
            filename=file.filename,
            destination_path=temp_file_path,
        )
        if perf
        else nullcontext(None)
    )
    with stage_cm as stage:
        try:
            async with aiofiles.open(temp_file_path, "wb") as temp_file:
                chunk_size = 64 * 1024  # 64 KB
                while content := await file.read(chunk_size):
                    total_bytes += len(content)
                    await temp_file.write(content)
            duration_s = _elapsed_seconds(start_time)
            logger.info(
                "Saved uploaded file | Path: %s | Bytes: %d | Duration: %.2fs",
                temp_file_path,
                total_bytes,
                duration_s,
            )
            if stage is not None:
                stage.set(total_bytes=total_bytes, chunk_size_bytes=chunk_size)
            if perf:
                perf.set_attributes(file_size_bytes=total_bytes)
            return duration_s
        except Exception as e:
            logger.error(
                "Failed to save uploaded file | Path: %s | Error: %s | Traceback: %s",
                temp_file_path,
                str(e),
                traceback.format_exc(),
            )
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail=f"Failed to save the uploaded file. Error: {str(e)}",
            )


def save_upload_file_sync(file: UploadFile, temp_file_path: str) -> float:
    """Save uploaded file synchronously."""
    start_time = time.monotonic()
    try:
        with open(temp_file_path, "wb") as temp_file:
            copyfileobj(file.file, temp_file)
        return _elapsed_seconds(start_time)
    except Exception as e:
        logger.error(
            "Failed to save uploaded file | Path: %s | Error: %s | Traceback: %s",
            temp_file_path,
            str(e),
            traceback.format_exc(),
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Failed to save the uploaded file. Error: {str(e)}",
        )


async def load_file_content(
    filename: str,
    content_type: str,
    file_path: str,
    executor,
    ocr_executor=None,
    perf: RAGPerformanceTrace | None = None,
) -> tuple:
    """Load file content using appropriate loader."""
    stage_cm = (
        perf.stage(
            "file_load",
            filename=filename,
            content_type=content_type,
        )
        if perf
        else nullcontext(None)
    )
    with stage_cm as stage:
        start_time = time.monotonic()
        loader, known_type, file_ext = get_loader(filename, content_type, file_path)
        should_use_ocr_executor = (
            getattr(loader, "uses_ocr_executor", False) and ocr_executor is not None
        )
        loader_executor = ocr_executor if should_use_ocr_executor else executor
        executor_name = "ocr" if should_use_ocr_executor else "default"
        file_size = os.path.getsize(file_path) if os.path.exists(file_path) else -1
        logger.info(
            "Loading file content | Filename: %s | Content-Type: %s | Extension: %s | Size: %d | Loader: %s | Executor: %s",
            filename,
            content_type,
            file_ext,
            file_size,
            loader.__class__.__name__,
            executor_name,
        )
        data = await run_in_executor(loader_executor, loader.load)
        nonempty_docs = sum(
            1
            for doc in data
            if isinstance(getattr(doc, "page_content", None), str) and doc.page_content.strip()
        )
        total_chars = sum(
            len(doc.page_content.strip())
            for doc in data
            if isinstance(getattr(doc, "page_content", None), str)
        )
        duration_s = _elapsed_seconds(start_time)
        logger.info(
            "Loaded file content | Filename: %s | Docs: %d | Nonempty Docs: %d | Text Chars: %d | Duration: %.2fs",
            filename,
            len(data),
            nonempty_docs,
            total_chars,
            duration_s,
        )
        logger.info(
            "Ingest timing | Stage: document_load | Filename: %s | Duration: %.2fs",
            filename,
            duration_s,
        )
        if stage is not None:
            stage.set(
                loader_name=loader.__class__.__name__,
                executor_name=executor_name,
                file_extension=file_ext,
                file_size_bytes=file_size,
                known_type=known_type,
                loaded_docs=len(data),
                nonempty_docs=nonempty_docs,
                text_chars=total_chars,
            )
        if perf:
            perf.set_attributes(
                loader_name=loader.__class__.__name__,
                loader_executor=executor_name,
                file_extension=file_ext,
                known_type=known_type,
                file_size_bytes=file_size,
                loaded_docs_count=len(data),
                loaded_text_chars=total_chars,
            )

        # Clean up temporary UTF-8 file if it was created for encoding conversion
        cleanup_temp_encoding_file(loader)

        return data, known_type, file_ext


def _merge_numeric_metrics(
    target: dict[str, float | int | bool],
    updates: dict[str, float | int | bool],
) -> None:
    """Accumulate numeric metrics without losing existing non-numeric fields."""
    for key, value in updates.items():
        if isinstance(value, bool):
            target[key] = value
        elif isinstance(value, (int, float)):
            current = target.get(key, 0)
            if isinstance(current, (int, float)) and not isinstance(current, bool):
                target[key] = current + value
            else:
                target[key] = value
        else:
            target[key] = value


def _redact_upload_text_with_stats(
    text: str, language: Optional[str]
) -> tuple[str, dict[str, int]]:
    redacted, stats = anonymize_text_if_enabled_with_stats(text, language=language)
    return redacted, stats.as_dict(prefix="pii")


def _prepare_loaded_documents_for_ingest_sync(
    data: Iterable[Document],
) -> tuple[List[Document], dict[str, float | int]]:
    """Materialize loaded docs once and infer a shared language hint."""
    started = time.perf_counter()
    data_list = list(data)
    input_doc_count = len(data_list)
    input_text_chars = _sum_document_chars(data_list)
    apply_inferred_en_fr_language(data_list)
    return data_list, {
        "input_doc_count": input_doc_count,
        "input_text_chars": input_text_chars,
        "language_detection_ms": round((time.perf_counter() - started) * 1000, 3),
    }


def _collect_redacted_content_safety_text_sync(
    documents: Iterable[Document],
    *,
    clean_content: bool,
    max_chars: int = CONTENT_SAFETY_MAX_TEXT_CHARS,
) -> tuple[str, dict[str, float | int]]:
    """Collect a bounded, redacted sample for the fail-closed safety gate."""
    started = time.perf_counter()
    text_parts = []
    total_chars = 0
    metrics: dict[str, float | int] = {
        "safety_sample_source_chars": 0,
        "safety_sample_redacted_chars": 0,
        "safety_sample_pii_segment_count": 0,
    }

    for doc in documents:
        content = getattr(doc, "page_content", None)
        if not isinstance(content, str) or not content.strip():
            continue
        if clean_content:
            content = clean_text(content)
        if not content.strip():
            continue

        remaining = max_chars - total_chars
        if text_parts:
            if remaining <= 1:
                break
            text_parts.append("\n")
            total_chars += 1
            remaining -= 1
        if remaining <= 0:
            break

        sample = content[:remaining]
        lang = (doc.metadata or {}).get("language")
        redacted, pii_metrics = _redact_upload_text_with_stats(
            sample, str(lang) if lang is not None else None
        )
        redacted = redacted[:remaining]
        text_parts.append(redacted)
        total_chars += len(redacted)
        metrics["safety_sample_source_chars"] += len(sample)
        metrics["safety_sample_redacted_chars"] += len(redacted)
        metrics["safety_sample_pii_segment_count"] += int(
            pii_metrics.get("pii_segment_count", 0)
        )
        if len(sample) < len(content):
            break

    metrics["safety_sample_build_ms"] = round((time.perf_counter() - started) * 1000, 3)
    return "".join(text_parts), metrics


def _extract_text_from_documents_with_metrics(
    documents: Iterable[Document], file_ext: str
) -> tuple[str, dict[str, float | int]]:
    """Extract and redact text without building a full pre-redaction string."""
    started = time.perf_counter()
    data_list, language_metrics = _prepare_loaded_documents_for_ingest_sync(documents)
    text_parts: list[str] = []
    metrics: dict[str, float | int] = {
        **language_metrics,
        "pii_redaction_ms": 0,
        "pii_doc_count": 0,
        "pii_input_chars": 0,
        "pii_output_chars": 0,
        "pii_segment_count": 0,
        "pii_redaction_call_count": 0,
    }

    for doc in data_list:
        content = getattr(doc, "page_content", None)
        if not isinstance(content, str):
            continue
        if file_ext == "pdf":
            content = clean_text(content)
        lang = (doc.metadata or {}).get("language")
        pii_started = time.perf_counter()
        redacted, pii_metrics = _redact_upload_text_with_stats(
            content, str(lang) if lang is not None else None
        )
        metrics["pii_redaction_ms"] += round(
            (time.perf_counter() - pii_started) * 1000, 3
        )
        if content:
            metrics["pii_doc_count"] += 1
        _merge_numeric_metrics(metrics, pii_metrics)
        text_parts.append(redacted)

    text = "\n".join(text_parts)
    metrics["extract_text_total_ms"] = round((time.perf_counter() - started) * 1000, 3)
    metrics["extract_text_chars"] = len(text)
    return text, metrics


def extract_text_from_documents(documents: List[Document], file_ext: str) -> str:
    """Extract text content from loaded documents."""
    return _extract_text_from_documents_with_metrics(documents, file_ext)[0]


async def cleanup_temp_file_async(file_path: str) -> None:
    """Clean up temporary file asynchronously."""
    try:
        await aiofiles.os.remove(file_path)
    except Exception as e:
        logger.error(
            "Failed to remove temporary file | Path: %s | Error: %s | Traceback: %s",
            file_path,
            str(e),
            traceback.format_exc(),
        )


@router.get("/ids")
async def get_all_ids(request: Request):
    try:
        if isinstance(vector_store, AsyncPgVector):
            ids = await vector_store.get_all_ids(executor=request.app.state.thread_pool)
        else:
            ids = vector_store.get_all_ids()

        return list(set(ids))
    except HTTPException as http_exc:
        logger.error(
            "HTTP Exception in get_all_ids | Status: %d | Detail: %s",
            http_exc.status_code,
            http_exc.detail,
        )
        raise http_exc
    except Exception as e:
        logger.error(
            "Failed to get all IDs | Error: %s | Traceback: %s",
            str(e),
            traceback.format_exc(),
        )
        raise HTTPException(status_code=500, detail=str(e))


@router.get("/health")
async def health_check():
    try:
        if await is_health_ok():
            return {"status": "UP"}
        else:
            logger.error("Health check failed")
            return {"status": "DOWN"}, 503
    except Exception as e:
        logger.error(
            "Error during health check | Error: %s | Traceback: %s",
            str(e),
            traceback.format_exc(),
        )
        return {"status": "DOWN", "error": str(e)}, 503


@router.get("/documents", response_model=list[DocumentResponse])
async def get_documents_by_ids(request: Request, ids: list[str] = Query(...)):
    try:
        if isinstance(vector_store, AsyncPgVector):
            existing_ids = await vector_store.get_filtered_ids(
                ids, executor=request.app.state.thread_pool
            )
            documents = await vector_store.get_documents_by_ids(
                ids, executor=request.app.state.thread_pool
            )
        else:
            existing_ids = vector_store.get_filtered_ids(ids)
            documents = vector_store.get_documents_by_ids(ids)

        # Ensure all requested ids exist
        if not all(id in existing_ids for id in ids):
            raise HTTPException(status_code=404, detail="One or more IDs not found")

        # Ensure documents list is not empty
        if not documents:
            raise HTTPException(
                status_code=404, detail="No documents found for the given IDs"
            )

        return documents
    except HTTPException as http_exc:
        logger.error(
            "HTTP Exception in get_documents_by_ids | Status: %d | Detail: %s",
            http_exc.status_code,
            http_exc.detail,
        )
        raise http_exc
    except Exception as e:
        logger.error(
            "Error getting documents by IDs | IDs: %s | Error: %s | Traceback: %s",
            ids,
            str(e),
            traceback.format_exc(),
        )
        raise HTTPException(status_code=500, detail=str(e))


@router.delete("/documents")
async def delete_documents(request: Request, document_ids: List[str] = Body(...)):
    try:
        if isinstance(vector_store, AsyncPgVector):
            existing_ids = await vector_store.get_filtered_ids(
                document_ids, executor=request.app.state.thread_pool
            )
            await vector_store.delete(
                ids=document_ids, executor=request.app.state.thread_pool
            )
        else:
            existing_ids = vector_store.get_filtered_ids(document_ids)
            vector_store.delete(ids=document_ids)

        if not all(id in existing_ids for id in document_ids):
            raise HTTPException(status_code=404, detail="One or more IDs not found")

        file_count = len(document_ids)
        return {
            "message": f"Documents for {file_count} file{'s' if file_count > 1 else ''} deleted successfully"
        }
    except HTTPException as http_exc:
        logger.error(
            "HTTP Exception in delete_documents | Status: %d | Detail: %s",
            http_exc.status_code,
            http_exc.detail,
        )
        raise http_exc
    except Exception as e:
        logger.error(
            "Failed to delete documents | IDs: %s | Error: %s | Traceback: %s",
            document_ids,
            str(e),
            traceback.format_exc(),
        )
        raise HTTPException(status_code=500, detail=str(e))


# Cache the embedding function with LRU cache
@lru_cache(maxsize=128)
def get_cached_query_embedding(query: str):
    return vector_store.embedding_function.embed_query(query)


@router.post("/query")
async def query_embeddings_by_file_id(
    body: QueryRequestBody,
    request: Request,
    response: Response,
):
    perf = RAGPerformanceTrace()
    perf.set_attributes(
        component="standard_upload_rag",
        operation="query_single_file",
        request_path="/query",
        file_id=body.file_id,
        k=body.k,
        question_preview=compact_text(body.query),
        query_length=len(body.query),
    )
    if not hasattr(request.state, "user"):
        user_authorized = body.entity_id if body.entity_id else "public"
    else:
        user_authorized = (
            body.entity_id if body.entity_id else request.state.user.get("id")
        )

    authorized_documents = []

    try:
        with perf.stage(REQUEST_TOTAL_STAGE):
            embedding = _get_cached_query_embedding_with_perf(body.query, perf)

            with perf.stage(
                "vector_search",
                vector_store_type=type(vector_store).__name__,
                k=body.k,
            ) as stage:
                if isinstance(vector_store, AsyncPgVector):
                    documents = await vector_store.asimilarity_search_with_score_by_vector(
                        embedding,
                        k=body.k,
                        filter={"file_id": body.file_id},
                        executor=request.app.state.thread_pool,
                    )
                else:
                    documents = vector_store.similarity_search_with_score_by_vector(
                        embedding, k=body.k, filter={"file_id": body.file_id}
                    )
                stage.set(result_count=len(documents))

            with perf.stage(
                "authorization_check",
                candidate_result_count=len(documents),
            ) as stage:
                if not documents:
                    stage.set(authorized_result_count=0)
                    perf.set_attributes(
                        result_count=0,
                        authorized_result_count=0,
                    )
                    authorized_documents = []
                else:
                    document, score = documents[0]
                    doc_metadata = document.metadata
                    doc_user_id = doc_metadata.get("user_id")

                    if doc_user_id is None or doc_user_id == user_authorized:
                        authorized_documents = documents
                    else:
                        # If using entity_id and access denied, try again with user's actual ID
                        if body.entity_id and hasattr(request.state, "user"):
                            user_authorized = request.state.user.get("id")
                            if doc_user_id == user_authorized:
                                authorized_documents = documents
                            else:
                                if body.entity_id == doc_user_id:
                                    logger.warning(
                                        f"Entity ID {body.entity_id} matches document user_id but user {user_authorized} is not authorized"
                                    )
                                else:
                                    logger.warning(
                                        f"Access denied for both entity ID {body.entity_id} and user {user_authorized} to document with user_id {doc_user_id}"
                                    )
                        else:
                            logger.warning(
                                f"Unauthorized access attempt by user {user_authorized} to a document with user_id {doc_user_id}"
                            )

                    stage.set(
                        authorized_result_count=len(authorized_documents),
                        doc_user_id=doc_user_id,
                    )
                    perf.set_attributes(
                        result_count=len(authorized_documents),
                        authorized_result_count=len(authorized_documents),
                    )
        perf.finish(status="ok")
        attach_service_usage_header(request, response, perf)
        emit_rag_perf_log(logger, perf)
        return authorized_documents

    except HTTPException as http_exc:
        perf.record_error(http_exc)
        perf.finish(status="error")
        emit_rag_perf_log(logger, perf)
        logger.error(
            "HTTP Exception in query_embeddings_by_file_id | Status: %d | Detail: %s",
            http_exc.status_code,
            http_exc.detail,
        )
        raise http_exc
    except Exception as e:
        perf.record_error(e)
        perf.finish(status="error")
        emit_rag_perf_log(logger, perf)
        logger.error(
            "Error in query embeddings | File ID: %s | Query: %s | Error: %s | Traceback: %s",
            body.file_id,
            body.query,
            str(e),
            traceback.format_exc(),
        )
        raise HTTPException(status_code=500, detail=str(e))


async def _process_documents_async_pipeline(
    documents: List[Document],
    file_id: str,
    vector_store: "AsyncPgVector",
    executor: "ThreadPoolExecutor",
    perf: RAGPerformanceTrace | None = None,
) -> List[str]:
    """
    Process documents in async batches with deterministic rollback on failure.

    Args:
        documents: List of Document objects to process
        file_id: Unique identifier for the file being processed
        vector_store: AsyncPgVector instance for document storage
        executor: ThreadPoolExecutor for concurrent operations

    Returns:
        List of document IDs that were successfully inserted
    """
    total_chunks = len(documents)
    if total_chunks == 0:
        return []

    all_ids: list[str] = []
    batch_durations_ms: list[float] = []
    effective_batch_size = EMBEDDING_BATCH_SIZE if EMBEDDING_BATCH_SIZE > 0 else total_chunks
    num_batches = calculate_num_batches(total_chunks, effective_batch_size)

    logger.info(
        "Starting async batch insertion for file %s: %d chunks with %d batch size",
        file_id,
        total_chunks,
        effective_batch_size,
    )

    for batch_idx in range(num_batches):
        start_idx = batch_idx * effective_batch_size
        end_idx = min(start_idx + effective_batch_size, total_chunks)
        batch_documents = documents[start_idx:end_idx]
        batch_ids = [file_id] * len(batch_documents)

        logger.info(
            "Inserting async batch %d/%d: chunks %d-%d (%d chunks)",
            batch_idx + 1,
            num_batches,
            start_idx,
            end_idx - 1,
            len(batch_documents),
        )

        try:
            batch_started = time.perf_counter()
            batch_result_ids = await vector_store.aadd_documents(
                batch_documents, ids=batch_ids, executor=executor
            )
            batch_durations_ms.append(
                round((time.perf_counter() - batch_started) * 1000, 3)
            )
            all_ids.extend(batch_result_ids)
        except Exception as e:
            logger.error(
                "Error processing async batch %d/%d for file %s: %s",
                batch_idx + 1,
                num_batches,
                file_id,
                e,
            )
            await _rollback_file_embeddings(
                file_id=file_id,
                vector_store_obj=vector_store,
                executor=executor,
            )
            raise

    logger.info(
        "Async batch insertion completed for file %s: %d embeddings created",
        file_id,
        len(all_ids),
    )
    if perf and batch_durations_ms:
        perf.set_attributes(
            batch_count=num_batches,
            batch_duration_total_ms=round(sum(batch_durations_ms), 3),
            batch_duration_avg_ms=round(sum(batch_durations_ms) / len(batch_durations_ms), 3),
            batch_duration_max_ms=max(batch_durations_ms),
        )

    return all_ids


async def _process_documents_batched_sync(
    documents: List[Document],
    file_id: str,
    vector_store: "PgVector",
    executor: "ThreadPoolExecutor",
    perf: RAGPerformanceTrace | None = None,
) -> List[str]:
    """
    Process documents in batches using synchronous vector store operations.

    Args:
        documents: List of Document objects to process
        file_id: Unique identifier for the file being processed
        vector_store: Synchronous PgVector instance for document storage
        executor: ThreadPoolExecutor for running sync operations

    Returns:
        List of document IDs that were successfully inserted
    """
    total_chunks = len(documents)
    if total_chunks == 0:
        return []

    all_ids = []
    effective_batch_size = EMBEDDING_BATCH_SIZE if EMBEDDING_BATCH_SIZE > 0 else total_chunks
    num_batches = calculate_num_batches(total_chunks, effective_batch_size)
    batch_durations_ms: list[float] = []

    logger.info(
        "Processing file %s with sync batching: %d batches of %d chunks each",
        file_id,
        num_batches,
        effective_batch_size,
    )

    loop = asyncio.get_running_loop()

    for batch_idx in range(num_batches):
        start_idx = batch_idx * effective_batch_size
        end_idx = min(start_idx + effective_batch_size, total_chunks)
        batch_documents = documents[start_idx:end_idx]
        batch_ids = [file_id] * len(batch_documents)

        logger.info(
            "Processing batch %d/%d: chunks %d-%d (%d chunks)",
            batch_idx + 1,
            num_batches,
            start_idx,
            end_idx - 1,
            len(batch_documents),
        )

        try:
            batch_started = time.perf_counter()
            # Wrap sync call in executor to avoid blocking the event loop
            batch_result_ids = await loop.run_in_executor(
                executor,
                lambda docs=batch_documents, ids=batch_ids: vector_store.add_documents(
                    documents=docs, ids=ids
                ),
            )
            batch_durations_ms.append(
                round((time.perf_counter() - batch_started) * 1000, 3)
            )
            all_ids.extend(batch_result_ids)

        except Exception as batch_error:
            logger.error("Batch %d failed: %s", batch_idx + 1, batch_error)

            logger.warning("Rolling back file %s due to batch failure", file_id)
            try:
                await loop.run_in_executor(
                    executor, lambda: vector_store.delete(ids=[file_id])
                )
                logger.info("Rollback completed for file %s", file_id)
            except Exception as rollback_error:
                logger.error(
                    "Rollback failed for file %s: %s", file_id, rollback_error
                )

            raise batch_error

    if perf and batch_durations_ms:
        perf.set_attributes(
            batch_count=num_batches,
            batch_duration_total_ms=round(sum(batch_durations_ms), 3),
            batch_duration_avg_ms=round(sum(batch_durations_ms) / len(batch_durations_ms), 3),
            batch_duration_max_ms=max(batch_durations_ms),
        )

    return all_ids


def generate_digest(page_content: str):
    try:
        hash_obj = hashlib.md5(page_content.encode("utf-8"))
    except UnicodeEncodeError:
        hash_obj = hashlib.md5(
            page_content.encode("utf-8", "ignore").decode("utf-8").encode("utf-8")
        )
    return hash_obj.hexdigest()


def _empty_prepare_metrics(
    *,
    input_doc_count: int = 0,
    input_text_chars: int = 0,
    language_detection_ms: float = 0,
    clean_content: bool = False,
) -> dict[str, float | int | bool]:
    return {
        "input_doc_count": input_doc_count,
        "input_text_chars": input_text_chars,
        "pii_doc_count": 0,
        "prepared_chunk_count": 0,
        "prepared_chunk_text_chars": 0,
        "language_detection_ms": language_detection_ms,
        "pii_redaction_ms": 0,
        "pii_input_chars": 0,
        "pii_output_chars": 0,
        "pii_segment_count": 0,
        "pii_redaction_call_count": 0,
        "text_split_ms": 0,
        "pdf_clean_ms": 0,
        "metadata_attach_ms": 0,
        "clean_content": clean_content,
        "total_prepare_ms": 0,
    }


def _prepared_batch_size() -> int:
    """Return 0 for legacy all-at-once insertion, otherwise configured batch size."""
    return EMBEDDING_BATCH_SIZE if EMBEDDING_BATCH_SIZE > 0 else 0


def _prepare_document_batches_sync(
    data: Iterable[Document],
    file_id: str,
    user_id: str,
    clean_content: bool,
) -> Iterable[tuple[Literal["batch", "done"], list[Document] | dict[str, float | int | bool]]]:
    """
    Yield prepared document batches, keeping redaction and splitting bounded.

    When ``EMBEDDING_BATCH_SIZE`` is 0 this deliberately yields one final batch
    to preserve the legacy all-at-once vector insertion behavior.
    """
    overall_started = time.perf_counter()
    text_splitter = RecursiveCharacterTextSplitter(
        chunk_size=CHUNK_SIZE, chunk_overlap=CHUNK_OVERLAP
    )
    data_list = list(data)
    batch_size = _prepared_batch_size()
    current_batch: list[Document] = []

    language_started = time.perf_counter()
    apply_inferred_en_fr_language(data_list)
    language_duration_ms = round((time.perf_counter() - language_started) * 1000, 3)
    metrics = _empty_prepare_metrics(
        input_doc_count=len(data_list),
        input_text_chars=_sum_document_chars(data_list),
        language_detection_ms=language_duration_ms,
        clean_content=clean_content,
    )

    for doc in data_list:
        content = getattr(doc, "page_content", None)
        if not isinstance(content, str) or not content:
            continue

        metadata = dict(getattr(doc, "metadata", None) or {})
        lang = metadata.get("language")

        clean_started = time.perf_counter()
        if clean_content:
            content = clean_text(content)
        metrics["pdf_clean_ms"] += round((time.perf_counter() - clean_started) * 1000, 3)

        split_started = time.perf_counter()
        split_docs = text_splitter.split_documents(
            [Document(page_content=content, metadata=metadata)]
        )
        metrics["text_split_ms"] += round((time.perf_counter() - split_started) * 1000, 3)

        for split_doc in split_docs:
            split_content = getattr(split_doc, "page_content", "")
            if not isinstance(split_content, str):
                continue

            pii_started = time.perf_counter()
            redacted, pii_metrics = _redact_upload_text_with_stats(
                split_content, str(lang) if lang is not None else None
            )
            metrics["pii_redaction_ms"] += round(
                (time.perf_counter() - pii_started) * 1000, 3
            )
            if split_content:
                metrics["pii_doc_count"] += 1
            _merge_numeric_metrics(metrics, pii_metrics)

            metadata_started = time.perf_counter()
            prepared_doc = Document(
                page_content=redacted,
                metadata={
                    "file_id": file_id,
                    "user_id": user_id,
                    "digest": generate_digest(redacted),
                    **(split_doc.metadata or {}),
                },
            )
            metrics["metadata_attach_ms"] += round(
                (time.perf_counter() - metadata_started) * 1000, 3
            )
            metrics["prepared_chunk_count"] += 1
            metrics["prepared_chunk_text_chars"] += len(redacted)
            current_batch.append(prepared_doc)

            if batch_size > 0 and len(current_batch) >= batch_size:
                yield "batch", current_batch
                current_batch = []

    if current_batch:
        yield "batch", current_batch

    metrics["total_prepare_ms"] = round((time.perf_counter() - overall_started) * 1000, 3)
    yield "done", metrics


def _next_prepared_batch(
    iterator: Iterable[
        tuple[Literal["batch", "done"], list[Document] | dict[str, float | int | bool]]
    ],
) -> tuple[Literal["batch", "done"], list[Document] | dict[str, float | int | bool]]:
    return next(iterator)


async def _insert_document_batch(
    batch_docs: list[Document],
    *,
    file_id: str,
    vector_store_obj,
    executor,
) -> list[str]:
    if isinstance(vector_store_obj, AsyncPgVector):
        return await vector_store_obj.aadd_documents(
            batch_docs, ids=[file_id] * len(batch_docs), executor=executor
        )

    loop = asyncio.get_running_loop()
    return await loop.run_in_executor(
        executor,
        lambda docs=batch_docs: vector_store_obj.add_documents(
            documents=docs, ids=[file_id] * len(docs)
        ),
    )


async def _rollback_file_embeddings(
    *,
    file_id: str,
    vector_store_obj,
    executor,
) -> None:
    try:
        logger.warning("Rolling back file %s due to ingest failure", file_id)
        if isinstance(vector_store_obj, AsyncPgVector):
            await vector_store_obj.delete(ids=[file_id], executor=executor)
            return
        loop = asyncio.get_running_loop()
        await loop.run_in_executor(executor, lambda: vector_store_obj.delete(ids=[file_id]))
    except Exception as rollback_error:
        logger.error("Rollback failed for file %s: %s", file_id, rollback_error)


async def store_data_in_vector_db(
    data: Iterable[Document],
    file_id: str,
    user_id: str = "",
    clean_content: bool = False,
    executor=None,
    perf: RAGPerformanceTrace | None = None,
) -> bool:
    loop = asyncio.get_running_loop()

    try:
        init_stage_cm = (
            perf.stage(
                "document_preparation",
                phase="initialize",
                clean_content=clean_content,
                chunk_size=CHUNK_SIZE,
                chunk_overlap=CHUNK_OVERLAP,
            )
            if perf
            else nullcontext(None)
        )
        with init_stage_cm as stage:
            data_list, initial_metrics = await loop.run_in_executor(
                executor,
                _prepare_loaded_documents_for_ingest_sync,
                data,
            )
            if stage is not None:
                stage.set(**initial_metrics)

        if perf:
            perf.set_attributes(**initial_metrics)

        try:
            safety_start = time.monotonic()
            safety_stage_cm = (
                perf.stage(
                    "content_safety_check",
                    source_doc_count=len(data_list),
                )
                if perf
                else nullcontext(None)
            )
            with safety_stage_cm as stage:
                safety_text, safety_metrics = await loop.run_in_executor(
                    executor,
                    partial(
                        _collect_redacted_content_safety_text_sync,
                        data_list,
                        clean_content=clean_content,
                        max_chars=CONTENT_SAFETY_MAX_TEXT_CHARS,
                    ),
                )
                _ensure_extractable_text(
                    safety_text, file_id=file_id, context="vector_db_ingest"
                )
                await content_safety_detection(
                    safety_text, context=f"vector_db_ingest file_id={file_id}"
                )
                if stage is not None:
                    stage.set(safety_sample_chars=len(safety_text), **safety_metrics)
            if perf:
                perf.set_attributes(safety_sample_chars=len(safety_text), **safety_metrics)
            logger.info(
                "Ingest timing | Stage: content_safety | File ID: %s | Sample Chars: %d | Duration: %.2fs",
                file_id,
                len(safety_text),
                _elapsed_seconds(safety_start),
            )
        except ContentSafetyViolation as v:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Upload blocked by Content Safety ({v.kind}).",
            )
        except ContentSafetyError as e:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Content Safety check failed: {str(e)}",
            )

        vector_start = time.monotonic()
        ids: list[str] = []
        prepare_metrics = _empty_prepare_metrics(
            input_doc_count=int(initial_metrics.get("input_doc_count", 0)),
            input_text_chars=int(initial_metrics.get("input_text_chars", 0)),
            language_detection_ms=float(initial_metrics.get("language_detection_ms", 0)),
            clean_content=clean_content,
        )
        batch_count = 0
        batch_durations_ms: list[float] = []
        prepare_iterator = iter(
            _prepare_document_batches_sync(
                data_list,
                file_id,
                user_id,
                clean_content,
            )
        )
        insert_stage_name = (
            "vector_store_add_batched"
            if EMBEDDING_BATCH_SIZE > 0
            else "vector_store_add"
        )

        while True:
            prep_stage_cm = (
                perf.stage(
                    "document_preparation",
                    phase="prepare_batch",
                    next_batch_index=batch_count + 1,
                    batch_size=EMBEDDING_BATCH_SIZE,
                    clean_content=clean_content,
                    chunk_size=CHUNK_SIZE,
                    chunk_overlap=CHUNK_OVERLAP,
                )
                if perf
                else nullcontext(None)
            )
            with prep_stage_cm as stage:
                kind, payload = await loop.run_in_executor(
                    executor,
                    _next_prepared_batch,
                    prepare_iterator,
                )
                if kind == "done":
                    prepare_metrics = payload  # type: ignore[assignment]
                    if stage is not None:
                        stage.set(**prepare_metrics)
                    break

                batch_docs = payload  # type: ignore[assignment]
                if stage is not None:
                    stage.set(prepared_batch_chunk_count=len(batch_docs))

            if not batch_docs:
                continue

            batch_count += 1
            insert_stage_cm = (
                perf.stage(
                    insert_stage_name,
                    chunk_count=len(batch_docs),
                    batch_mode="batched" if EMBEDDING_BATCH_SIZE > 0 else "single",
                    batch_index=batch_count,
                    batch_size=EMBEDDING_BATCH_SIZE,
                    vector_store_type=type(vector_store).__name__,
                )
                if perf
                else nullcontext(None)
            )
            with insert_stage_cm as stage:
                batch_started = time.perf_counter()
                try:
                    batch_ids = await _insert_document_batch(
                        batch_docs,
                        file_id=file_id,
                        vector_store_obj=vector_store,
                        executor=executor,
                    )
                except Exception:
                    await _rollback_file_embeddings(
                        file_id=file_id,
                        vector_store_obj=vector_store,
                        executor=executor,
                    )
                    raise
                duration_ms = round((time.perf_counter() - batch_started) * 1000, 3)
                batch_durations_ms.append(duration_ms)
                ids.extend(batch_ids)
                if stage is not None:
                    stage.set(
                        inserted_id_count=len(batch_ids),
                        batch_duration_ms=duration_ms,
                    )

        if not ids:
            _ensure_extractable_text("", file_id=file_id, context="vector_db_ingest")

        if perf:
            batch_metrics = {}
            if batch_durations_ms:
                batch_metrics = {
                    "batch_count": batch_count,
                    "batch_duration_total_ms": round(sum(batch_durations_ms), 3),
                    "batch_duration_avg_ms": round(
                        sum(batch_durations_ms) / len(batch_durations_ms), 3
                    ),
                    "batch_duration_max_ms": max(batch_durations_ms),
                }
            perf.set_attributes(
                **prepare_metrics,
                **batch_metrics,
                result_count=len(ids),
                vector_store_type=type(vector_store).__name__,
                embedding_batch_size=EMBEDDING_BATCH_SIZE,
            )
        logger.info(
            "Ingest timing | Stage: embedding_vector_store | File ID: %s | Chunks: %d | Duration: %.2fs",
            file_id,
            int(prepare_metrics.get("prepared_chunk_count", len(ids))),
            _elapsed_seconds(vector_start),
        )

        return {"message": "Documents added successfully", "ids": ids}

    except HTTPException:
        raise
    except Exception as e:
        logger.error(
            "Failed to store data in vector DB | File ID: %s | User ID: %s | Error: %s | Traceback: %s",
            file_id,
            user_id,
            str(e),
            traceback.format_exc(),
        )
        return {"message": "An error occurred while adding documents.", "error": str(e)}


def _raise_for_store_error(result) -> None:
    """Convert vector-store failure payloads into proper HTTP errors."""
    if result and "error" not in result:
        return

    detail = "Failed to process/store the file data."
    if result and isinstance(result.get("error"), str) and result["error"]:
        detail = result["error"]

    raise HTTPException(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        detail=detail,
    )


@router.post("/local/embed")
async def embed_local_file(
    document: StoreDocument,
    request: Request,
    response: Response,
    entity_id: str = None,
):
    # Check if the file exists
    if not os.path.exists(document.filepath):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=ERROR_MESSAGES.FILE_NOT_FOUND,
        )

    if not hasattr(request.state, "user"):
        user_id = entity_id if entity_id else "public"
    else:
        user_id = entity_id if entity_id else request.state.user.get("id")

    perf = RAGPerformanceTrace()
    perf.set_attributes(
        component="standard_upload_rag",
        operation="upload_embed_local",
        request_path="/local/embed",
        file_id=document.file_id,
        filename=document.filename,
        file_content_type=document.file_content_type,
        source_path=document.filepath,
        user_id=user_id,
    )

    try:
        with perf.stage(REQUEST_TOTAL_STAGE):
            document_process_start = time.monotonic()
            try:
                with perf.stage("document_process_total", filename=document.filename):
                    data, known_type, file_ext = await load_file_content(
                        document.filename,
                        document.file_content_type,
                        document.filepath,
                        request.app.state.thread_pool,
                        getattr(request.app.state, "ocr_thread_pool", None),
                        perf=perf,
                    )
                    perf.set_attributes(clean_content=file_ext == "pdf")

                    result = await store_data_in_vector_db(
                        data,
                        document.file_id,
                        user_id,
                        clean_content=file_ext == "pdf",
                        executor=request.app.state.thread_pool,
                        perf=perf,
                    )
            finally:
                logger.info(
                    "Ingest timing | Stage: document_process_total | File ID: %s | Filename: %s | Duration: %.2fs",
                    document.file_id,
                    document.filename,
                    _elapsed_seconds(document_process_start),
                )

            if not result:
                raise HTTPException(
                    status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                    detail=ERROR_MESSAGES.DEFAULT(),
                )
            _raise_for_store_error(result)
        perf.finish(status="ok")
        attach_service_usage_header(request, response, perf)
        response = {
            "status": True,
            "file_id": document.file_id,
            "filename": document.filename,
            "known_type": known_type,
            "performance": perf.to_payload(),
        }
        emit_rag_perf_log(logger, perf)
        return response
    except HTTPException as http_exc:
        perf.record_error(http_exc)
        perf.finish(status="error")
        emit_rag_perf_log(logger, perf)
        logger.error(
            "HTTP Exception in embed_local_file | Status: %d | Detail: %s",
            http_exc.status_code,
            http_exc.detail,
        )
        raise http_exc
    except Exception as e:
        perf.record_error(e)
        perf.finish(status="error")
        emit_rag_perf_log(logger, perf)
        logger.error(e)
        if "No pandoc was found" in str(e):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=ERROR_MESSAGES.PANDOC_NOT_INSTALLED,
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=ERROR_MESSAGES.DEFAULT(e),
            )


@router.post("/embed")
async def embed_file(
    request: Request,
    response: Response,
    file_id: str = Form(...),
    file: UploadFile = File(...),
    entity_id: str = Form(None),
):
    total_start = time.monotonic()
    user_id = get_user_id(request, entity_id)
    temp_base_path = os.path.join(RAG_UPLOAD_DIR, user_id)
    os.makedirs(temp_base_path, exist_ok=True)
    temp_file_path = os.path.join(RAG_UPLOAD_DIR, user_id, file.filename)

    perf = RAGPerformanceTrace()
    perf.set_attributes(
        component="standard_upload_rag",
        operation="upload_embed",
        request_path="/embed",
        file_id=file_id,
        filename=file.filename,
        file_content_type=file.content_type,
        user_id=user_id,
        temp_file_path=temp_file_path,
    )

    try:
        with perf.stage(REQUEST_TOTAL_STAGE):
            try:
                save_duration_s = await save_upload_file_async(
                    file, temp_file_path, perf=perf
                )
                logger.info(
                    "Ingest timing | Stage: save_upload | File ID: %s | Filename: %s | Duration: %.2fs",
                    file_id,
                    file.filename,
                    save_duration_s,
                )
                document_process_start = time.monotonic()
                try:
                    with perf.stage("document_process_total", filename=file.filename):
                        data, known_type, file_ext = await load_file_content(
                            file.filename,
                            file.content_type,
                            temp_file_path,
                            request.app.state.thread_pool,
                            getattr(request.app.state, "ocr_thread_pool", None),
                            perf=perf,
                        )
                        perf.set_attributes(clean_content=file_ext == "pdf")

                        result = await store_data_in_vector_db(
                            data=data,
                            file_id=file_id,
                            user_id=user_id,
                            clean_content=file_ext == "pdf",
                            executor=request.app.state.thread_pool,
                            perf=perf,
                        )
                finally:
                    logger.info(
                        "Ingest timing | Stage: document_process_total | File ID: %s | Filename: %s | Duration: %.2fs",
                        file_id,
                        file.filename,
                        _elapsed_seconds(document_process_start),
                    )

                if not result:
                    raise HTTPException(
                        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                        detail="Failed to process/store the file data.",
                    )
                _raise_for_store_error(result)
            finally:
                with perf.stage("temp_file_cleanup", path=temp_file_path):
                    await cleanup_temp_file_async(temp_file_path)
        perf.finish(status="ok")
        attach_service_usage_header(request, response, perf)
        response = {
            "status": True,
            "message": "File processed successfully.",
            "file_id": file_id,
            "filename": file.filename,
            "known_type": known_type,
            "performance": perf.to_payload(),
        }
        emit_rag_perf_log(logger, perf)
        return response
    except HTTPException as http_exc:
        perf.record_error(http_exc)
        perf.finish(status="error")
        emit_rag_perf_log(logger, perf)
        logger.error(
            "HTTP Exception in embed_file | Status: %d | Detail: %s",
            http_exc.status_code,
            http_exc.detail,
        )
        raise http_exc
    except Exception as e:
        perf.record_error(e)
        perf.finish(status="error")
        emit_rag_perf_log(logger, perf)
        logger.error(
            "Error during file processing: %s\nTraceback: %s",
            str(e),
            traceback.format_exc(),
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Error during file processing: {str(e)}",
        )
    finally:
        logger.info(
            "Ingest timing | Stage: total_upload_ingest | File ID: %s | Filename: %s | Duration: %.2fs",
            file_id,
            file.filename,
            _elapsed_seconds(total_start),
        )


@router.get("/documents/{id}/context")
async def load_document_context(request: Request, id: str):
    ids = [id]
    try:
        if isinstance(vector_store, AsyncPgVector):
            existing_ids = await vector_store.get_filtered_ids(
                ids, executor=request.app.state.thread_pool
            )
            documents = await vector_store.get_documents_by_ids(
                ids, executor=request.app.state.thread_pool
            )
        else:
            existing_ids = vector_store.get_filtered_ids(ids)
            documents = vector_store.get_documents_by_ids(ids)

        # Ensure the requested id exists
        if not all(id in existing_ids for id in ids):
            raise HTTPException(
                status_code=404, detail="The specified file_id was not found"
            )

        # Ensure documents list is not empty
        if not documents:
            raise HTTPException(
                status_code=404, detail="No document found for the given ID"
            )

        return process_documents(documents)
    except HTTPException as http_exc:
        logger.error(
            "HTTP Exception in load_document_context | Status: %d | Detail: %s",
            http_exc.status_code,
            http_exc.detail,
        )
        raise http_exc
    except Exception as e:
        logger.error(
            "Error loading document context | Document ID: %s | Error: %s | Traceback: %s",
            id,
            str(e),
            traceback.format_exc(),
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=ERROR_MESSAGES.DEFAULT(e),
        )


@router.post("/embed-upload")
async def embed_file_upload(
    request: Request,
    response: Response,
    file_id: str = Form(...),
    uploaded_file: UploadFile = File(...),
    entity_id: str = Form(None),
):
    total_start = time.monotonic()
    user_id = get_user_id(request, entity_id)
    temp_file_path = os.path.join(RAG_UPLOAD_DIR, uploaded_file.filename)

    perf = RAGPerformanceTrace()
    perf.set_attributes(
        component="standard_upload_rag",
        operation="upload_embed_upload",
        request_path="/embed-upload",
        file_id=file_id,
        filename=uploaded_file.filename,
        file_content_type=uploaded_file.content_type,
        user_id=user_id,
        temp_file_path=temp_file_path,
    )

    try:
        with perf.stage(REQUEST_TOTAL_STAGE):
            save_duration_s = await save_upload_file_async(
                uploaded_file, temp_file_path, perf=perf
            )
            logger.info(
                "Ingest timing | Stage: save_upload | File ID: %s | Filename: %s | Duration: %.2fs",
                file_id,
                uploaded_file.filename,
                save_duration_s,
            )

            try:
                document_process_start = time.monotonic()
                try:
                    with perf.stage(
                        "document_process_total", filename=uploaded_file.filename
                    ):
                        data, known_type, file_ext = await load_file_content(
                            uploaded_file.filename,
                            uploaded_file.content_type,
                            temp_file_path,
                            request.app.state.thread_pool,
                            getattr(request.app.state, "ocr_thread_pool", None),
                            perf=perf,
                        )
                        perf.set_attributes(clean_content=file_ext == "pdf")

                        result = await store_data_in_vector_db(
                            data,
                            file_id,
                            user_id,
                            clean_content=file_ext == "pdf",
                            executor=request.app.state.thread_pool,
                            perf=perf,
                        )
                finally:
                    logger.info(
                        "Ingest timing | Stage: document_process_total | File ID: %s | Filename: %s | Duration: %.2fs",
                        file_id,
                        uploaded_file.filename,
                        _elapsed_seconds(document_process_start),
                    )

                if not result:
                    raise HTTPException(
                        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                        detail="Failed to process/store the file data.",
                    )
                _raise_for_store_error(result)
            finally:
                with perf.stage("temp_file_cleanup", path=temp_file_path):
                    await cleanup_temp_file_async(temp_file_path)
        perf.finish(status="ok")
        attach_service_usage_header(request, response, perf)
        response = {
            "status": True,
            "message": "File processed successfully.",
            "file_id": file_id,
            "filename": uploaded_file.filename,
            "known_type": known_type,
            "performance": perf.to_payload(),
        }
        emit_rag_perf_log(logger, perf)
        return response
    except HTTPException as http_exc:
        perf.record_error(http_exc)
        perf.finish(status="error")
        emit_rag_perf_log(logger, perf)
        logger.error(
            "HTTP Exception in embed_file_upload | Status: %d | Detail: %s",
            http_exc.status_code,
            http_exc.detail,
        )
        raise http_exc
    except Exception as e:
        perf.record_error(e)
        perf.finish(status="error")
        emit_rag_perf_log(logger, perf)
        logger.error(
            "Error during file processing | File: %s | Error: %s | Traceback: %s",
            uploaded_file.filename,
            str(e),
            traceback.format_exc(),
        )
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Error during file processing: {str(e)}",
        )
    finally:
        logger.info(
            "Ingest timing | Stage: total_upload_ingest | File ID: %s | Filename: %s | Duration: %.2fs",
            file_id,
            uploaded_file.filename,
            _elapsed_seconds(total_start),
        )


@router.post("/query_multiple")
async def query_embeddings_by_file_ids(
    request: Request,
    response: Response,
    body: QueryMultipleBody,
):
    perf = RAGPerformanceTrace()
    perf.set_attributes(
        component="standard_upload_rag",
        operation="query_multiple_files",
        request_path="/query_multiple",
        file_id_count=len(body.file_ids),
        k=body.k,
        question_preview=compact_text(body.query),
        query_length=len(body.query),
    )
    try:
        with perf.stage(REQUEST_TOTAL_STAGE):
            # Get the embedding of the query text
            embedding = _get_cached_query_embedding_with_perf(body.query, perf)

            # PGVector's metadata filter path does not reliably support "$in" for file_id.
            # Query each file_id separately, then merge and rank the combined results.
            unique_file_ids = list(dict.fromkeys(body.file_ids))
            perf.set_attributes(unique_file_count=len(unique_file_ids))
            documents = []
            with perf.stage(
                "vector_search_many",
                unique_file_count=len(unique_file_ids),
                vector_store_type=type(vector_store).__name__,
            ) as stage:
                if isinstance(vector_store, AsyncPgVector):
                    for file_id in unique_file_ids:
                        file_documents = await vector_store.asimilarity_search_with_score_by_vector(
                            embedding,
                            k=body.k,
                            filter={"file_id": file_id},
                            executor=request.app.state.thread_pool,
                        )
                        documents.extend(file_documents)
                else:
                    for file_id in unique_file_ids:
                        file_documents = vector_store.similarity_search_with_score_by_vector(
                            embedding, k=body.k, filter={"file_id": file_id}
                        )
                        documents.extend(file_documents)
                stage.set(candidate_result_count=len(documents))

            with perf.stage(
                "result_ranking",
                candidate_result_count=len(documents),
            ) as stage:
                documents.sort(key=lambda item: item[1])
                documents = documents[: body.k]
                stage.set(result_count=len(documents))

            # Ensure documents list is not empty
            if not documents:
                raise HTTPException(
                    status_code=404, detail="No documents found for the given query"
                )
            perf.set_attributes(result_count=len(documents))
        perf.finish(status="ok")
        attach_service_usage_header(request, response, perf)
        emit_rag_perf_log(logger, perf)
        return documents
    except HTTPException as http_exc:
        perf.record_error(http_exc)
        perf.finish(status="error")
        emit_rag_perf_log(logger, perf)
        logger.error(
            "HTTP Exception in query_embeddings_by_file_ids | Status: %d | Detail: %s",
            http_exc.status_code,
            http_exc.detail,
        )
        raise http_exc
    except Exception as e:
        perf.record_error(e)
        perf.finish(status="error")
        emit_rag_perf_log(logger, perf)
        logger.error(
            "Error in query multiple embeddings | File IDs: %s | Query: %s | Error: %s | Traceback: %s",
            body.file_ids,
            body.query,
            str(e),
            traceback.format_exc(),
        )
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/text")
async def extract_text_from_file(
    request: Request,
    file_id: str = Form(...),
    file: UploadFile = File(...),
    entity_id: str = Form(None),
):
    """
    Extract text content from an uploaded file without creating embeddings.
    Returns the raw text content for text parsing purposes.
    """
    user_id = get_user_id(request, entity_id)
    temp_base_path = os.path.join(RAG_UPLOAD_DIR, user_id)
    os.makedirs(temp_base_path, exist_ok=True)
    temp_file_path = os.path.join(RAG_UPLOAD_DIR, user_id, file.filename)

    await save_upload_file_async(file, temp_file_path)

    try:
        data, known_type, file_ext = await load_file_content(
            file.filename,
            file.content_type,
            temp_file_path,
            request.app.state.thread_pool,
            getattr(request.app.state, "ocr_thread_pool", None),
        )

        # Extract text content from loaded documents
        text_content = extract_text_from_documents(data, file_ext)
        _ensure_extractable_text(text_content, file_id=file_id, context="extract_text")

        # Implement Content Safety Protection Layer
        # (hook via in extract_text_from_documents()),
        # Depends on Azure Content Safety. Fails on API error or
        # positive detection.
        try:
            await content_safety_detection(
                text_content, context=f"extract_text file_id={file_id}"
            )
        except ContentSafetyViolation as v:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail=f"Text blocked by Content Safety ({v.kind}).",
            )
        except ContentSafetyError as e:
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f"Content Safety check failed: {str(e)}",
            )

        return {
            "text": text_content,
            "file_id": file_id,
            "filename": file.filename,
            "known_type": known_type,
        }

    except HTTPException as http_exc:
        logger.error(
            "HTTP Exception in extract_text_from_file | Status: %d | Detail: %s",
            http_exc.status_code,
            http_exc.detail,
        )
        raise http_exc
    except Exception as e:
        logger.error(
            "Error during text extraction | File: %s | Error: %s | Traceback: %s",
            file.filename,
            str(e),
            traceback.format_exc(),
        )
        if "No pandoc was found" in str(e):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=ERROR_MESSAGES.PANDOC_NOT_INSTALLED,
            )
        else:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Error during text extraction: {str(e)}",
            )
    finally:
        await cleanup_temp_file_async(temp_file_path)

def _save_doc_locally(base_path: str, doc: Document) -> int:
    """Save document content to a local file. Returns 1 on success, 0 on failure."""
    file_path = ""
    try:
        base_path = os.path.expanduser(base_path)
        if not base_path or base_path in ("/", "\\"):
            base_path = os.path.join(os.getcwd(), "kb_export")
        os.makedirs(base_path, exist_ok=True)
        file_id = doc.metadata.get("file_id", "unknown")
        ext = ".json" if doc.metadata.get("content_type") == "web_json" else ".md"
        file_path = os.path.join(base_path, f"{file_id}{ext}")
        with open(file_path, "w", encoding="utf-8") as f:
            f.write(json.dumps({"metadata": doc.metadata, "page_content": doc.page_content}, indent=2, ensure_ascii=False))
        logger.info("Saved local file: %s", file_path)
        return 1
    except OSError as e:
        logger.error("Failed to save local file %s: %s", file_path or base_path, e, exc_info=True)
        return 0


async def _process_and_upload_doc(
    client: BlobServiceClient,
    payload: EmbedUrlRequest,
    doc: Document,
) -> tuple[int, int]:
    """Save doc locally if export_local_file is enabled, upload to Azure if azure_blob_upload_enabled is true.
    Returns (uploaded: 0|1, exported: 0|1)."""
    if getattr(doc, "page_content", None):
        lang = (doc.metadata or {}).get("language")
        if not lang:
            lang = detect_en_or_fr_from_text(doc.page_content)
        doc.page_content = anonymize_text_if_enabled(
            doc.page_content, language=str(lang) if lang is not None else None
        )

        # Implement Content Safety Protection Layer
        # (hook via in extract_text_from_documents()),
        # Depends on Azure Content Safety. Fails on API error or
        # positive detection.
        try:
            await content_safety_detection(
                doc.page_content,
                context=f"kb_import file_id={doc.metadata.get('file_id', '')}",
            )
        except (ContentSafetyViolation, ContentSafetyError) as e:
            logger.warning(
                "Skipping upload due to Content Safety (%s): %s",
                type(e).__name__,
                str(e),
                exc_info=True,
            )
            uploaded = 0
            exported = 0
            if (
                payload.export_local_file
                and payload.export_local_file.enabled.lower() == "true"
            ):
                exported = _save_doc_locally(payload.export_local_file.path, doc)
            return (uploaded, exported)
    uploaded = 0
    exported = 0
    if payload.export_local_file and payload.export_local_file.enabled.lower() == "true":
        exported = _save_doc_locally(payload.export_local_file.path, doc)
    if payload.azure_blob_upload_enabled and payload.azure_blob_upload_enabled.lower() == "true":
        uploaded = await upload_blob(
            client,
            container_name=payload.container_name,
            blob_name=f"{payload.path}/{doc.metadata['file_id']}",
            data=doc,
            metadata=doc.metadata,
        )
    return (uploaded, exported)


def _sanitize_blob_metadata(metadata: dict) -> dict:
    """Azure Blob metadata values must be ASCII (SDK encodes as latin-1). Normalize to ASCII."""
    out = {}
    for k, v in metadata.items():
        s = str(v) if v is not None else ""
        # Normalize Unicode (e.g. en-dash U+2013 -> hyphen) then keep only ASCII
        s = unicodedata.normalize("NFKD", s)
        out[k] = s.encode("ascii", "replace").decode("ascii")
    return out


def initialize_blob_client() -> BlobServiceClient:
    account_url = f"https://{ENV_AZ_STORAGE_ACCOUNT}.blob.core.windows.net"
    credential = DefaultAzureCredential()
    client = BlobServiceClient(account_url=account_url, credential=credential)
    return client

async def upload_blob(
        client: BlobServiceClient,
        container_name,
        blob_name,
        data: Document,
        metadata: dict
) -> bool:
    try:
        ext = ".json" if metadata.get("content_type") == "web_json" else ".md"
        blob = client.get_blob_client(container=container_name, blob=blob_name + ext)
        sanitized_metadata =_sanitize_blob_metadata(metadata)
        blob.upload_blob(
                data.page_content.encode("utf-8"),
                metadata=sanitized_metadata,
                overwrite=True)
        logger.info(f"Uploaded blob: {blob_name}")
        return 1
    except Exception as e:
        logger.warning("upload_blob failed for %s: %s", blob_name, e, exc_info=True)
        return 0

def fetch_and_extract(
    http_url: HttpUrl,
    lang: str,
    extract_format: Literal["markdown", "json"] = "markdown",
) -> Document:
    # Derive file_id from query string (TBS policy) or path (e.g. collective agreements)
    file_id = None
    query_str = (http_url.query or "").split("&")
    for qry in query_str:
        if "id=" in qry:
            file_id = "tbs-policy-" + qry.split("id=")[1].split("&")[0] + "-" + lang
            break
    if file_id is None:
        # Derive from path, e.g. .../collective-agreements/ai.html -> collective-agreement-ai
        path = http_url.path.rstrip("/")
        stem = path.split("/")[-1] if "/" in path else path
        base = stem.rsplit(".", 1)[0] if "." in stem else stem
        file_id = f"collective-agreement-{base}-{lang}" if "collective-agreements" in path else f"web-{base}-{lang}"
    # SSRF guard: restrict hosts
    host = http_url.host.lower()
    if host not in ALLOWED_HOSTS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Host not allowed: {host}",
        )
    # assemble the full url from the http_url
    # Replace the string "-eng" or "-fra" in the path  with the lang parameter
    if lang == "eng":
        upd_path = http_url.path.replace("-eng", "-" + lang)
    elif lang == "fra":
        upd_path = http_url.path.replace("-fra", "-" + lang)
    full_url = f"{http_url.scheme}://{http_url.host}{upd_path}?{http_url.query}"
    downloaded = trafilatura.fetch_url(full_url)
    if not downloaded:
        raise HTTPException(status_code=400, detail="Failed to fetch URL")

    extracted = trafilatura.extract(
        downloaded,
        output_format=extract_format,
        with_metadata=True,
        include_tables=True,
        include_links=True,
        deduplicate=True,
    )
    if not extracted or not extracted.strip():
        raise HTTPException(status_code=400, detail="No extractable content found")

    if extract_format == "json":
        try:
            data = json.loads(extracted)
            page_content = data.get("text", extracted)
            title = data.get("title", "")
        except json.JSONDecodeError:
            raise HTTPException(status_code=400, detail="Failed to parse extracted JSON")
        content_type = "web_json"
    else:
        page_content = extracted
        title = ""
        for l in page_content.split("\n"):
            if "#" in l:
                title = l.replace("# ", "").strip()
                break
        content_type = "web_markdown"

    doc = Document(
        page_content=page_content,
        metadata={
            "file_id": file_id,
            "source": full_url,
            "title": title,
            "content_type": content_type,
            "language": lang,
        },
    )

    return doc



async def process_metadata(
    doc: Document,
    extract_format: Literal["markdown", "json"] = "markdown",
    crawler_definition_name: str = "",
) -> list:
    """Creates metadata for the document on a per section basis and creates chunks with each section as a separate document."""

    content = doc.page_content
    base_file_id = doc.metadata["file_id"]
    metadata = {
        "source": str(doc.metadata["source"]),
        "file_id": base_file_id,
        "title": doc.metadata["title"],
        "content_type": doc.metadata.get("content_type", "web_markdown"),
        **(
            {"language": doc.metadata["language"]}
            if doc.metadata.get("language") is not None
            else {}
        ),
        "section_index": "0",
        "section_title": "",
        "citation": {
            "source_type": crawler_definition_name,
            "title": doc.metadata["title"],
            "organization": "Treasury Board of Canada Secretariat | Secrétariat du Conseil du Trésor du Canada",
            "jurisdiction": "Canada",
            "publication_date": "",
            "url": str(doc.metadata["source"]),
        }
    }

    # Split the content into sections based on extract format
    if extract_format == "json":
        # JSON text is plain text with numbered sections (e.g. "1. Effective date", "2. Application")
        section_pattern = re.compile(r"\n(?=\d+\. )")
    else:
        # Markdown uses ## headers
        section_pattern = re.compile(r"\n(?=## )")

    parts = section_pattern.split(content.strip())
    docs = []

    # Create a Document per section
    section_count = 0
    for part in parts:
        part = part.strip()
        if not part:
            continue
        # Extract section title based on format
        if extract_format == "json":
            # JSON: "1. Section Title" or "2. Application" at start of part
            match = re.match(r"^(\d+)\.\s+(.+?)(?:\n|$)", part)
            if match:
                metadata["section_title"] = match.group(2).strip()
                section_count += 1
                metadata["section_index"] = str(section_count)
            else:
                metadata["section_title"] = part.split("\n")[0][:80] if part else ""
                section_count += 1
                metadata["section_index"] = str(section_count)
        else:
            # Markdown: ## header or # header
            if "#" in part:
                lines = part.split("\n")
                for line in lines:
                    if "#" in line:
                        metadata["section_title"] = line.replace("# ", "").replace("## ", "").strip()
                        break
            if part.startswith("## "):
                metadata["section_title"] = part.split("\n")[0].replace("## ", "").strip()
                section_count += 1
                metadata["section_index"] = str(section_count)

        # Build document with the part and metadata
        idx_str = metadata["section_index"].zfill(3)
        file_id = base_file_id.replace("-eng", "-" + idx_str + "-eng").replace("-fra", "-" + idx_str + "-fra")
        section_metadata = {**metadata, "file_id": file_id}
        doc = Document(page_content=part, metadata=section_metadata)
        # append the doct and metadata to the list
        docs.append(doc)
    logger.info(f"Created {len(docs)} documents for {metadata['file_id']}")

    return docs

@router.post("/kb-import")
async def kb_import(payload: EmbedUrlRequest, request: Request):
    # auth context (same pattern used elsewhere in this file)
    if not hasattr(request.state, "user"):
        user_id = "public"
    else:
        user_id = request.state.user.get("id")

    # Initialize the blob client
    client = initialize_blob_client()

    # Processing results summary
    msg_summary = "Running Mode: "
    total_docs_crawled = 0
    total_sub_sections_processed = 0
    total_uploaded = 0
    total_failed = 0
    total_exported_files = 0
    if payload.crawler_definition:
        msg_summary += "Crawler Definition " + payload.crawler_definition.name
        logger.info(f"KB Import: Crawling {payload.crawler_definition.name}")
        links = await run_in_executor(
            request.app.state.thread_pool,
            crawler_extract_list_of_urls,
            payload.crawler_definition.base_url,
            payload.crawler_definition.document_selector,
        )

        for link in links:
            http_url = HttpUrl(link)
            logger.info(f"Processing URL: {link}")
            for lang in ["eng", "fra"]:
                doc_md = fetch_and_extract(http_url, lang, payload.extract_format)
                docs = await process_metadata(doc_md, payload.extract_format, payload.crawler_definition.name)
                total_sub_sections_processed=total_sub_sections_processed+len(docs)
                for doc in docs:
                    uploaded, exported = await _process_and_upload_doc(client, payload, doc)
                    if exported:
                        total_exported_files += 1
                    if uploaded == 0:
                        total_failed=total_failed+1
                        logger.warning("Skipping doc %s after upload failure", doc.metadata.get("file_id"))
                    else:
                        total_uploaded=total_uploaded+1
                total_docs_crawled += 1
    elif payload.policy_crawler:
        msg_summary += "TBS Policy index page " + payload.policy_crawler.base_url + payload.policy_crawler.index_url
        logger.info(f"KB Import: Crawling TBS policy index page")
        links = await run_in_executor(
            request.app.state.thread_pool,
            tbs_policies_links_ordered_list,
            payload.policy_crawler.base_url,
            payload.policy_crawler.index_url
        )
        for link in links:
            http_url = HttpUrl(link)
            logger.info(f"Processing URL: {link}")
            for lang in ["eng", "fra"]:
                doc_md = fetch_and_extract(http_url, lang, payload.extract_format)
                docs = await process_metadata(doc_md, payload.extract_format)
                total_sub_sections_processed=total_sub_sections_processed+len(docs)
                for doc in docs:
                    uploaded, exported = await _process_and_upload_doc(client, payload, doc)
                    if exported:
                        total_exported_files += 1
                    if uploaded == 0:
                        total_failed=total_failed+1
                        logger.warning("Skipping doc %s after upload failure", doc.metadata.get("file_id"))
                    else:
                        total_uploaded=total_uploaded+1
                total_docs_crawled += 1
    else:
        if payload.policy_urls:
            urls_count = len(payload.policy_urls)
            msg_summary += "Provided URLs. URLs count: " + str(urls_count)
            logger.info(f"KB Import: Importing provided URLs: {urls_count}")
            # loop through the urls and import each one
            for http_url in payload.policy_urls:
                for lang in ["eng", "fra"]:
                    # Fetch + extract to markdown
                    doc_md = fetch_and_extract(http_url, lang, payload.extract_format)

                    # process the metadata for each section
                    docs = await process_metadata(doc_md, payload.extract_format)
                    total_sub_sections_processed=total_sub_sections_processed+len(docs)

                    # upload each section to the blob storage
                    for doc in docs:
                        uploaded, exported = await _process_and_upload_doc(client, payload, doc)
                        if exported:
                            total_exported_files += 1
                        if uploaded == 0:
                            total_failed=total_failed+1
                            logger.warning("Skipping doc %s after upload failure", doc.metadata.get("file_id"))
                        else:
                            total_uploaded=total_uploaded+1
                    total_docs_crawled += 1
        else:
            raise HTTPException(status_code=400, detail="No URLs, crawler definition, or crawler index page provided")

    # Created the summary message
    msg_summary = "Knowledge Base processed completed. " + msg_summary + " \
        Total docs crawled: " + str(total_docs_crawled) + ", \
        Total sub sections processed: " + str(total_sub_sections_processed) + ", \
        Total uploaded: " + str(total_uploaded) + ", \
        Total failed: " + str(total_failed) + ", \
        Exported files: " + str(total_exported_files)
    logger.info(msg_summary)
    return {
        "status": True,
        "message": msg_summary,
        "exported_files": total_exported_files,
    }
