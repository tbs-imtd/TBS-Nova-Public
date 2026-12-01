# app/utils/document_loader.py

import os
import codecs
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from io import BytesIO
from functools import lru_cache

from typing import List, Optional
import chardet

from langchain_core.documents import Document

from app.config import (
    known_source_ext,
    PDF_EXTRACT_IMAGES,
    CHUNK_OVERLAP,
    logger,
    AZURE_DOCUMENT_INTELLIGENCE_ENABLED,
    AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT,
    AZURE_DOCUMENT_INTELLIGENCE_API_KEY,
    AZURE_DOCUMENT_INTELLIGENCE_MODEL,
    AZURE_DOCUMENT_INTELLIGENCE_API_VERSION,
    AZURE_DOCUMENT_INTELLIGENCE_TIMEOUT_SECONDS,
    AZURE_DOCUMENT_INTELLIGENCE_PAGE_BATCH_SIZE,
    AZURE_DOCUMENT_INTELLIGENCE_PAGE_BATCH_CONCURRENCY,
    AZURE_DOCUMENT_INTELLIGENCE_MAX_FULL_DOC_PAGES,
)
from langchain_community.document_loaders import (
    TextLoader,
    PyPDFLoader,
    CSVLoader,
    Docx2txtLoader,
    UnstructuredEmailLoader,
    UnstructuredEPubLoader,
    UnstructuredMarkdownLoader,
    UnstructuredXMLLoader,
    UnstructuredRSTLoader,
    UnstructuredExcelLoader,
    UnstructuredPowerPointLoader,
)

_TRUE = ("true", "1", "yes", "y", "t")
OCR_FALLBACK_ENABLED = os.getenv("OCR_FALLBACK_ENABLED", "true").lower() in _TRUE
PDF_EMBEDDED_OCR_MIN_TEXT_CHARS = int(
    os.getenv("PDF_EMBEDDED_OCR_MIN_TEXT_CHARS", "1000")
)
PDF_EMBEDDED_OCR_MIN_PAGE_RATIO = float(
    os.getenv("PDF_EMBEDDED_OCR_MIN_PAGE_RATIO", "0.25")
)
PDF_EMBEDDED_OCR_MIN_AVG_CHARS_PER_TEXT_PAGE = int(
    os.getenv("PDF_EMBEDDED_OCR_MIN_AVG_CHARS_PER_TEXT_PAGE", "50")
)
PDF_PAGE_RENDER_MIN_TEXT_CHARS = int(
    os.getenv(
        "PDF_PAGE_RENDER_MIN_TEXT_CHARS",
        str(PDF_EMBEDDED_OCR_MIN_AVG_CHARS_PER_TEXT_PAGE),
    )
)
PDF_EMBEDDED_OCR_SUPPLEMENT_TEXT_PAGES = (
    os.getenv("PDF_EMBEDDED_OCR_SUPPLEMENT_TEXT_PAGES", "false").lower() in _TRUE
)
PDF_EMBEDDED_OCR_MIN_IMAGE_BYTES = int(
    os.getenv("PDF_EMBEDDED_OCR_MIN_IMAGE_BYTES", "4096")
)
PDF_LOADER_IMPLEMENTATION = (
    "pymupdf-text+azure-document-intelligence-ocr+"
    "pymupdf-embedded-image-ocr+render-ocr"
)


class AzureDocumentIntelligencePageBatchError(RuntimeError):
    """Raised when Azure OCR page batching cannot produce a complete result."""


def detect_file_encoding(filepath: str) -> str:
    """
    Detect the encoding of a file using BOM markers and chardet for broader support.
    Returns the detected encoding or 'utf-8' as default.
    """
    with open(filepath, "rb") as f:
        raw = f.read(4096)  # Read a larger sample for better detection

    # Check for BOM markers first
    if raw.startswith(codecs.BOM_UTF16_LE):
        return "utf-16-le"
    elif raw.startswith(codecs.BOM_UTF16_BE):
        return "utf-16-be"
    elif raw.startswith(codecs.BOM_UTF16):
        return "utf-16"
    elif raw.startswith(codecs.BOM_UTF8):
        return "utf-8-sig"
    elif raw.startswith(codecs.BOM_UTF32_LE):
        return "utf-32-le"
    elif raw.startswith(codecs.BOM_UTF32_BE):
        return "utf-32-be"

    # Use chardet to detect encoding if no BOM is found
    result = chardet.detect(raw)
    encoding = result.get("encoding")
    if encoding:
        return encoding.lower()
    # Default to utf-8 if detection fails
    return "utf-8"


def cleanup_temp_encoding_file(loader) -> None:
    """
    Clean up temporary UTF-8 file if it was created for encoding conversion.

    :param loader: The document loader that may have created a temporary file
    """
    if hasattr(loader, "_temp_filepath") and loader._temp_filepath is not None:
        try:
            os.remove(loader._temp_filepath)
        except Exception as e:
            logger.warning(f"Failed to remove temporary UTF-8 file: {e}")


def _documents_have_text(documents: List[Document]) -> bool:
    """Return True when any loaded document contains non-whitespace text."""
    return any(
        isinstance(getattr(doc, "page_content", None), str)
        and doc.page_content.strip()
        for doc in documents
    )


def _documents_text_stats(documents: List[Document]) -> tuple[int, int, int]:
    """Return total pages, pages with text, and text characters."""
    total_pages = len(documents)
    text_pages = 0
    text_chars = 0
    for doc in documents:
        content = getattr(doc, "page_content", None)
        if isinstance(content, str) and content.strip():
            text_pages += 1
            text_chars += len(content.strip())
    return total_pages, text_pages, text_chars


def _documents_meet_embedded_ocr_threshold(documents: List[Document]) -> bool:
    """
    Return True when embedded-image OCR recovered enough text to skip page rendering.

    Scanned PDFs often contain small logos or decorative images that OCR to a few
    characters. Treating that as success prevents the full-page OCR pass that is
    needed for image-only documents.
    """
    total_pages, text_pages, text_chars = _documents_text_stats(documents)
    if total_pages == 0:
        return False
    if text_pages == 0 or text_chars == 0:
        return False
    page_ratio = text_pages / total_pages
    avg_chars_per_text_page = text_chars / text_pages
    return (
        text_chars >= PDF_EMBEDDED_OCR_MIN_TEXT_CHARS
        or (
            page_ratio >= PDF_EMBEDDED_OCR_MIN_PAGE_RATIO
            and avg_chars_per_text_page >= PDF_EMBEDDED_OCR_MIN_AVG_CHARS_PER_TEXT_PAGE
        )
    )


def _document_page_number(doc: Document, fallback_index: int) -> int:
    """Return the page number for a document, defaulting to its position."""
    metadata = getattr(doc, "metadata", None) or {}
    page = metadata.get("page")
    return page if isinstance(page, int) else fallback_index


def _document_text_char_count(doc: Document) -> int:
    """Return the number of non-whitespace text characters in a document."""
    content = getattr(doc, "page_content", None)
    if not isinstance(content, str):
        return 0
    return len(content.strip())


def _normalized_text(text: str) -> str:
    """Collapse whitespace for coarse text comparisons when merging OCR output."""
    return " ".join(text.split()).strip().lower()


def _merge_page_text(primary_text: str, supplemental_text: str) -> str:
    """Merge page text while avoiding obvious duplicate OCR output."""
    primary = primary_text.strip()
    supplemental = supplemental_text.strip()

    if not primary:
        return supplemental
    if not supplemental:
        return primary

    primary_norm = _normalized_text(primary)
    supplemental_norm = _normalized_text(supplemental)

    if not primary_norm:
        return supplemental
    if not supplemental_norm:
        return primary
    if primary_norm == supplemental_norm:
        return primary if len(primary) >= len(supplemental) else supplemental
    if primary_norm in supplemental_norm:
        return supplemental
    if supplemental_norm in primary_norm:
        return primary

    return f"{primary}\n\n{supplemental}"


def _merge_documents_by_page(
    primary_documents: List[Document], supplemental_documents: List[Document]
) -> List[Document]:
    """Merge two per-page document lists, preserving page order and metadata."""
    if not primary_documents:
        return supplemental_documents
    if not supplemental_documents:
        return primary_documents

    primary_by_page = {
        _document_page_number(doc, index): doc
        for index, doc in enumerate(primary_documents)
    }
    supplemental_by_page = {
        _document_page_number(doc, index): doc
        for index, doc in enumerate(supplemental_documents)
    }

    merged_documents: List[Document] = []
    for page_number in sorted(set(primary_by_page) | set(supplemental_by_page)):
        primary_doc = primary_by_page.get(page_number)
        supplemental_doc = supplemental_by_page.get(page_number)

        if primary_doc is None:
            merged_documents.append(supplemental_doc)
            continue
        if supplemental_doc is None:
            merged_documents.append(primary_doc)
            continue

        merged_metadata = dict(getattr(primary_doc, "metadata", None) or {})
        merged_metadata.update(getattr(supplemental_doc, "metadata", None) or {})
        merged_metadata["page"] = page_number

        merged_documents.append(
            Document(
                page_content=_merge_page_text(
                    getattr(primary_doc, "page_content", "") or "",
                    getattr(supplemental_doc, "page_content", "") or "",
                ),
                metadata=merged_metadata,
            )
        )

    return merged_documents


def _pages_with_embedded_images(documents: List[Document]) -> tuple[set[int], bool]:
    """Return page numbers that contain embedded images and whether counts exist."""
    pages: set[int] = set()
    has_image_counts = False

    for index, doc in enumerate(documents):
        metadata = getattr(doc, "metadata", None) or {}
        if "page_image_count" not in metadata:
            continue
        has_image_counts = True
        try:
            if int(metadata.get("page_image_count") or 0) > 0:
                page_text_chars = _document_text_char_count(doc)
                if (
                    PDF_EMBEDDED_OCR_SUPPLEMENT_TEXT_PAGES
                    or page_text_chars < PDF_PAGE_RENDER_MIN_TEXT_CHARS
                ):
                    pages.add(_document_page_number(doc, index))
        except (TypeError, ValueError):
            continue

    return pages, has_image_counts


def _pages_with_ocr_errors(documents: List[Document]) -> set[int]:
    """Return page numbers where embedded-image OCR reported at least one error."""
    pages: set[int] = set()

    for index, doc in enumerate(documents):
        metadata = getattr(doc, "metadata", None) or {}
        try:
            if int(metadata.get("ocr_image_error_count") or 0) > 0:
                pages.add(_document_page_number(doc, index))
        except (TypeError, ValueError):
            continue

    return pages


def _pages_needing_render_ocr(documents: List[Document]) -> set[int]:
    """Return sparse pages that should be upgraded with full-page OCR."""
    pages: set[int] = set()

    for index, doc in enumerate(documents):
        if _document_text_char_count(doc) < PDF_PAGE_RENDER_MIN_TEXT_CHARS:
            pages.add(_document_page_number(doc, index))

    return pages


@lru_cache(maxsize=1)
def _get_azure_document_intelligence_client():
    """Create the Azure Document Intelligence client lazily for PDF OCR."""
    if not AZURE_DOCUMENT_INTELLIGENCE_ENABLED:
        return None

    from azure.ai.documentintelligence import DocumentIntelligenceClient

    if AZURE_DOCUMENT_INTELLIGENCE_API_KEY:
        from azure.core.credentials import AzureKeyCredential

        credential = AzureKeyCredential(AZURE_DOCUMENT_INTELLIGENCE_API_KEY)
    else:
        from azure.identity import DefaultAzureCredential

        credential = DefaultAzureCredential()

    kwargs = {}
    if AZURE_DOCUMENT_INTELLIGENCE_API_VERSION:
        kwargs["api_version"] = AZURE_DOCUMENT_INTELLIGENCE_API_VERSION

    return DocumentIntelligenceClient(
        endpoint=AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT,
        credential=credential,
        **kwargs,
    )


def _extract_page_text_from_azure_result(result, page) -> str:
    """Extract page text from an Azure Document Intelligence page result."""
    line_parts = [
        line.content.strip()
        for line in getattr(page, "lines", []) or []
        if isinstance(getattr(line, "content", None), str) and line.content.strip()
    ]
    if line_parts:
        return "\n".join(line_parts)

    content = getattr(result, "content", "") or ""
    span_parts = []
    for span in getattr(page, "spans", []) or []:
        offset = getattr(span, "offset", None)
        length = getattr(span, "length", None)
        if isinstance(offset, int) and isinstance(length, int):
            span_text = content[offset : offset + length].strip()
            if span_text:
                span_parts.append(span_text)
    return "\n".join(span_parts)


def _azure_result_to_documents(result, filepath: str) -> List[Document]:
    """Convert Azure Document Intelligence OCR output to LangChain documents."""
    documents: List[Document] = []
    pages = getattr(result, "pages", None) or []
    for page_index, page in enumerate(pages):
        page_number = getattr(page, "page_number", page_index + 1)
        documents.append(
            Document(
                page_content=_extract_page_text_from_azure_result(result, page),
                metadata={
                    "source": filepath,
                    "page": max(int(page_number) - 1, 0),
                    "ocr_provider": "azure_document_intelligence",
                },
            )
        )

    if documents:
        return documents

    content = getattr(result, "content", "") or ""
    if content.strip():
        return [
            Document(
                page_content=content.strip(),
                metadata={
                    "source": filepath,
                    "page": 0,
                    "ocr_provider": "azure_document_intelligence",
                },
            )
        ]
    return []


def _get_pdf_page_count(filepath: str) -> Optional[int]:
    """Return the number of PDF pages when a lightweight parser is available."""
    try:
        import fitz

        with fitz.open(filepath) as pdf:
            return pdf.page_count
    except Exception:
        try:
            from pypdf import PdfReader

            return len(PdfReader(filepath).pages)
        except Exception as e:
            logger.warning(
                "Unable to determine PDF page count | Filepath: %s | Error: %s",
                filepath,
                e,
            )
            return None


def _merge_azure_documents(documents: List[Document]) -> List[Document]:
    """Return Azure OCR documents sorted by page with duplicate pages removed."""
    by_page: dict[int, Document] = {}
    for doc in documents:
        page = doc.metadata.get("page", len(by_page))
        if isinstance(page, int) and page not in by_page:
            by_page[page] = doc
    return [by_page[page] for page in sorted(by_page)]


def _page_ranges(page_count: int, batch_size: int) -> list[str]:
    """Return 1-based Azure page ranges for a PDF."""
    if page_count <= 0:
        return []
    if batch_size <= 0:
        return [f"1-{page_count}"]
    ranges = []
    for start in range(1, page_count + 1, batch_size):
        end = min(start + batch_size - 1, page_count)
        ranges.append(str(start) if start == end else f"{start}-{end}")
    return ranges


def _page_ranges_from_indices(page_indices: set[int]) -> list[str]:
    """Return compact 1-based page ranges from zero-based page indices."""
    if not page_indices:
        return []
    ranges: list[str] = []
    sorted_pages = sorted(page_indices)
    start = previous = sorted_pages[0] + 1
    for page_index in sorted_pages[1:]:
        page_number = page_index + 1
        if page_number == previous + 1:
            previous = page_number
            continue
        ranges.append(str(start) if start == previous else f"{start}-{previous}")
        start = previous = page_number
    ranges.append(str(start) if start == previous else f"{start}-{previous}")
    return ranges


def _page_range_bounds(page_range: str) -> tuple[int, int]:
    """Return 1-based inclusive bounds for an Azure page range string."""
    if "-" not in page_range:
        page_number = int(page_range)
        return page_number, page_number
    start, end = page_range.split("-", 1)
    return int(start), int(end)


def _adjust_azure_document_pages(
    documents: List[Document], *, original_start_page: int, original_filepath: str
) -> List[Document]:
    """Map pages from a split PDF batch back to original zero-based PDF pages."""
    page_offset = original_start_page - 1
    for doc in documents:
        doc.metadata["source"] = original_filepath
        page = doc.metadata.get("page")
        if isinstance(page, int):
            doc.metadata["page"] = page_offset + page
    return documents


def _analyze_pdf_with_azure_document_intelligence(
    client, filepath: str
) -> List[Document]:
    """Run one Azure Document Intelligence analysis request."""
    with open(filepath, "rb") as file_obj:
        poller = client.begin_analyze_document(
            AZURE_DOCUMENT_INTELLIGENCE_MODEL,
            body=file_obj,
        )
        result = poller.result(timeout=AZURE_DOCUMENT_INTELLIGENCE_TIMEOUT_SECONDS)
    return _azure_result_to_documents(result, filepath)


def _analyze_pdf_page_subset_with_azure_document_intelligence(
    client, filepath: str, page_range: str
) -> List[Document]:
    """Analyze a physically split PDF page range with Azure Document Intelligence."""
    import fitz

    start_page, end_page = _page_range_bounds(page_range)
    temp_path = None
    try:
        with fitz.open(filepath) as source_pdf:
            with fitz.open() as batch_pdf:
                batch_pdf.insert_pdf(
                    source_pdf,
                    from_page=start_page - 1,
                    to_page=end_page - 1,
                )
                with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as temp_file:
                    temp_path = temp_file.name
                batch_pdf.save(temp_path, garbage=4, deflate=True, clean=True)

        documents = _analyze_pdf_with_azure_document_intelligence(client, temp_path)
        return _adjust_azure_document_pages(
            documents,
            original_start_page=start_page,
            original_filepath=filepath,
        )
    finally:
        if temp_path and os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except Exception:
                pass


def _load_pdf_with_azure_page_batches(
    client,
    filepath: str,
    page_count: int,
    *,
    reason: str,
    page_ranges: Optional[list[str]] = None,
) -> List[Document]:
    """OCR a PDF through Azure Document Intelligence page batches."""
    ranges = page_ranges or _page_ranges(
        page_count, AZURE_DOCUMENT_INTELLIGENCE_PAGE_BATCH_SIZE
    )
    if not ranges:
        return []

    start_time = time.monotonic()
    documents: List[Document] = []
    failed_ranges: list[str] = []
    max_workers = min(
        max(AZURE_DOCUMENT_INTELLIGENCE_PAGE_BATCH_CONCURRENCY, 1),
        len(ranges),
    )
    logger.warning(
        "Azure Document Intelligence OCR page batching started | Filepath: %s | "
        "Pages: %d | Batches: %d | Concurrency: %d | Reason: %s",
        filepath,
        page_count,
        len(ranges),
        max_workers,
        reason,
    )

    with ThreadPoolExecutor(
        max_workers=max_workers,
        thread_name_prefix="azure-di-page-batch",
    ) as executor:
        future_to_range = {
            executor.submit(
                _analyze_pdf_page_subset_with_azure_document_intelligence,
                client,
                filepath,
                page_range,
            ): page_range
            for page_range in ranges
        }

        for future in as_completed(future_to_range):
            page_range = future_to_range[future]
            try:
                batch_documents = future.result()
                documents.extend(batch_documents)
                logger.info(
                    "Azure Document Intelligence OCR page batch completed | "
                    "Filepath: %s | Pages: %s | Docs: %d",
                    filepath,
                    page_range,
                    len(batch_documents),
                )
            except Exception as e:
                failed_ranges.append(page_range)
                logger.warning(
                    "Azure Document Intelligence OCR page batch failed | "
                    "Filepath: %s | Pages: %s | Error: %s",
                    filepath,
                    page_range,
                    e,
                )

    if failed_ranges:
        failed_text = ", ".join(sorted(failed_ranges))
        raise AzureDocumentIntelligencePageBatchError(
            f"Azure Document Intelligence OCR failed for page batch(es): {failed_text}"
        )

    merged_documents = _merge_azure_documents(documents)
    total_chars = sum(len(doc.page_content) for doc in merged_documents)
    logger.info(
        "Azure Document Intelligence OCR page batching completed | Filepath: %s | "
        "Docs: %d | Text Chars: %d | Duration: %.2fs",
        filepath,
        len(merged_documents),
        total_chars,
        time.monotonic() - start_time,
    )
    return merged_documents


def _load_pdf_with_azure_document_intelligence_ocr(
    filepath: str, page_indices: Optional[set[int]] = None
) -> List[Document]:
    """OCR a PDF using Azure AI Document Intelligence."""
    if not AZURE_DOCUMENT_INTELLIGENCE_ENABLED:
        return []

    start_time = time.monotonic()
    file_size = os.path.getsize(filepath) if os.path.exists(filepath) else -1
    page_count = _get_pdf_page_count(filepath)
    client = None

    try:
        client = _get_azure_document_intelligence_client()
        if client is None:
            return []

        if page_indices:
            return _load_pdf_with_azure_page_batches(
                client,
                filepath,
                page_count or len(page_indices),
                reason="sparse_pages",
                page_ranges=_page_ranges_from_indices(page_indices),
            )

        if (
            page_count
            and AZURE_DOCUMENT_INTELLIGENCE_PAGE_BATCH_SIZE > 0
            and page_count > AZURE_DOCUMENT_INTELLIGENCE_MAX_FULL_DOC_PAGES
        ):
            return _load_pdf_with_azure_page_batches(
                client, filepath, page_count, reason="large_pdf"
            )

        logger.info(
            "Azure Document Intelligence OCR started | Filepath: %s | "
            "Model: %s | Bytes: %d",
            filepath,
            AZURE_DOCUMENT_INTELLIGENCE_MODEL,
            file_size,
        )
        documents = _analyze_pdf_with_azure_document_intelligence(client, filepath)
        total_chars = sum(len(doc.page_content) for doc in documents)
        logger.info(
            "Azure Document Intelligence OCR completed | Filepath: %s | "
            "Pages: %d | Text Chars: %d | Duration: %.2fs",
            filepath,
            len(documents),
            total_chars,
            time.monotonic() - start_time,
        )
        return documents
    except Exception as e:
        if (
            client is not None
            and page_count
            and not page_indices
            and AZURE_DOCUMENT_INTELLIGENCE_PAGE_BATCH_SIZE > 0
            and not isinstance(e, AzureDocumentIntelligencePageBatchError)
        ):
            try:
                batch_documents = _load_pdf_with_azure_page_batches(
                    client, filepath, page_count, reason=f"full_document_error: {e}"
                )
                if _documents_have_text(batch_documents):
                    return batch_documents
            except AzureDocumentIntelligencePageBatchError as batch_error:
                logger.warning(
                    "Azure Document Intelligence OCR fallback page batching failed | "
                    "Filepath: %s | Error: %s",
                    filepath,
                    batch_error,
                )

        logger.warning(
            "Azure Document Intelligence OCR failed, falling back to local OCR | "
            "Filepath: %s | Duration: %.2fs | Error: %s",
            filepath,
            time.monotonic() - start_time,
            e,
        )
        return []


@lru_cache(maxsize=1)
def _get_rapidocr_engine():
    """Initialize RapidOCR lazily so normal text documents avoid the startup cost."""
    from rapidocr_onnxruntime import RapidOCR

    return RapidOCR()


def _ocr_image_bytes_with_status(
    image_bytes: bytes, *, context: str
) -> tuple[str, bool]:
    """Run OCR on raw image bytes and return (text, had_error)."""
    if not OCR_FALLBACK_ENABLED or not image_bytes:
        return "", False

    start_time = time.monotonic()
    image_size = len(image_bytes)
    try:
        result, _ = _get_rapidocr_engine()(image_bytes)
    except Exception as e:
        logger.warning(
            "OCR fallback failed | %s | Bytes: %d | Duration: %.2fs | Error: %s",
            context,
            image_size,
            time.monotonic() - start_time,
            e,
        )
        return "", True

    if not result:
        logger.info(
            "OCR image completed | %s | Bytes: %d | Text Chars: 0 | Duration: %.2fs",
            context,
            image_size,
            time.monotonic() - start_time,
        )
        return "", False

    text = "\n".join(
        text.strip()
        for item in result
        for text in [item[1] if len(item) > 1 else ""]
        if isinstance(text, str) and text.strip()
    )
    logger.info(
        "OCR image completed | %s | Bytes: %d | Text Chars: %d | Duration: %.2fs",
        context,
        image_size,
        len(text),
        time.monotonic() - start_time,
    )
    return text, False


def _ocr_image_bytes(image_bytes: bytes, *, context: str) -> str:
    """Run OCR on raw image bytes and return extracted text."""
    text, _ = _ocr_image_bytes_with_status(image_bytes, context=context)
    return text


def _load_pdf_with_ocr(
    filepath: str, page_indices: Optional[set[int]] = None
) -> List[Document]:
    """OCR PDFs by reading embedded page images when native text extraction is empty."""
    try:
        return _load_pdf_embedded_images_with_pymupdf_ocr(
            filepath, page_indices=page_indices
        )
    except Exception as e:
        logger.warning(
            "PDF PyMuPDF embedded-image OCR failed, falling back to pypdf | Filepath: %s | Error: %s",
            filepath,
            e,
        )
        return _load_pdf_embedded_images_with_pypdf_ocr(
            filepath, page_indices=page_indices
        )


def _load_pdf_embedded_images_with_pymupdf_ocr(
    filepath: str, page_indices: Optional[set[int]] = None
) -> List[Document]:
    """OCR embedded PDF images using PyMuPDF for fast image discovery/extraction."""
    import fitz

    start_time = time.monotonic()
    documents: List[Document] = []
    total_images = 0
    seen_xrefs: set[int] = set()

    with fitz.open(filepath) as pdf:
        page_count = pdf.page_count
        logger.info(
            "PDF PyMuPDF embedded-image OCR fallback started | Filepath: %s | Pages: %d",
            filepath,
            page_count,
        )

        for page_index in range(page_count):
            if page_indices is not None and page_index not in page_indices:
                documents.append(
                    Document(
                        page_content="",
                        metadata={
                            "source": filepath,
                            "page": page_index,
                            "ocr_image_error_count": 0,
                        },
                    )
                )
                continue

            page = pdf.load_page(page_index)
            page_parts = []
            page_ocr_error_count = 0

            for image_index, image_info in enumerate(page.get_images(full=True)):
                image_xref = image_info[0]
                if image_xref in seen_xrefs:
                    continue
                seen_xrefs.add(image_xref)
                total_images += 1

                image = pdf.extract_image(image_xref)
                image_bytes = image.get("image", b"")
                if len(image_bytes) < PDF_EMBEDDED_OCR_MIN_IMAGE_BYTES:
                    logger.debug(
                        "Skipping small embedded PDF image OCR | Filepath: %s | Page: %d | Image: %d | Bytes: %d | Min Bytes: %d",
                        filepath,
                        page_index + 1,
                        image_index + 1,
                        len(image_bytes),
                        PDF_EMBEDDED_OCR_MIN_IMAGE_BYTES,
                    )
                    continue
                image_text, had_error = _ocr_image_bytes_with_status(
                    image_bytes,
                    context=(
                        f"pdf_ocr filepath={filepath} page={page_index + 1} "
                        f"image={image_index + 1}"
                    ),
                )
                if had_error:
                    page_ocr_error_count += 1
                if image_text:
                    page_parts.append(image_text)

            documents.append(
                Document(
                    page_content="\n".join(page_parts).strip(),
                    metadata={
                        "source": filepath,
                        "page": page_index,
                        "ocr_image_error_count": page_ocr_error_count,
                    },
                )
            )

    total_chars = sum(len(doc.page_content) for doc in documents)
    logger.info(
        "PDF PyMuPDF embedded-image OCR fallback completed | Filepath: %s | Pages: %d | Images: %d | Text Chars: %d | Duration: %.2fs",
        filepath,
        len(documents),
        total_images,
        total_chars,
        time.monotonic() - start_time,
    )
    return documents


def _load_pdf_embedded_images_with_pypdf_ocr(
    filepath: str, page_indices: Optional[set[int]] = None
) -> List[Document]:
    """OCR embedded PDF images using pypdf as a compatibility fallback."""
    from pypdf import PdfReader

    start_time = time.monotonic()
    reader = PdfReader(filepath)
    pages = reader.pages
    documents: List[Document] = []
    total_images = 0

    logger.info(
        "PDF pypdf embedded-image OCR fallback started | Filepath: %s | Pages: %d",
        filepath,
        len(pages),
    )

    for page_index, page in enumerate(pages):
        if page_indices is not None and page_index not in page_indices:
            documents.append(
                Document(
                    page_content="",
                    metadata={
                        "source": filepath,
                        "page": page_index,
                        "ocr_image_error_count": 0,
                    },
                )
            )
            continue

        page_parts = []
        page_ocr_error_count = 0

        for image_index, image in enumerate(page.images):
            total_images += 1
            if len(image.data) < PDF_EMBEDDED_OCR_MIN_IMAGE_BYTES:
                logger.debug(
                    "Skipping small embedded PDF image OCR | Filepath: %s | Page: %d | Image: %d | Bytes: %d | Min Bytes: %d",
                    filepath,
                    page_index + 1,
                    image_index + 1,
                    len(image.data),
                    PDF_EMBEDDED_OCR_MIN_IMAGE_BYTES,
                )
                continue
            image_text, had_error = _ocr_image_bytes_with_status(
                image.data,
                context=(
                    f"pdf_ocr filepath={filepath} page={page_index + 1} "
                    f"image={image_index + 1}"
                ),
            )
            if had_error:
                page_ocr_error_count += 1
            if image_text:
                page_parts.append(image_text)

        documents.append(
            Document(
                page_content="\n".join(page_parts).strip(),
                metadata={
                    "source": filepath,
                    "page": page_index,
                    "ocr_image_error_count": page_ocr_error_count,
                },
            )
        )

    total_chars = sum(len(doc.page_content) for doc in documents)
    logger.info(
        "PDF pypdf embedded-image OCR fallback completed | Filepath: %s | Pages: %d | Images: %d | Text Chars: %d | Duration: %.2fs",
        filepath,
        len(pages),
        total_images,
        total_chars,
        time.monotonic() - start_time,
    )
    return documents


def _load_pdf_page_renders_with_ocr(
    filepath: str, page_indices: Optional[set[int]] = None
) -> List[Document]:
    """OCR rasterized full-page renders when a PDF has no extractable text or embedded images."""
    try:
        import pypdfium2 as pdfium
    except Exception as e:
        logger.warning(
            "PDF page-render OCR fallback unavailable | Filepath: %s | Error: %s",
            filepath,
            e,
        )
        return []

    start_time = time.monotonic()
    documents: List[Document] = []
    pdf = None

    try:
        pdf = pdfium.PdfDocument(filepath)
        page_count = len(pdf)
        logger.info(
            "PDF page-render OCR fallback started | Filepath: %s | Pages: %d",
            filepath,
            page_count,
        )

        for page_index in range(page_count):
            if page_indices is not None and page_index not in page_indices:
                documents.append(
                    Document(
                        page_content="",
                        metadata={"source": filepath, "page": page_index},
                    )
                )
                continue

            page = None
            page_text = ""
            try:
                page = pdf[page_index]
                rendered_page = page.render(scale=2).to_pil()
                image_buffer = BytesIO()
                rendered_page.save(image_buffer, format="PNG")
                page_text = _ocr_image_bytes(
                    image_buffer.getvalue(),
                    context=f"pdf_page_ocr filepath={filepath} page={page_index + 1}",
                ).strip()
            except Exception as e:
                logger.warning(
                    "PDF page-render OCR fallback failed | Filepath: %s | Page: %d | Error: %s",
                    filepath,
                    page_index + 1,
                    e,
                )
            finally:
                if page is not None and hasattr(page, "close"):
                    page.close()

            documents.append(
                Document(
                    page_content=page_text,
                    metadata={"source": filepath, "page": page_index},
                )
            )

        total_chars = sum(len(doc.page_content) for doc in documents)
        logger.info(
            "PDF page-render OCR fallback completed | Filepath: %s | Pages: %d | Text Chars: %d | Duration: %.2fs",
            filepath,
            page_count,
            total_chars,
            time.monotonic() - start_time,
        )
        return documents
    finally:
        if pdf is not None and hasattr(pdf, "close"):
            pdf.close()


def _extract_text_from_table(table) -> List[str]:
    """Extract cell text from a python-pptx table shape."""
    parts = []
    for row in table.rows:
        row_values = [cell.text.strip() for cell in row.cells if cell.text.strip()]
        if row_values:
            parts.append(" | ".join(row_values))
    return parts


def _extract_text_from_pptx_shape(shape) -> List[str]:
    """Extract text from a PPTX shape, including grouped shapes and tables."""
    parts: List[str] = []

    if getattr(shape, "has_text_frame", False):
        text = shape.text.strip()
        if text:
            parts.append(text)

    if getattr(shape, "has_table", False):
        parts.extend(_extract_text_from_table(shape.table))

    for child_shape in getattr(shape, "shapes", []):
        parts.extend(_extract_text_from_pptx_shape(child_shape))

    return parts


def _extract_ocr_from_pptx_shape(shape, *, filepath: str, slide_number: int) -> List[str]:
    """OCR images in a PPTX shape tree."""
    parts: List[str] = []

    image = getattr(shape, "image", None)
    if image is not None:
        image_text = _ocr_image_bytes(
            image.blob,
            context=f"pptx_ocr filepath={filepath} slide={slide_number}",
        )
        if image_text:
            parts.append(image_text)

    for child_shape in getattr(shape, "shapes", []):
        parts.extend(
            _extract_ocr_from_pptx_shape(
                child_shape, filepath=filepath, slide_number=slide_number
            )
        )

    return parts


def _load_pptx_with_python_pptx(filepath: str) -> List[Document]:
    """Load PPTX files directly for faster, more reliable text extraction."""
    from pptx import Presentation

    presentation = Presentation(filepath)
    documents: List[Document] = []
    ocr_slide_count = 0
    ocr_total_chars = 0
    ocr_total_duration = 0.0

    for slide_index, slide in enumerate(presentation.slides, start=1):
        slide_parts: List[str] = []

        for shape in slide.shapes:
            slide_parts.extend(_extract_text_from_pptx_shape(shape))

        if getattr(slide, "has_notes_slide", False):
            for shape in slide.notes_slide.shapes:
                slide_parts.extend(_extract_text_from_pptx_shape(shape))

        if not any(part.strip() for part in slide_parts):
            logger.info(
                "PPTX slide OCR fallback started | Filepath: %s | Slide: %d",
                filepath,
                slide_index,
            )
            slide_ocr_start = time.monotonic()
            ocr_parts: List[str] = []
            for shape in slide.shapes:
                ocr_parts.extend(
                    _extract_ocr_from_pptx_shape(
                        shape, filepath=filepath, slide_number=slide_index
                    )
                )
            slide_ocr_duration = time.monotonic() - slide_ocr_start
            slide_ocr_chars = sum(len(part) for part in ocr_parts)
            ocr_slide_count += 1
            ocr_total_chars += slide_ocr_chars
            ocr_total_duration += slide_ocr_duration
            slide_parts.extend(ocr_parts)
            logger.info(
                "PPTX slide OCR fallback completed | Filepath: %s | Slide: %d | Text Chars: %d | Duration: %.2fs",
                filepath,
                slide_index,
                slide_ocr_chars,
                slide_ocr_duration,
            )

        documents.append(
            Document(
                page_content="\n".join(
                    part.strip() for part in slide_parts if part and part.strip()
                ).strip(),
                metadata={"source": filepath, "page": slide_index},
            )
        )

    if ocr_slide_count:
        logger.info(
            "PPTX OCR fallback completed | Filepath: %s | Slides OCRed: %d | Total Slides: %d | Text Chars: %d | OCR Duration: %.2fs",
            filepath,
            ocr_slide_count,
            len(presentation.slides),
            ocr_total_chars,
            ocr_total_duration,
        )

    return documents


def get_loader(filename: str, file_content_type: str, filepath: str):
    """Get the appropriate document loader based on file type and/or content type."""
    file_ext = filename.split(".")[-1].lower()
    known_type = True

    # File Content Type reference:
    # ref.: https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/MIME_types/Common_types
    if file_ext == "pdf" or file_content_type == "application/pdf":
        loader = SafePyPDFLoader(filepath, extract_images=PDF_EXTRACT_IMAGES)
    elif file_ext == "csv" or file_content_type == "text/csv":
        # Detect encoding for CSV files
        encoding = detect_file_encoding(filepath)

        if encoding != "utf-8":
            # For non-UTF-8 encodings, we need to convert the file first
            # Create a temporary UTF-8 file
            temp_file = None
            try:
                with tempfile.NamedTemporaryFile(
                    mode="w", encoding="utf-8", suffix=".csv", delete=False
                ) as temp_file:
                    # Read the original file with detected encoding
                    with open(
                        filepath, "r", encoding=encoding, errors="replace"
                    ) as original_file:
                        content = original_file.read()
                        temp_file.write(content)

                    temp_filepath = temp_file.name

                # Use the temporary UTF-8 file with CSVLoader
                loader = CSVLoader(temp_filepath)

                # Store the temp file path for cleanup
                loader._temp_filepath = temp_filepath
            except Exception as e:
                # If temp file was created but there was an error, clean it up
                if temp_file and os.path.exists(temp_file.name):
                    os.unlink(temp_file.name)
                raise e
        else:
            loader = CSVLoader(filepath)
    elif file_ext == "rst":
        loader = UnstructuredRSTLoader(filepath, mode="elements")
    elif file_ext == "xml" or file_content_type in [
        "application/xml",
        "text/xml",
        "application/xhtml+xml",
    ]:
        loader = UnstructuredXMLLoader(filepath)
    elif file_ext in ["ppt", "pptx"] or file_content_type in [
        "application/vnd.ms-powerpoint",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    ]:
        if file_ext == "pptx":
            loader = SafePptxLoader(filepath)
        else:
            loader = UnstructuredPowerPointLoader(filepath)
    elif file_ext == "md" or file_content_type in [
        "text/markdown",
        "text/x-markdown",
        "application/markdown",
        "application/x-markdown",
    ]:
        loader = UnstructuredMarkdownLoader(filepath)
    elif file_ext == "epub" or file_content_type == "application/epub+zip":
        loader = UnstructuredEPubLoader(filepath)
    elif file_ext == "msg" or file_content_type in [
        "application/vnd.ms-outlook",
        "application/x-vnd.ms-outlook",
    ]:
        loader = SafeMsgLoader(filepath)
    elif file_ext in ["doc", "docx"] or file_content_type in [
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ]:
        loader = Docx2txtLoader(filepath)
    elif file_ext in ["xls", "xlsx"] or file_content_type in [
        "application/vnd.ms-excel",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ]:
        loader = UnstructuredExcelLoader(filepath)
    elif file_ext == "json" or file_content_type == "application/json":
        loader = TextLoader(filepath, autodetect_encoding=True)
    elif file_ext in known_source_ext or (
        file_content_type and file_content_type.find("text/") >= 0
    ):
        loader = TextLoader(filepath, autodetect_encoding=True)
    else:
        loader = TextLoader(filepath, autodetect_encoding=True)
        known_type = False

    return loader, known_type, file_ext


def clean_text(text: str) -> str:
    """
    Clean up text from PDF lopader

    :param text: The original text
    :return: Cleaned text
    """
    text = remove_null(text)
    text = remove_non_utf8(text)
    return text


def remove_null(text: str) -> str:
    """
    Remove NUL (0x00) characters from a string.

    :param text: The original text with potential NUL characters.
    :return: Cleaned text without NUL characters.
    """
    return text.replace("\x00", "")


def remove_non_utf8(text: str) -> str:
    """
    Remove invalid UTF-8 characters from a string, such as surrogate characters

    :param text: The original text with potential invalid utf-8 characters
    :return: Cleaned text without invalid utf-8 characters.
    """
    try:
        return text.encode("utf-8", "ignore").decode("utf-8")
    except UnicodeError:
        return text


def process_documents(documents: List[Document]) -> str:
    processed_text = ""
    last_page: Optional[int] = None
    doc_basename = ""

    for doc in documents:
        if "source" in doc.metadata:
            doc_basename = doc.metadata["source"].split("/")[-1]
            break

    processed_text += f"{doc_basename}\n"

    for doc in documents:
        current_page = doc.metadata.get("page")
        if current_page and current_page != last_page:
            processed_text += f"\n# PAGE {doc.metadata['page']}\n\n"
            last_page = current_page

        new_content = doc.page_content
        if processed_text.endswith(new_content[:CHUNK_OVERLAP]):
            processed_text += new_content[CHUNK_OVERLAP:]
        else:
            processed_text += new_content

    return processed_text.strip()


class SafePyPDFLoader:
    """
    PDF loader with a fast PyMuPDF text path and compatibility fallbacks.

    The class name is retained for API/test compatibility. Native text extraction
    uses PyMuPDF first because it is substantially faster than pypdf for typical
    PDF text extraction. If PyMuPDF cannot read a file, the previous PyPDFLoader
    path is used as a compatibility fallback. OCR fallbacks remain available for
    image-only PDFs.
    """

    def __init__(self, filepath: str, extract_images: bool = False):
        self.filepath = filepath
        self.extract_images = extract_images
        self.uses_ocr_executor = OCR_FALLBACK_ENABLED or AZURE_DOCUMENT_INTELLIGENCE_ENABLED
        self._temp_filepath = None  # For compatibility with cleanup function

    def _load_with_pymupdf(self) -> List[Document]:
        """Load PDF text directly with PyMuPDF, returning one document per page."""
        import fitz

        start_time = time.monotonic()
        documents: List[Document] = []
        with fitz.open(self.filepath) as pdf:
            for page_index in range(pdf.page_count):
                page = pdf.load_page(page_index)
                text = page.get_text("text", sort=True)
                page_image_count = len(page.get_images(full=True))
                documents.append(
                    Document(
                        page_content=text or "",
                        metadata={
                            "source": self.filepath,
                            "page": page_index,
                            "page_image_count": page_image_count,
                        },
                    )
                )

        total_chars = sum(len(doc.page_content) for doc in documents)
        logger.info(
            "PDF PyMuPDF extraction completed | Filepath: %s | Pages: %d | Text Chars: %d | Duration: %.2fs",
            self.filepath,
            len(documents),
            total_chars,
            time.monotonic() - start_time,
        )
        return documents

    def _load_with_pypdf(self) -> List[Document]:
        """Load PDF documents with pypdf, falling back to text-only extraction when needed."""
        loader = PyPDFLoader(self.filepath, extract_images=self.extract_images)

        try:
            return loader.load()
        except KeyError as e:
            if "/Filter" in str(e) and self.extract_images:
                logger.warning(
                    f"PDF image extraction failed for {self.filepath}, falling back to text-only: {e}"
                )
                fallback_loader = PyPDFLoader(self.filepath, extract_images=False)
                return fallback_loader.load()
            raise

    def load(self) -> List[Document]:
        """Load PDF documents with graceful fallback for scanned/image-only files."""
        try:
            documents = self._load_with_pymupdf()
        except Exception as e:
            logger.warning(
                "PDF PyMuPDF extraction failed, falling back to PyPDFLoader | filepath=%s | Error: %s",
                self.filepath,
                e,
            )
            documents = self._load_with_pypdf()

        if AZURE_DOCUMENT_INTELLIGENCE_ENABLED:
            azure_page_indices: Optional[set[int]] = None
            if _documents_have_text(documents):
                azure_page_indices = _pages_needing_render_ocr(documents)
                azure_page_indices |= _pages_with_ocr_errors(documents)
                if not azure_page_indices:
                    return documents
                logger.warning(
                    "PDF pages need OCR after native extraction, attempting Azure Document Intelligence | filepath=%s | Pages: %s",
                    self.filepath,
                    ",".join(str(page + 1) for page in sorted(azure_page_indices)),
                )
            else:
                logger.warning(
                    "PDF text extraction yielded no text, attempting Azure Document Intelligence OCR | filepath=%s",
                    self.filepath,
                )

            azure_documents = _load_pdf_with_azure_document_intelligence_ocr(
                self.filepath, page_indices=azure_page_indices
            )
            if _documents_have_text(azure_documents):
                if azure_page_indices:
                    documents = _merge_documents_by_page(documents, azure_documents)
                else:
                    return azure_documents

        if not OCR_FALLBACK_ENABLED:
            return documents

        image_page_indices, has_image_counts = _pages_with_embedded_images(documents)
        embedded_ocr_page_indices = image_page_indices if has_image_counts else None

        if embedded_ocr_page_indices is None or embedded_ocr_page_indices:
            if _documents_have_text(documents):
                logger.info(
                    "PDF native text extraction completed, supplementing pages with embedded-image OCR where needed | filepath=%s",
                    self.filepath,
                )
            else:
                logger.warning(
                    "PDF text extraction yielded no text, attempting embedded-image OCR fallback | filepath=%s",
                    self.filepath,
                )
            ocr_documents = _load_pdf_with_ocr(
                self.filepath, page_indices=embedded_ocr_page_indices
            )
            documents = _merge_documents_by_page(documents, ocr_documents)

        render_page_indices = _pages_needing_render_ocr(documents)
        render_page_indices |= _pages_with_ocr_errors(documents)

        if render_page_indices:
            logger.warning(
                "PDF pages still need full-page OCR after native/image extraction | filepath=%s | Pages: %s | Min Page Text Chars: %d",
                self.filepath,
                ",".join(str(page + 1) for page in sorted(render_page_indices)),
                PDF_PAGE_RENDER_MIN_TEXT_CHARS,
            )
            rendered_ocr_documents = _load_pdf_page_renders_with_ocr(
                self.filepath, page_indices=render_page_indices
            )
            documents = _merge_documents_by_page(documents, rendered_ocr_documents)

        return documents


class SafePptxLoader:
    """Load PPTX files with direct extraction first, then fall back to unstructured."""

    def __init__(self, filepath: str):
        self.filepath = filepath
        self.uses_ocr_executor = OCR_FALLBACK_ENABLED
        self._temp_filepath = None  # For compatibility with cleanup function

    def load(self) -> List[Document]:
        try:
            documents = _load_pptx_with_python_pptx(self.filepath)
            if _documents_have_text(documents):
                return documents
            logger.warning(
                "Direct PPTX extraction yielded no text, falling back to unstructured | filepath=%s",
                self.filepath,
            )
        except Exception as e:
            logger.warning(
                "Direct PPTX extraction failed, falling back to unstructured | filepath=%s | Error: %s",
                self.filepath,
                e,
            )

        fallback_loader = UnstructuredPowerPointLoader(self.filepath, mode="elements")
        return fallback_loader.load()


def _format_msg_recipients(recipients) -> str:
    """Format an iterable of oxmsg recipient objects as ``"Display Name <email>"``."""
    parts: List[str] = []
    for recipient in recipients or []:
        name = (getattr(recipient, "name", None) or "").strip()
        email = (getattr(recipient, "email_address", None) or "").strip()
        if name and email and name != email:
            parts.append(f"{name} <{email}>")
        elif email:
            parts.append(email)
        elif name:
            parts.append(name)
    return ", ".join(parts)


def _get_msg_header(msg, name: str) -> str:
    """Return a single message header value, falling back to empty string."""
    headers = getattr(msg, "message_headers", None)
    if not headers:
        return ""
    try:
        value = headers.get(name)
    except Exception:
        return ""
    return str(value).strip() if value else ""


def _build_msg_header_block(msg) -> tuple[str, dict]:
    """
    Build a human-readable header block and structured metadata for an Outlook message.

    The header lines are returned as the first portion of the document body so that
    fields such as Subject / From / To remain searchable after embedding, mirroring
    how mail clients display the message preamble.
    """
    subject = (getattr(msg, "subject", None) or "").strip()
    sender = (getattr(msg, "sender", None) or "").strip()
    to_line = _format_msg_recipients(getattr(msg, "recipients", None))
    # oxmsg does not expose cc/bcc directly; pull them from the MIME-style headers.
    cc_line = _get_msg_header(msg, "Cc")
    bcc_line = _get_msg_header(msg, "Bcc")
    sent_date = getattr(msg, "sent_date", None)
    sent_date_iso = sent_date.isoformat() if sent_date is not None else ""

    header_lines: List[str] = []
    if subject:
        header_lines.append(f"Subject: {subject}")
    if sender:
        header_lines.append(f"From: {sender}")
    if to_line:
        header_lines.append(f"To: {to_line}")
    if cc_line:
        header_lines.append(f"Cc: {cc_line}")
    if bcc_line:
        header_lines.append(f"Bcc: {bcc_line}")
    if sent_date_iso:
        header_lines.append(f"Date: {sent_date_iso}")

    attachment_names: List[str] = []
    for attachment in getattr(msg, "attachments", None) or []:
        file_name = (getattr(attachment, "file_name", None) or "").strip()
        if file_name:
            attachment_names.append(file_name)
    if attachment_names:
        header_lines.append("Attachments: " + ", ".join(attachment_names))

    metadata = {
        "subject": subject or None,
        "sender": sender or None,
        "recipients": to_line or None,
        "cc": cc_line or None,
        "bcc": bcc_line or None,
        "sent_date": sent_date_iso or None,
        "attachment_count": len(attachment_names),
        "attachment_filenames": attachment_names or None,
    }
    return "\n".join(header_lines), metadata


def _load_msg_with_oxmsg(filepath: str) -> List[Document]:
    """Load an Outlook .msg file directly with oxmsg for fast structured extraction."""
    from oxmsg import Message

    start_time = time.monotonic()
    msg = Message.load(filepath)
    header_block, header_metadata = _build_msg_header_block(msg)
    body = (getattr(msg, "body", None) or "").strip()
    if header_block and body:
        page_content = f"{header_block}\n\n{body}"
    else:
        page_content = header_block or body

    metadata: dict = {"source": filepath, "content_type": "outlook_msg"}
    for key, value in header_metadata.items():
        if value is not None:
            metadata[key] = value

    document = Document(page_content=page_content, metadata=metadata)

    logger.info(
        "Outlook MSG extraction completed | Filepath: %s | Body Chars: %d | Attachments: %d | Duration: %.2fs",
        filepath,
        len(document.page_content),
        metadata.get("attachment_count", 0),
        time.monotonic() - start_time,
    )
    return [document]


# Maximum nesting depth when recursing through embedded messages and attached
# .msg files. A small constant keeps pathological mail bombs from blowing up the
# loader; legitimate Outlook chains are seldom deeper than 2-3 levels.
MSG_MAX_RECURSION_DEPTH = int(os.getenv("MSG_MAX_RECURSION_DEPTH", "5"))


def _build_msg_header_block_extract_msg(msg) -> tuple[str, dict]:
    """Build a header preamble and metadata dict for an extract-msg ``Message``.

    Mirrors :func:`_build_msg_header_block` (which targets oxmsg's API) so that the
    document body produced for embedded messages is shaped identically to top-level
    messages, regardless of which library parsed them.
    """
    subject = (getattr(msg, "subject", None) or "").strip()
    sender = (getattr(msg, "sender", None) or "").strip()
    to_line = (getattr(msg, "to", None) or "").strip()
    cc_line = (getattr(msg, "cc", None) or "").strip()
    bcc_line = (getattr(msg, "bcc", None) or "").strip()

    sent_date = getattr(msg, "date", None)
    if hasattr(sent_date, "isoformat"):
        sent_date_iso = sent_date.isoformat()
    elif isinstance(sent_date, str):
        sent_date_iso = sent_date.strip()
    else:
        sent_date_iso = ""

    attachment_names: List[str] = []
    for attachment in getattr(msg, "attachments", None) or []:
        name = (
            getattr(attachment, "longFilename", None)
            or getattr(attachment, "shortFilename", None)
            or ""
        )
        if isinstance(name, str) and name.strip():
            attachment_names.append(name.strip())

    header_lines: List[str] = []
    if subject:
        header_lines.append(f"Subject: {subject}")
    if sender:
        header_lines.append(f"From: {sender}")
    if to_line:
        header_lines.append(f"To: {to_line}")
    if cc_line:
        header_lines.append(f"Cc: {cc_line}")
    if bcc_line:
        header_lines.append(f"Bcc: {bcc_line}")
    if sent_date_iso:
        header_lines.append(f"Date: {sent_date_iso}")
    if attachment_names:
        header_lines.append("Attachments: " + ", ".join(attachment_names))

    metadata = {
        "subject": subject or None,
        "sender": sender or None,
        "recipients": to_line or None,
        "cc": cc_line or None,
        "bcc": bcc_line or None,
        "sent_date": sent_date_iso or None,
        "attachment_count": len(attachment_names),
        "attachment_filenames": attachment_names or None,
    }
    return "\n".join(header_lines), metadata


def _extract_msg_body_text(msg) -> str:
    """Return the best plain-text body available on an extract-msg message.

    Falls back to converting the HTML body when only ``htmlBody`` is populated
    (common for messages composed in Outlook with formatting and no plain part).
    """
    body = getattr(msg, "body", None)
    if isinstance(body, str) and body.strip():
        return body.strip()

    html_body = getattr(msg, "htmlBody", None)
    if isinstance(html_body, (bytes, bytearray)):
        try:
            html_body = html_body.decode("utf-8", errors="replace")
        except Exception:
            html_body = ""
    if isinstance(html_body, str) and html_body.strip():
        try:
            from bs4 import BeautifulSoup

            return BeautifulSoup(html_body, "html.parser").get_text("\n").strip()
        except Exception:
            return html_body.strip()
    return ""


def _msg_attachment_display_name(attachment, fallback_index: int) -> str:
    """Pick a human-readable name for an attachment, falling back to its index."""
    for attr in ("longFilename", "shortFilename", "displayName"):
        value = getattr(attachment, attr, None)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return f"attachment_{fallback_index + 1}"


def _is_embedded_msg_attachment(attachment) -> bool:
    """Return True if ``attachment`` is an embedded .msg (vs a binary file blob)."""
    try:
        from extract_msg.attachments.emb_msg_att import EmbeddedMsgAttachment
    except Exception:
        EmbeddedMsgAttachment = None  # type: ignore[assignment]

    if EmbeddedMsgAttachment is not None and isinstance(
        attachment, EmbeddedMsgAttachment
    ):
        return True

    # Older/newer extract-msg versions expose the kind via an enum on .type.
    attach_type = getattr(attachment, "type", None)
    type_name = getattr(attach_type, "name", None) or str(attach_type)
    if isinstance(type_name, str) and type_name.upper().endswith("MSG"):
        # An EmbeddedMsgAttachment exposes its parsed inner message via .data;
        # plain MSG-by-bytes attachments expose raw bytes there instead.
        data = getattr(attachment, "data", None)
        return data is not None and not isinstance(data, (bytes, bytearray))
    return False


def _walk_extract_msg_message(
    msg,
    *,
    documents: List[Document],
    source: str,
    breadcrumbs: List[str],
    depth: int,
    max_depth: int,
) -> None:
    """Append documents for ``msg`` and recurse into its attachments.

    ``breadcrumbs`` is the path *to* this message (excluding it). The message's
    own subject becomes the next breadcrumb segment, both for its own document
    metadata and for the recursion into its children.
    """
    if depth > max_depth:
        logger.warning(
            "Outlook MSG recursion depth exceeded, skipping nested message | source=%s | depth=%d | max=%d",
            source,
            depth,
            max_depth,
        )
        return

    header_block, header_metadata = _build_msg_header_block_extract_msg(msg)
    body = _extract_msg_body_text(msg)
    if header_block and body:
        page_content = f"{header_block}\n\n{body}"
    else:
        page_content = header_block or body

    own_id = (header_metadata.get("subject") or "(message)").strip()
    own_path = breadcrumbs + [own_id]

    metadata: dict = {
        "source": source,
        "content_type": "outlook_msg" if depth == 0 else "outlook_msg_embedded",
        "msg_depth": depth,
        "msg_breadcrumbs": " > ".join(own_path),
    }
    for key, value in header_metadata.items():
        if value is not None:
            metadata[key] = value

    documents.append(Document(page_content=page_content, metadata=metadata))

    for index, attachment in enumerate(getattr(msg, "attachments", None) or []):
        try:
            _walk_extract_msg_attachment(
                attachment,
                index=index,
                documents=documents,
                source=source,
                breadcrumbs=own_path,
                depth=depth + 1,
                max_depth=max_depth,
            )
        except Exception as e:
            logger.warning(
                "Failed to extract MSG attachment | source=%s | index=%d | Error: %s",
                source,
                index,
                e,
            )


def _walk_extract_msg_attachment(
    attachment,
    *,
    index: int,
    documents: List[Document],
    source: str,
    breadcrumbs: List[str],
    depth: int,
    max_depth: int,
) -> None:
    """Process a single attachment: recurse for nested .msg, parse files otherwise."""
    name = _msg_attachment_display_name(attachment, index)

    if _is_embedded_msg_attachment(attachment):
        inner_msg = getattr(attachment, "data", None)
        if inner_msg is None:
            logger.info(
                "Embedded MSG attachment had no parsed body | source=%s | name=%s",
                source,
                name,
            )
            return
        # Pass the parent's path through unchanged; the inner message will
        # append its own subject to the breadcrumb trail.
        _walk_extract_msg_message(
            inner_msg,
            documents=documents,
            source=source,
            breadcrumbs=breadcrumbs,
            depth=depth,
            max_depth=max_depth,
        )
        return

    data = getattr(attachment, "data", None)
    if not isinstance(data, (bytes, bytearray)) or not data:
        # Covers SignedAttachment, BrokenAttachment, UnsupportedAttachment, etc.
        attach_type = type(attachment).__name__
        logger.info(
            "Skipping non-binary MSG attachment | source=%s | name=%s | type=%s",
            source,
            name,
            attach_type,
        )
        return

    breadcrumbs_str = " > ".join(breadcrumbs + [name])
    suffix = os.path.splitext(name)[1] or ""
    tmp_path: Optional[str] = None
    attachment_docs: List[Document] = []
    try:
        with tempfile.NamedTemporaryFile(suffix=suffix, delete=False) as tmp:
            tmp.write(data)
            tmp_path = tmp.name
        attachment_docs = _load_attachment_text_documents(
            filename=name,
            mimetype=getattr(attachment, "mimetype", None),
            filepath=tmp_path,
        )
    except Exception as e:
        logger.warning(
            "Failed to extract attachment text | source=%s | name=%s | Error: %s",
            source,
            name,
            e,
        )
    finally:
        if tmp_path is not None:
            try:
                os.unlink(tmp_path)
            except Exception:
                pass

    extracted_chars = 0
    for ad in attachment_docs:
        page_content = getattr(ad, "page_content", None) or ""
        if not isinstance(page_content, str) or not page_content.strip():
            continue
        md = dict(getattr(ad, "metadata", None) or {})
        md["source"] = source
        md["content_type"] = "outlook_msg_attachment"
        md["attachment_filename"] = name
        md["msg_depth"] = depth
        # Preserve nested breadcrumbs produced by recursive .msg attachments.
        existing_crumbs = md.get("msg_breadcrumbs")
        if isinstance(existing_crumbs, str) and existing_crumbs.strip():
            md["msg_breadcrumbs"] = f"{breadcrumbs_str} > {existing_crumbs}"
        else:
            md["msg_breadcrumbs"] = breadcrumbs_str
        documents.append(Document(page_content=page_content, metadata=md))
        extracted_chars += len(page_content)

    if not extracted_chars:
        logger.info(
            "Attachment yielded no extractable text | source=%s | name=%s | mimetype=%s | bytes=%d",
            source,
            name,
            getattr(attachment, "mimetype", None),
            len(data),
        )


def _load_attachment_text_documents(
    *, filename: str, mimetype: Optional[str], filepath: str
) -> List[Document]:
    """Dispatch an attachment file through :func:`get_loader` to extract text."""
    loader, _, _ = get_loader(filename, mimetype or "", filepath)
    try:
        return loader.load()
    finally:
        cleanup_temp_encoding_file(loader)


def _load_msg_with_extract_msg(
    filepath: str, max_depth: int = MSG_MAX_RECURSION_DEPTH
) -> List[Document]:
    """Load an Outlook .msg file using extract-msg with full attachment recursion.

    Returns one document per logical "leaf" piece of content:

    * the top-level message (header block + body),
    * one document per nested embedded message (header block + body), and
    * one or more documents per file attachment, produced by the standard loader
      dispatch (PDFs, DOCX, PPTX, XLSX, etc.) so each attachment's text becomes
      independently searchable.
    """
    import extract_msg

    start_time = time.monotonic()
    documents: List[Document] = []

    msg = extract_msg.openMsg(filepath)
    try:
        _walk_extract_msg_message(
            msg,
            documents=documents,
            source=filepath,
            breadcrumbs=[],
            depth=0,
            max_depth=max_depth,
        )
    finally:
        try:
            msg.close()
        except Exception:
            pass

    total_chars = sum(
        len(doc.page_content)
        for doc in documents
        if isinstance(getattr(doc, "page_content", None), str)
    )
    embedded = sum(
        1
        for doc in documents
        if doc.metadata.get("content_type") == "outlook_msg_embedded"
    )
    attachments = sum(
        1
        for doc in documents
        if doc.metadata.get("content_type") == "outlook_msg_attachment"
    )
    logger.info(
        "Outlook MSG extraction (extract-msg) completed | Filepath: %s | Docs: %d | Embedded: %d | Attachments: %d | Text Chars: %d | Duration: %.2fs",
        filepath,
        len(documents),
        embedded,
        attachments,
        total_chars,
        time.monotonic() - start_time,
    )
    return documents


class SafeMsgLoader:
    """
    Load Outlook .msg files with full support for embedded messages and attachments.

    The loader prefers :mod:`extract_msg` because it understands embedded
    ``EmbeddedMsgAttachment`` payloads and exposes attached file blobs that we
    can route back through :func:`get_loader` to extract text from PDFs, Office
    documents, and similar attachments. We keep the simpler :mod:`oxmsg` and
    Unstructured paths as fallbacks for cases where extract-msg cannot parse a
    message (malformed OLE containers, edge cases in attachment streams, etc.).
    """

    def __init__(self, filepath: str):
        self.filepath = filepath
        self.uses_ocr_executor = False
        self._temp_filepath = None  # For compatibility with cleanup_temp_encoding_file

    def load(self) -> List[Document]:
        try:
            documents = _load_msg_with_extract_msg(self.filepath)
            if _documents_have_text(documents):
                return documents
            logger.warning(
                "extract-msg yielded no text, falling back to oxmsg | filepath=%s",
                self.filepath,
            )
        except Exception as e:
            logger.warning(
                "extract-msg extraction failed, falling back to oxmsg | filepath=%s | Error: %s",
                self.filepath,
                e,
            )

        try:
            documents = _load_msg_with_oxmsg(self.filepath)
            if _documents_have_text(documents):
                return documents
            logger.warning(
                "oxmsg yielded no text, falling back to UnstructuredEmailLoader | filepath=%s",
                self.filepath,
            )
        except Exception as e:
            logger.warning(
                "oxmsg extraction failed, falling back to UnstructuredEmailLoader | filepath=%s | Error: %s",
                self.filepath,
                e,
            )

        fallback_loader = UnstructuredEmailLoader(self.filepath, mode="single")
        return fallback_loader.load()
