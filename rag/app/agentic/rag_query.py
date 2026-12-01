"""
Custom retriever for Collective Agreements / TBS policies documents.
"""

import json
import logging
from pathlib import Path
from typing import Any

import chromadb
from chromadb.config import Settings as ChromaSettings

from app.agentic.chroma_embeddings import LangChainChromaEmbeddingFunction
from app.agentic.rag_loader import RAG_CORPUS_SUMMARY_FILENAME
from app.config import embeddings as app_embeddings

logger = logging.getLogger(__name__)
logger.setLevel(logging.DEBUG)

def build_rag_query(
    docs_dir: str | Path,
    knowledge_base_name: str,
    persist_directory: str | Path | None = None,
) -> callable:
    """
    Build a rag query pipeline for collective agreement / TBS policy MD documents

    The returned callable has the signature (query: str, k: int, **kwargs) -> list
    and returns objects with a 'long_text' attribute, as expected by dspy.Retrieve.

    Returns:
        A callable retriever compatible with dspy.configure(rm=...)
    """

    # TODO implement validations for existing collection and data load
    logger.info("rag_query: building rag query pipeline")

    docs_dir = Path(docs_dir)
    # Derive collection name and default persist path from knowledge_base_name
    collection_name = knowledge_base_name.replace("-", "_")
    default_persist = docs_dir / f".chroma_{collection_name}"
    persist_path = str(persist_directory) if persist_directory else None


    # Use same env-configurable embeddings as loader (OpenAI, Azure, etc.)
    persist_dir = persist_path or str(default_persist)
    client = chromadb.PersistentClient(
        path=persist_dir,
        settings=ChromaSettings(anonymized_telemetry=False),
    )
    embedding_fn = LangChainChromaEmbeddingFunction(app_embeddings)

    # check if collection exists
    try:
        collection = client.get_collection(
            collection_name,
            embedding_function=embedding_fn,
        )
    except Exception:
        logger.error("rag_query: collection=%s not found in persist_dir=%s", collection_name, persist_dir)
        raise ValueError(f"Collection {collection_name} not found")

    logger.info("rag_query: collection=%s retrieved", collection_name)

    corpus_summary_path = Path(persist_dir) / RAG_CORPUS_SUMMARY_FILENAME
    _corpus_payload: dict[str, Any] | None = None
    if corpus_summary_path.is_file():
        try:
            _corpus_payload = json.loads(corpus_summary_path.read_text(encoding="utf-8"))
        except Exception as e:
            logger.warning("rag_query: could not read corpus_summary: %s", e)

    class DotDict(dict):
        """Simple dict that allows attribute access for long_text."""

        def __getattr__(self, name):
            return self.get(name)

    def retrieve(query: str, *, k: int = 3, **kwargs) -> list:
        by_doc_filter = kwargs.get("by_doc_filter")
        relevant_toc_entries = kwargs.get("relevant_toc_entries") or []
        # Request more results when filtering by toc so we have enough after filtering
        # n_results = k * 3 if relevant_toc_entries else k
        n_results = k
        query_kwargs = dict(
            query_texts=[query],
            n_results=n_results,
            include=["documents", "metadatas"],
        )
        where_conditions = []
        if by_doc_filter is not None:
            where_conditions.append({"source": by_doc_filter})
        if relevant_toc_entries:
            where_conditions.append({"$or": [{"heading": {"$in": relevant_toc_entries}}, {"heading_parent": {"$in": relevant_toc_entries}}]})
        if where_conditions:
            query_kwargs["where"] = where_conditions[0] if len(where_conditions) == 1 else {"$and": where_conditions}
        if by_doc_filter is not None:
            logger.info(
                "retriever: querying collection=%s query=%s k=%d where source=%s",
                collection_name, query, k, by_doc_filter,
            )
        else:
            logger.info("retriever: querying collection=%s query=%s k=%d", collection_name, query, k)
        if relevant_toc_entries:
            logger.debug("retriever: filtering by relevant_toc_entries (%d entries)", len(relevant_toc_entries))

        results = collection.query(**query_kwargs)
        passages = []
        docs = results.get("documents", [[]])
        metadatas = results.get("metadatas", [[]])
        ids = results.get("ids", [[]])
        toc_set = {e.strip() for e in relevant_toc_entries} if relevant_toc_entries else None

        if docs and docs[0]:
            for i, doc in enumerate(docs[0]):
                meta = metadatas[0][i] if metadatas and metadatas[0] and i < len(metadatas[0]) else {}
                heading = (meta.get("heading") or "").strip()
                heading_parent = (meta.get("heading_parent") or "").strip()
                heading_path = (meta.get("heading_path") or "").strip()
                if toc_set:
                    path_parts = [p.strip() for p in heading_path.split(" > ")] if heading_path else []
                    if heading not in toc_set and not any(p in toc_set for p in path_parts):
                        continue
                chunk_id = ids[0][i] if ids and ids[0] and i < len(ids[0]) else None
                p = DotDict(long_text=doc, metadata=meta, chunk_id=chunk_id, **meta)
                passages.append(p)
                logger.debug("--------------------------------")
                logger.debug("chunk_id: %s", chunk_id)
                logger.debug("heading_path: %s heading: %s heading_parent: %s", heading_path, heading, heading_parent)
                logger.debug("passage: %s", p.long_text)
                if relevant_toc_entries and len(passages) >= k:
                    break
        logger.info("retriever: retrieved %d passages for query=%s", len(passages), query[:60])

        return passages

    def get_table_of_contents(by_doc_filter: str | None) -> dict[str, tuple[int, int]] | list[str] | None:
        """
        Return table_of_contents for the document matching by_doc_filter.
        Format from build_rag_loader: dict[str, tuple[int, int]] (heading -> (position, level)).
        Stored as JSON in ChromaDB; parses and returns as dict.
        """
        if not by_doc_filter:
            return None
        try:
            results = collection.get(
                where={"source": by_doc_filter},
                limit=1,
                include=["metadatas"],
            )
            metadatas = results.get("metadatas") or []
            if not metadatas:
                return None
            first_meta = metadatas[0] if not isinstance(metadatas[0], list) else (metadatas[0][0] if metadatas[0] else None)
            if first_meta:
                toc = first_meta.get("table_of_contents")
                if toc is None:
                    return None
                if isinstance(toc, str):
                    parsed = json.loads(toc)
                    if isinstance(parsed, dict):
                        return {k: tuple(v) for k, v in parsed.items()}
                    if isinstance(parsed, list):
                        return parsed
                if isinstance(toc, list):
                    return toc
        except Exception as e:
            logger.warning("retriever: get_table_of_contents failed for source=%s: %s", by_doc_filter, e)
        return None

    class Retriever:
        """Callable retriever that also exposes get_table_of_contents for the RAG pipeline."""

        def __call__(self, query: str, *, k: int = 3, **kwargs) -> list:
            return retrieve(query, k=k, **kwargs)

        def get_table_of_contents(self, by_doc_filter: str | None) -> list[str] | None:
            return get_table_of_contents(by_doc_filter)

        def get_corpus_summary(self) -> str | None:
            if not _corpus_payload:
                return None
            s = _corpus_payload.get("summary")
            return s.strip() if isinstance(s, str) and s.strip() else None

        def get_corpus_summary_metadata(self) -> dict[str, Any] | None:
            return dict(_corpus_payload) if _corpus_payload else None

    return Retriever()
