"""
Routes for agentic KB loader and RAG, scraper and query.
Uses app/agentic/kb_crawler and app/agentic/rag
"""

import json
from typing import Any, Literal

from fastapi import APIRouter, HTTPException, Request, Response
from langchain_core.runnables import run_in_executor
from pydantic import BaseModel

from app.config import AGT_RAG_MODEL_NAME_DEFAULT, logger
from app.agentic import KnowledgeBaseName, RAGMode
from app.agentic.kb_crawler import run as kb_crawler
from app.agentic.rag import run_rag_with_scoped_settings
from app.agentic.rag_loader import (
    RAG_CORPUS_SUMMARY_FILENAME,
    RAG_LOADER_DEFAULT_BATCH_SIZE,
    RAG_LOADER_DEFAULT_CHUNK_SIZE,
    RAG_LOADER_DEFAULT_OVERLAP,
    build_rag_loader,
    extract_header_metadata_from_md_file,
)
from app.utils.rag_perf import RAGPerformanceTrace
from app.utils.service_metering import (
    SERVICE_USAGE_HEADER,
    attach_service_usage_header,
    collect_agentic_model_calls,
)

router = APIRouter(prefix="/agentic", tags=["agentic"])


class KbLoaderOutputFiles(BaseModel):
    enabled: bool = True
    local_path: str


class KbLoaderOutputStorage(BaseModel):
    enabled: bool = True
    container_name: str
    container_path: str


class KbLoaderOutput(BaseModel):
    overwrite: bool
    storage: KbLoaderOutputStorage
    files: KbLoaderOutputFiles


class CrawlerDefinition(BaseModel):
    description: str
    index_url: str


class KbLoaderBody(BaseModel):
    knowledge_base_name: KnowledgeBaseName
    crawler_definition: CrawlerDefinition
    output: KbLoaderOutput


class RagLoaderBody(BaseModel):
    """Body for /agentic/rag-loader: load and index documents (no question)."""
    knowledge_base_name: KnowledgeBaseName
    docs_dir: str | None = None
    chunk_size: int = RAG_LOADER_DEFAULT_CHUNK_SIZE
    overlap: int = RAG_LOADER_DEFAULT_OVERLAP
    batch_size: int = RAG_LOADER_DEFAULT_BATCH_SIZE
    lm_model: str = AGT_RAG_MODEL_NAME_DEFAULT


class RAGBody(BaseModel):
    question: str
    docs_dir: str | None = None
    knowledge_base_name: KnowledgeBaseName
    lm_model: str = AGT_RAG_MODEL_NAME_DEFAULT
    k: int = 3
    corpus_summary: str | None = None


# Default docs paths for RAG (matches common crawl-export local_path from tests)
RAG_DOCS_DIR: dict[KnowledgeBaseName, str] = {
    "collective-agreements": "data/collective_agreements",
    "tbs-policies": "data/policies",
}


def _resolve_docs_dir_from(docs_dir: str | None, knowledge_base_name: KnowledgeBaseName) -> str:
    """Resolve docs_dir from optional docs_dir and knowledge_base_name."""
    if docs_dir:
        return docs_dir
    return RAG_DOCS_DIR.get(knowledge_base_name, f"data/{knowledge_base_name}")


def _resolve_docs_dir(body: RAGBody) -> str:
    """Resolve docs_dir from body; use knowledge_base_name or explicit docs_dir."""
    return _resolve_docs_dir_from(body.docs_dir, body.knowledge_base_name)


@router.post("/crawl-export")
async def crawl_export(
    request: Request,
    body: KbLoaderBody,
):
    """
    Run the KB loader from a JSON body (knowledge_base_name, crawler_definition, output).
    """
    output_dir = body.output.files.local_path or body.knowledge_base_name
    knowledge_base_name = body.knowledge_base_name
    index_url = body.crawler_definition.index_url
    logger.info(
        "crawl-export started: knowledge_base=%s index_url=%s output_dir=%s",
        knowledge_base_name,
        index_url,
        output_dir,
    )
    crawler_definition = body.crawler_definition.model_dump()
    output = body.output.model_dump()
    try:
        paths, failed_urls = await run_in_executor(
            request.app.state.thread_pool,
            lambda: kb_crawler(
                knowledge_base_name=knowledge_base_name,
                crawler_definition=crawler_definition,
                output=output,
            ),
        )
        # Ensure all response values are JSON-serializable (no bytes)
        saved_files = [
            p.decode("utf-8") if isinstance(p, bytes) else str(p)
            for p in paths
        ]
        logger.info(
            "crawl-export completed: knowledge_base=%s saved_count=%d failed_count=%d",
            knowledge_base_name,
            len(paths),
            len(failed_urls),
        )
        if failed_urls:
            logger.warning("crawl-export failed URLs: %s", failed_urls)
        return {
            "output_dir": str(output_dir),
            "saved_count": len(paths),
            "saved_files": saved_files,
            "failed_count": len(failed_urls),
            "failed_urls": failed_urls,
        }
    except Exception as e:
        logger.exception(
            "crawl-export failed: knowledge_base=%s error=%s",
            knowledge_base_name,
            str(e),
        )
        raise HTTPException(status_code=502, detail=str(e)) from e


@router.post("/rag-loader")
async def rag_loader(
    request: Request,
    body: RagLoaderBody,
):
    """
    Load and index documents for RAG (build ChromaDB index).
    Accepts knowledge_base_name, optional docs_dir, chunk_size, overlap, batch_size.
    """
    from pathlib import Path

    docs_dir = _resolve_docs_dir_from(
        body.docs_dir, body.knowledge_base_name
    )
    docs_path = Path(docs_dir)
    if not docs_path.exists():
        logger.warning("rag-loader: documents directory not found docs_dir=%s", docs_dir)
        raise HTTPException(
            status_code=404,
            detail=f"Documents directory not found: {docs_dir}. Run /agentic/crawl-export first.",
        )

    logger.info(
        "rag-loader started: knowledge_base=%s docs_dir=%s chunk_size=%d overlap=%d batch_size=%d",
        body.knowledge_base_name,
        docs_dir,
        body.chunk_size,
        body.overlap,
        body.batch_size,
    )
    try:
        await run_in_executor(
            request.app.state.thread_pool,
            lambda: build_rag_loader(
                docs_dir,
                knowledge_base_name=body.knowledge_base_name,
                chunk_size=body.chunk_size,
                overlap=body.overlap,
                add_batch_size=body.batch_size,
                lm_model=body.lm_model,
            ),
        )
        logger.info("rag-loader completed: docs_dir=%s", docs_dir)
        summary_path = docs_path / f".chroma_{body.knowledge_base_name.replace('-', '_')}" / RAG_CORPUS_SUMMARY_FILENAME
        corpus_summary_meta = None
        if summary_path.is_file():
            try:
                corpus_summary_meta = json.loads(summary_path.read_text(encoding="utf-8"))
            except Exception:
                pass
        return {
            "status": "ok",
            "docs_dir": docs_dir,
            "knowledge_base_name": body.knowledge_base_name,
            "corpus_summary_metadata": corpus_summary_meta,
        }
    except Exception as e:
        logger.exception(
            "rag-loader failed: knowledge_base=%s error=%s",
            body.knowledge_base_name,
            str(e),
        )
        raise HTTPException(status_code=502, detail=str(e)) from e


@router.post("/rag-query")
async def rag_query(
    request: Request,
    response: Response,
    body: RAGBody,
):
    """
    Query the RAG pipeline for collective agreements / TBS policies.
    Accepts question, optional docs_dir or knowledge_base_name, lm_model, and k.
    Uses mode="query".
    """
    from pathlib import Path

    docs_dir = _resolve_docs_dir(body)
    docs_path = Path(docs_dir)
    if not docs_path.exists():
        logger.warning("rag_query: documents directory not found docs_dir=%s", docs_dir)
        raise HTTPException(
            status_code=404,
            detail=f"Documents directory not found: {docs_dir}. Run /agentic/crawl-export first.",
        )

    logger.info(
        "rag_query started: question=%s docs_dir=%s model=%s k=%d",
        body.question[:80],
        docs_dir,
        body.lm_model,
        body.k,
    )
    usage_lms: list[Any] = []
    trace = RAGPerformanceTrace()
    trace.set_attributes(operation="agentic_rag_query")
    try:
        result = await run_in_executor(
            request.app.state.thread_pool,
            lambda: _run_rag(
                question=body.question,
                docs_dir=docs_dir,
                knowledge_base_name=body.knowledge_base_name,
                mode=RAGMode.QUERY,
                lm_model=body.lm_model,
                k=body.k,
                corpus_summary=body.corpus_summary,
                usage_lms=usage_lms,
            ),
        )
        logger.info(
            "rag_query completed: docs_dir=%s answer_len=%d",
            docs_dir,
            len(result.answer) if result.answer else 0,
        )
        def unique_preserve_order(items: list) -> list:
            """Return list with duplicates removed, order preserved."""
            return list(dict.fromkeys(items))

        sources = unique_preserve_order(getattr(result, "sources", None) or [])
        titles = unique_preserve_order(getattr(result, "titles", None) or [])
        headings = unique_preserve_order(getattr(result, "headings", None) or [])
        chunk_ids = unique_preserve_order(getattr(result, "chunk_ids", None) or [])
        contents = unique_preserve_order(getattr(result, "retrieved_content", None) or [])

        # Build metadata for each source from .md file headers (collective-agreements, policies)
        sources_metadata: dict[str, dict] = {}
        for source in sources:
            if source and isinstance(source, str):
                md_path = docs_path / source
                meta = extract_header_metadata_from_md_file(md_path)
                if meta:
                    sources_metadata[source] = meta

        response_payload = {
            "answer": result.answer,
            "reasoning": getattr(result, "reasoning", None) or "",
            "sources": sources,
            "sources_metadata": sources_metadata,
            "titles": titles,
            "headings": headings,
            "chunk_ids": chunk_ids,
            "contents": contents,
            "corpus_summary": getattr(result, "corpus_summary", None),
            "corpus_summary_metadata": getattr(result, "corpus_summary_metadata", None),
            "metadata_query_route": getattr(result, "metadata_query_route", None),
        }
        trace.set_attributes(result_count=len(sources))
        trace.finish(status="ok")
        completed_model_calls = collect_agentic_model_calls(usage_lms)
        attach_service_usage_header(
            request,
            response,
            trace,
            model_calls=completed_model_calls,
        )
        return response_payload
    except Exception as e:
        logger.exception("rag_query failed: question=%s error=%s", body.question[:80], str(e))
        trace.record_error(e)
        trace.finish(status="error")
        metering_response = Response()
        attach_service_usage_header(
            request,
            metering_response,
            trace,
            model_calls=collect_agentic_model_calls(usage_lms),
        )
        usage_header = metering_response.headers.get(SERVICE_USAGE_HEADER)
        headers = {SERVICE_USAGE_HEADER: usage_header} if usage_header else None
        raise HTTPException(status_code=502, detail=str(e), headers=headers) from e


def _run_rag(
    question: str,
    docs_dir: str,
    knowledge_base_name: KnowledgeBaseName,
    mode: Literal["loader", "query"],
    lm_model: str = AGT_RAG_MODEL_NAME_DEFAULT,
    k: int = 3,
    corpus_summary: str | None = None,
    usage_lms: list[Any] | None = None,
):
    """Synchronous RAG execution (runs in thread pool)."""
    return run_rag_with_scoped_settings(
        question=question,
        docs_dir=docs_dir,
        knowledge_base_name=knowledge_base_name,
        mode=mode,
        lm_model=lm_model,
        k=k,
        corpus_summary=corpus_summary,
        usage_lms=usage_lms,
    )
