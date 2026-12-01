"""
Custom retriever for Collective Agreements / TBS policies documents.
"""

import json
import logging
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import chromadb
from chromadb.config import Settings as ChromaSettings

from app.agentic.chroma_embeddings import LangChainChromaEmbeddingFunction
from app.agentic.lm_config import build_agentic_lm
from app.config import AGT_RAG_MODEL_NAME_DEFAULT, embeddings as app_embeddings
from app.utils.pii_presidio import anonymize_text_for_agentic_ingest

logger = logging.getLogger(__name__)
logger.setLevel(logging.DEBUG)


def extract_header_metadata_from_md_file(md_path: Path) -> dict[str, Any]:
    """
    Extract metadata from the header block of an .md file (content before first ---).
    Parses lines like **Key:** value into a dict. Also captures the first # title.
    Used for collective-agreements (Abbreviation, Source, Union, Signing date, Expiry date)
    and policies (Abbreviation, Source).
    """
    if not md_path.exists():
        return {}
    try:
        content = md_path.read_text(encoding="utf-8")
    except Exception:
        return {}
    header = content.split("---", 1)[0].strip()
    if not header:
        return {}
    result: dict[str, Any] = {}
    # First line may be # Title
    first_line = header.split("\n", 1)[0].strip()
    if first_line.startswith("#"):
        result["title"] = first_line.lstrip("# ").strip()
    # Parse **Key:** value lines
    kv_pattern = re.compile(r"^\*\*(.+?):\*\*\s*(.*)$", re.MULTILINE)
    for m in kv_pattern.finditer(header):
        key = m.group(1).strip()
        value = m.group(2).strip()
        if key and value:
            # Normalize keys to snake_case for consistency
            key_normalized = key.lower().replace(" ", "_")
            result[key_normalized] = value
    return result


def extract_metadata_from_content(content: str, fallback_title: str = "") -> dict[str, Any]:
    """
    Extract additional metadata from document content.
    Returns dict with 'title' (derived from first line after ---) and
    'index_of_contents' (list of heading strings with markdown level, e.g. "## Part 1: general").
    """
    content_after_sep = content.split("---\n", 1)[1] if "---\n" in content else content
    first_line = content_after_sep.lstrip().split("\n")[0].strip("# ").strip() if content_after_sep.strip() else ""
    heading_pattern = re.compile(r"^(#{1,6})\s+(.+)$", re.MULTILINE)
    index_of_contents = [
        m.group(1) + " " + m.group(2).strip().strip("*").strip()
        for m in heading_pattern.finditer(content_after_sep)
    ]
    title = first_line or fallback_title
    return {"title": title, "index_of_contents": index_of_contents}


def load_md_documents(docs_dir: str | Path) -> list[dict[str, Any]]:
    """
    Load markdown documents from a directory (one file per collective agreement).
    Returns list of dicts with 'text' and 'metadata' (filename, etc.).
    """
    docs_dir = Path(docs_dir)
    if not docs_dir.exists():
        logger.warning("retriever: documents directory not found docs_dir=%s", docs_dir)
        raise FileNotFoundError(f"Documents directory not found: {docs_dir}")

    documents = []
    for md_file in docs_dir.glob("*.md"):
        content = md_file.read_text(encoding="utf-8")
        content_metadata = extract_metadata_from_content(content, fallback_title=md_file.stem)
        documents.append(
            {
                "text": content,
                "metadata": {
                    "source": md_file.name,
                    "path": str(md_file),
                    **content_metadata,
                },
            }
        )
    logger.info("retriever: loaded %d documents from docs_dir=%s", len(documents), docs_dir)
    return documents


def chunk_document(text: str, chunk_size: int = 1000, overlap: int = 200) -> list[str]:
    """
    Split a document into overlapping chunks for better retrieval.
    """
    chunks_with_pos = _chunk_document_with_positions(text, chunk_size, overlap)
    return [c for c, _ in chunks_with_pos if c]


def _chunk_document_with_positions(
    text: str, chunk_size: int = 1000, overlap: int = 200
) -> list[tuple[str, int]]:
    """
    Split a document into overlapping chunks, returning (chunk_text, start_position).
    """
    chunks = []
    start = 0
    while start < len(text):
        end = start + chunk_size
        chunk = text[start:end]
        # Try to break at paragraph/section boundary
        if end < len(text):
            last_newline = chunk.rfind("\n\n")
            if last_newline > chunk_size // 2:
                chunk = chunk[: last_newline + 1]
                end = start + last_newline + 1
        chunk_text = chunk.strip()
        if chunk_text:
            chunks.append((chunk_text, start))
        start = end - overlap
    return chunks


def _chunk_by_headings(text: str) -> list[tuple[str, int]]:
    """
    Split a document into chunks at markdown heading boundaries.
    Each chunk is one heading plus all content until the next heading (or end of document).
    Returns (chunk_text, start_position) for each chunk.
    """
    headings = _get_headings_with_positions(text)
    if not headings:
        chunk = text.rstrip()
        return [(chunk, 0)] if chunk else []

    chunks: list[tuple[str, int]] = []
    for i, (pos, _level, _markdown) in enumerate(headings):
        chunk_start = pos
        chunk_end = headings[i + 1][0] if i + 1 < len(headings) else len(text)
        chunk_text = text[chunk_start:chunk_end].rstrip()
        if chunk_text:
            chunks.append((chunk_text, chunk_start))
    return chunks


def _get_headings_with_positions(text: str) -> list[tuple[int, int, str]]:
    """
    Return list of (position, level, heading_markdown) for all headings in text.
    """
    heading_pattern = re.compile(r"^(#{1,6})\s+(.+)$", re.MULTILINE)
    return [
        (m.start(), len(m.group(1)), m.group(1) + " " + m.group(2).strip().strip("*").strip())
        for m in heading_pattern.finditer(text)
    ]


def _get_headings_with_positions_dict(text: str) -> dict[str, tuple[int, int]]:
    """
    Return dict mapping heading_markdown -> (position, level) for all headings in text.
    """
    heading_pattern = re.compile(r"^(#{1,6})\s+(.+)$", re.MULTILINE)
    result: dict[str, tuple[int, int]] = {}
    for m in heading_pattern.finditer(text):
        heading_str = m.group(1) + " " + m.group(2).strip().strip("*").strip()
        result[heading_str] = (m.start(), len(m.group(1)))
    return result


def _get_heading_path_at_position(
    position: int, headings: list[tuple[int, int, str]]
) -> list[str]:
    """
    Return the heading path (all active headings) at the given character position.
    Uses the last heading at each level that appears before position.
    """
    headings_before = [(pos, level, text) for pos, level, text in headings if pos <= position]
    # Keep last heading at each level
    by_level: dict[int, str] = {}
    for pos, level, text in headings_before:
        by_level[level] = text
        # Clear deeper levels when a new heading at this level appears
        for l in range(level + 1, 7):
            by_level.pop(l, None)
    return [by_level[l] for l in sorted(by_level)]


def text_headings_only(text: str) -> list[str]:
    """
    Return a list of lines that are markdown headings (e.g. #, ##, ..., ######).
    Every other line is omitted.
    """
    heading_pattern = re.compile(r"^(#{1,6})\s+(.+)$", re.MULTILINE)
    lines = text.splitlines()
    return [line for line in lines if heading_pattern.match(line)]


# Single source of defaults for RAG loader (API body + build_rag_loader).
# ChromaDB default embedding model (all-MiniLM-L6-v2) has max batch size ~5461.
RAG_LOADER_DEFAULT_CHUNK_SIZE = 2000
RAG_LOADER_DEFAULT_OVERLAP = 200
RAG_LOADER_DEFAULT_BATCH_SIZE = 5000

# Written next to Chroma persist dir; read at query time for LLM context.
RAG_CORPUS_SUMMARY_FILENAME = "corpus_summary.json"
# Max characters of document index sent to the summarization LLM (avoid huge policy trees).
RAG_CORPUS_SUMMARY_INDEX_MAX_CHARS = 24000


def _build_documents_index_for_corpus_summary(docs_dir: Path, raw_docs: list[dict[str, Any]]) -> str:
    """One line per document: filename + header metadata for LLM corpus summary."""
    lines: list[str] = []
    for doc in raw_docs:
        src = doc["metadata"].get("source", "")
        path = docs_dir / src
        meta = extract_header_metadata_from_md_file(path)
        title = meta.get("title") or doc["metadata"].get("title", src)
        bits = [src, title]
        for key in ("abbreviation", "union", "signing_date", "expiry_date", "source"):
            if meta.get(key):
                bits.append(f"{key}={meta[key]}")
        lines.append(" | ".join(str(b) for b in bits if b))
    return "\n".join(lines)


def _fallback_corpus_summary(knowledge_base_name: str, document_count: int, truncated: bool) -> str:
    suffix = " (document list was truncated for the summarizer)." if truncated else ""
    return (
        f"The knowledge base «{knowledge_base_name}» contains {document_count} indexed markdown "
        f"document(s). Each file typically corresponds to one collective agreement or policy corpus "
        f"with structured headings for retrieval.{suffix}"
    )


def _generate_corpus_summary_llm(
    *,
    knowledge_base_name: str,
    document_count: int,
    documents_index: str,
    lm_model: str,
) -> str:
    """Single paragraph via DSPy + configured LM (LiteLLM format)."""
    import dspy

    class CorpusSummarySignature(dspy.Signature):
        """Summarize the indexed document set for a RAG assistant."""

        knowledge_base_name: str = dspy.InputField(desc="Name of the knowledge base")
        document_count: str = dspy.InputField(desc="Exact number of documents as digits only")
        documents_index: str = dspy.InputField(desc="One line per document: filename and metadata")
        summary: str = dspy.OutputField(
            desc="Exactly one paragraph (3–6 sentences). State the exact document count. "
            "Describe themes and coverage. Mention only documents from the index; do not invent files."
        )

    lm = build_agentic_lm(lm_model)
    predict = dspy.Predict(CorpusSummarySignature)
    ctx = getattr(getattr(dspy, "settings", None), "context", None)
    if ctx is None:
        raise RuntimeError("dspy.settings.context required for corpus summary generation")
    with ctx(lm=lm):
        out = predict(
            knowledge_base_name=knowledge_base_name,
            document_count=str(document_count),
            documents_index=documents_index,
        )
    return (getattr(out, "summary", None) or "").strip()


def _persist_corpus_summary(
    persist_dir: Path,
    *,
    knowledge_base_name: str,
    document_count: int,
    lm_model: str,
    summary: str,
    llm_ok: bool,
) -> None:
    payload = {
        "summary": summary,
        "document_count": document_count,
        "knowledge_base_name": knowledge_base_name,
        "lm_model": lm_model,
        "llm_generated": llm_ok,
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }
    path = persist_dir / RAG_CORPUS_SUMMARY_FILENAME
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    logger.info("rag_loader: wrote corpus summary to %s (%d chars)", path, len(summary))


def build_rag_loader(
    docs_dir: str | Path,
    knowledge_base_name: str,
    persist_directory: str | Path | None = None,
    chunk_size: int = RAG_LOADER_DEFAULT_CHUNK_SIZE,
    overlap: int = RAG_LOADER_DEFAULT_OVERLAP,
    add_batch_size: int = RAG_LOADER_DEFAULT_BATCH_SIZE,
    lm_model: str = AGT_RAG_MODEL_NAME_DEFAULT,
) -> callable:
    """
    Build a retriever for collective agreement / TBS policy MD documents

    The returned callable has the signature (query: str, k: int, **kwargs) -> list
    and returns objects with a 'long_text' attribute, as expected by dspy.Retrieve.

    Args:
        docs_dir: Directory containing .md files
        knowledge_base_name: Knowledge base (collective-agreements, tbs-policies)
        persist_directory: Optional path to persist ChromaDB (for reuse)
        chunk_size: Character size per chunk
        overlap: Overlap between chunks
        add_batch_size: Max chunks per collection.add() call (avoids ChromaDB batch limit)
        lm_model: LiteLLM model id for one-shot corpus summary paragraph at index time

    Returns:
        A callable retriever compatible with dspy.configure(rm=...)
    """
    docs_dir = Path(docs_dir)
    # Derive collection name and default persist path from knowledge_base_name
    collection_name = knowledge_base_name.replace("-", "_")
    default_persist = docs_dir / f".chroma_{collection_name}"
    persist_path = str(persist_directory) if persist_directory else None

    logger.info(
        "retriever: building retriever docs_dir=%s knowledge_base=%s persist_dir=%s chunk_size=%d overlap=%d",
        docs_dir,
        knowledge_base_name,
        persist_path or str(default_persist),
        chunk_size,
        overlap,
    )
    # Initialize ChromaDB with env-configurable embeddings (OpenAI, Azure, etc.)
    #   EMBEDDINGS_PROVIDER=azure
    #   EMBEDDINGS_MODEL=text-embedding-3-small
    #   RAG_AZURE_OPENAI_API_KEY=<your-api-key>
    #   RAG_AZURE_OPENAI_ENDPOINT=<your-endpoint>
    #   RAG_AZURE_OPENAI_API_VERSION=<api-version> #Optional

    persist_dir = persist_path or str(default_persist)
    client = chromadb.PersistentClient(
        path=persist_dir,
        settings=ChromaSettings(anonymized_telemetry=False),
    )
    embedding_fn = LangChainChromaEmbeddingFunction(app_embeddings)
    try:
        client.delete_collection(collection_name)
    except Exception:
        pass
    collection = client.create_collection(
        name=collection_name,
        metadata={
            "description": f"Knowledge base: {knowledge_base_name}",
            "knowledge_base_name": knowledge_base_name,
        },
        embedding_function=embedding_fn,
    )

    # Load and chunk documents
    raw_docs = load_md_documents(docs_dir)
    all_chunks = []
    all_metadatas = []
    all_ids = []

    for i, doc in enumerate(raw_docs):
        logger.debug("rag_loader: processing document %s", doc["metadata"]["source"])
        doc_text = anonymize_text_for_agentic_ingest(doc["text"], language=None)
        headings = _get_headings_with_positions(doc_text)
        headings_dict = _get_headings_with_positions_dict(doc_text)
        chunks_with_pos = _chunk_by_headings(doc_text)
        chunk_start_idx = len(all_metadatas)
        for j, (chunk, start_pos) in enumerate(chunks_with_pos):
            chunk_id = f"{doc['metadata']['source']}_{i}_{j}"
            heading_path = _get_heading_path_at_position(start_pos, headings)
            heading_parent = heading_path[-2] if len(heading_path) >= 2 else ""
            heading_path_str = " > ".join(heading_path) if heading_path else ""
            all_chunks.append(chunk)
            all_metadatas.append(
                {
                    "source": doc["metadata"]["source"],
                    "title": doc["metadata"]["title"],
                    "heading": heading_path[-1] if heading_path else "",
                    "heading_path": heading_path_str,
                    "heading_parent": heading_parent,
                }
            )
            all_ids.append(chunk_id)
            logger.debug(f"chunk_id: {chunk_id} heading_parent: {heading_parent} heading_path: {heading_path} ")

        # ChromaDB metadata only supports str/int/float/bool; serialize dict as JSON
        table_of_contents = headings_dict
        if table_of_contents:
            toc_json = json.dumps({k: [v[0], v[1]] for k, v in table_of_contents.items()})
            for meta in all_metadatas[chunk_start_idx:]:
                meta["table_of_contents"] = toc_json

    # Add to collection in batches (ChromaDB embedding model has max batch size ~5461)
    logger.info("retriever: adding %d documents to collection=%s in batches of %d", len(all_chunks), collection_name, add_batch_size)
    if all_chunks:
        for i in range(0, len(all_chunks), add_batch_size):
            batch_chunks = all_chunks[i : i + add_batch_size]
            batch_metadatas = all_metadatas[i : i + add_batch_size]
            batch_ids = all_ids[i : i + add_batch_size]
            collection.add(
                documents=batch_chunks,
                metadatas=batch_metadatas,
                ids=batch_ids,
            )
            logger.debug("retriever: added batch %d-%d to %s", i, i + len(batch_chunks), collection_name)
        logger.info(
            "retriever: indexed %d documents into %d chunks collection=%s",
            len(raw_docs),
            len(all_chunks),
            collection_name,
        )
    else:
        logger.warning("retriever: no documents to index docs_dir=%s", docs_dir)
    logger.info("retriever: collection=%s created", collection_name)

    # LLM corpus summary (persisted for query-time context)
    persist_dir_path = Path(persist_dir)
    persist_dir_path.mkdir(parents=True, exist_ok=True)
    n_docs = len(raw_docs)
    if n_docs == 0:
        summary = (
            f"No markdown documents were found in {docs_dir}; the knowledge base «{knowledge_base_name}» is empty."
        )
        _persist_corpus_summary(
            persist_dir_path,
            knowledge_base_name=knowledge_base_name,
            document_count=0,
            lm_model=lm_model,
            summary=summary,
            llm_ok=False,
        )
    else:
        full_index = _build_documents_index_for_corpus_summary(docs_dir, raw_docs)
        truncated = len(full_index) > RAG_CORPUS_SUMMARY_INDEX_MAX_CHARS
        index_for_llm = full_index[:RAG_CORPUS_SUMMARY_INDEX_MAX_CHARS]
        if truncated:
            index_for_llm += "\n... [truncated]"
        llm_ok = False
        summary = _fallback_corpus_summary(knowledge_base_name, n_docs, truncated)
        try:
            summary = _generate_corpus_summary_llm(
                knowledge_base_name=knowledge_base_name,
                document_count=n_docs,
                documents_index=index_for_llm,
                lm_model=lm_model,
            )
            if not summary:
                summary = _fallback_corpus_summary(knowledge_base_name, n_docs, truncated)
            else:
                llm_ok = True
        except Exception as e:
            logger.warning("rag_loader: corpus summary LLM failed, using fallback: %s", e)
            summary = _fallback_corpus_summary(knowledge_base_name, n_docs, truncated)
        _persist_corpus_summary(
            persist_dir_path,
            knowledge_base_name=knowledge_base_name,
            document_count=n_docs,
            lm_model=lm_model,
            summary=summary,
            llm_ok=llm_ok,
        )
    from app.agentic.corpus_metadata_query import RAG_CORPUS_CATALOG_FILENAME, persist_corpus_catalog

    persist_corpus_catalog(persist_dir_path, docs_dir, raw_docs)
    try:
        collection.modify(
            metadata={
                "description": f"Knowledge base: {knowledge_base_name}",
                "knowledge_base_name": knowledge_base_name,
                "document_count": n_docs,
                "corpus_summary_path": RAG_CORPUS_SUMMARY_FILENAME,
                "corpus_catalog_path": RAG_CORPUS_CATALOG_FILENAME,
            }
        )
    except Exception as e:
        logger.debug("rag_loader: collection.modify metadata skipped: %s", e)

    def retrieve(query: str, *, k: int = 3, **kwargs) -> list:
        logger.warning("rag_query should be used")
        passages = []
        return passages

    return retrieve

