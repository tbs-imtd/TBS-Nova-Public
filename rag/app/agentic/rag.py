"""
DSPy RAG pipeline for Canada collective agreements / TBS policies.
"""

from pathlib import Path
from typing import Any, Literal

import dspy
from dspy.retrievers import Retrieve

from app.agentic import RAGMode
from app.agentic.lm_config import build_agentic_lm
from app.config import AGT_RAG_MODEL_NAME_DEFAULT, logger


def _router_signature():
    return dspy.Signature(
        "question, available_documents -> document_to_search",
        instructions=(
            "Given a user question and a comma-separated list of available document filenames (e.g. it.md, pa.md), "
            "choose the single document most relevant to the question. "
            "Return exactly one filename from the list, or the word 'all' if the question applies to all documents or no single document is clearly best."
        ),
    )


def _toc_relevance_signature():
    return dspy.Signature(
        "question, table_of_contents -> relevant_entries",
        instructions=(
            "Given a user question and a table of contents (one section per line), "
            "list only the section titles that are relevant to answering the question. "
            "Return them one per line, using the exact same wording as in the table of contents. "
            "If all are relevant or the question is general, you may return all entries. "
            "Output only the relevant lines, nothing else."
        ),
    )


class CollectionsRAG(dspy.Module):
    """
    RAG pipeline for knowledge base on collective agreements / TBS policies.
    Architecture: Router (optional) -> Retrieve -> ChainOfThought (context + question -> answer)
    """

    def __init__(
        self,
        k: int = 3,
        knowledge_base_name: str | None = None,
        docs_dir: str | Path | None = None,
    ):
        super().__init__()
        self.k = k
        self.knowledge_base_name = knowledge_base_name
        self.docs_dir = Path(docs_dir) if docs_dir else None
        self.available_sources = self._compute_available_sources()
        self.router = dspy.Predict(_router_signature())
        self.toc_relevance = dspy.Predict(_toc_relevance_signature())
        self.retrieve = Retrieve(k=k)
        self.generate_answer = dspy.ChainOfThought(
            "context, question -> answer",
            n=1,
        )


    def _compute_available_sources(self) -> list[str]:
        """List .md filenames in docs_dir for the router to choose from."""
        if not self.docs_dir or not self.docs_dir.exists():
            return []
        return sorted(p.name for p in self.docs_dir.glob("*.md"))

    def _infer_by_doc_filter(self, question: str) -> str | None:
        """
        Use LLM router to pick a single document to search, or None for all.
        For collective-agreements we route by document (e.g. it.md, pa.md).
        For policies we route by language (e.g. doc-eng-*.md, doc-fra-*.md).
        """
        if not self.available_sources:
            return None
        # Policies: many doc-eng-*.md / doc-fra-*.md; skip router and search all
        if self.knowledge_base_name == "tbs-policies":
            logger.debug("rag: tbs-policies knowledge base, skipping document router")
            return None
        # Optional: skip router when too many sources (e.g. policies by path only)
        docs_dir_str = str(self.docs_dir or "")
        if "policies" in docs_dir_str and len(self.available_sources) > 50:
            logger.debug("rag: policies-style docs_dir with many sources, skipping document router")
            return None
        try:
            out = self.router(
                question=question,
                available_documents=", ".join(self.available_sources),
            )
            doc = (getattr(out, "document_to_search", None) or "").strip()
            if not doc or doc.lower() == "all":
                return None
            doc_lower = doc.lower()
            if doc_lower.endswith(".md"):
                candidate = doc
            else:
                candidate = f"{doc}.md"
            if candidate in self.available_sources:
                logger.debug("rag: router selected document_to_search=%s", candidate)
                return candidate
            for s in self.available_sources:
                if s.lower() == doc_lower or s.lower() == doc_lower + ".md":
                    logger.debug("rag: router selected document_to_search=%s", s)
                    return s
        except Exception as e:
            logger.warning("rag: router failed, searching all documents: %s", e)
        return None

    def _relevant_toc_entries(
        self, question: str, table_of_contents: list[str] | dict[str, tuple[int, int]]
    ) -> list[str]:
        """
        Use LLM to select which table_of_contents entries are relevant to the question.
        table_of_contents: list[str] or dict[str, tuple[int, int]] (heading -> (position, level)).
        """
        if not table_of_contents:
            return []
        toc_list = list(table_of_contents.keys()) if isinstance(table_of_contents, dict) else table_of_contents
        if not toc_list:
            return []
        try:
            toc_text = "\n".join(table_of_contents)
            out = self.toc_relevance(question=question, table_of_contents=toc_text)
            raw = (getattr(out, "relevant_entries", None) or "").strip()
            if not raw:
                return []
            # Parse newline- or comma-separated lines; match back to table_of_contents
            lines = [line.strip() for line in raw.replace(",", "\n").splitlines() if line.strip()]
            toc_set = {e.strip() for e in toc_list}
            toc_lower = {e.strip().lower(): e.strip() for e in toc_list}
            result = []
            for line in lines:
                if line in toc_set:
                    result.append(line)
                elif line.lower() in toc_lower:
                    result.append(toc_lower[line.lower()])
                else:
                    for toc_entry in toc_list:
                        if toc_entry.strip() in line or line in toc_entry.strip():
                            result.append(toc_entry.strip())
                            break
            unique = list(dict.fromkeys(result))
            return unique if unique else toc_list
        except Exception as e:
            logger.warning("rag: toc_relevance failed, using full table_of_contents: %s", e)
            return toc_list

    def forward(self, question: str, corpus_summary: str | None = None) -> dspy.Prediction:
        import dspy

        # Determine which document to search. TO DO: handle multi search
        by_doc_filter = self._infer_by_doc_filter(question)

        # Retrieve table_of_contents for the filtered document (matches by_doc_filter)
        table_of_contents: list[str] | None = None
        relevant_toc_entries: list[str] | None = None
        rm = getattr(dspy.settings, "rm", None)
        if by_doc_filter and hasattr(rm, "get_table_of_contents"):
            table_of_contents = rm.get_table_of_contents(by_doc_filter)
            if table_of_contents:
                logger.debug("rag: retrieved table_of_contents for source=%s (%d entries)", by_doc_filter, len(table_of_contents))

                # LLM: determine which table_of_contents entries are relevant to the query (before retrieve)
                relevant_toc_entries = self._relevant_toc_entries(question, table_of_contents)
                if relevant_toc_entries:
                    logger.debug("rag: toc_relevance selected %d entries", len(relevant_toc_entries))

        # Retrieve passages with full metadata (call retriever directly to get source/title/heading/chunk_id)
        passages_with_meta = []
        if rm is not None:
            passages_with_meta = rm(
                query=question,
                k=self.k,
                by_doc_filter=by_doc_filter,
                relevant_toc_entries=relevant_toc_entries if relevant_toc_entries else None,
            )
        passage_texts = [getattr(p, "long_text", p) if hasattr(p, "long_text") else str(p) for p in passages_with_meta]
        num_passages = len(passage_texts)
        logger.debug("rag: retrieved %d passages for question=%s", num_passages, question[:60])

        # Generate answer using the context and question
        context_parts = []
        cs = corpus_summary
        if cs is None:
            rm_cs = getattr(dspy.settings, "rm", None)
            if rm_cs is not None and hasattr(rm_cs, "get_corpus_summary"):
                cs = rm_cs.get_corpus_summary()
        if cs and str(cs).strip():
            context_parts.append(
                "Corpus overview (LLM-generated at index time; use for scope, document count, and what this "
                "knowledge base covers):\n"
                + str(cs).strip()
            )
        toc_list = list(table_of_contents.keys()) if isinstance(table_of_contents, dict) else table_of_contents if table_of_contents else []
        toc_for_context = (relevant_toc_entries if relevant_toc_entries else toc_list) if toc_list else None
        if toc_for_context:
            context_parts.append("Relevant sections (table of contents):\n" + "\n".join(toc_for_context))
        context_parts.append("\n\n---\n\n".join(passage_texts))
        context = "\n\n---\n\n".join(context_parts)
        logger.debug("rag: context=%s", context[:200] if context else "")
        result = self.generate_answer(context=context, question=question)
        logger.debug("rag: generated answer len=%d", len(result.answer) if result.answer else 0)

        # Attach retrieval metadata for API response (Source, Title, Heading, Chunk_IDs, Content)
        result.sources = [getattr(p, "source", None) or getattr(p, "metadata", {}).get("source") for p in passages_with_meta]
        result.titles = [getattr(p, "title", None) or getattr(p, "metadata", {}).get("title") for p in passages_with_meta]
        result.headings = [getattr(p, "heading_path", None) or getattr(p, "heading", None) or getattr(p, "metadata", {}).get("heading_path") or getattr(p, "metadata", {}).get("heading") for p in passages_with_meta]
        result.chunk_ids = [getattr(p, "chunk_id", None) for p in passages_with_meta]
        result.retrieved_content = passage_texts
        result.corpus_summary = (str(cs).strip() if cs else "") or None

        return result


def rag_pipeline(
    docs_dir: str,
    knowledge_base_name: str,
    mode: Literal["loader", "query"],
    lm_model: str = AGT_RAG_MODEL_NAME_DEFAULT,
    k: int = 3,
) -> CollectionsRAG:
    """
    Create and configure the RAG pipeline for collective agreements / TBS policies.

    Args:
        docs_dir: Path to directory containing .md documents
        knowledge_base_name: Knowledge base (collective-agreements, tbs-policies)
        mode: Pipeline mode: "loader" or "query"
        lm_model: Language model for generation (LiteLLM format)
        k: Number of passages to retrieve

    Returns:
        Configured CollectionsRAG module
    """
    if mode not in (RAGMode.LOADER, RAGMode.QUERY):
        raise ValueError(f"mode must be {RAGMode.LOADER!r} or {RAGMode.QUERY!r}, got {mode!r}")

    if mode == RAGMode.LOADER:
        from app.agentic.rag_loader import build_rag_loader
        rm = build_rag_loader(
            docs_dir, knowledge_base_name=knowledge_base_name, lm_model=lm_model
        )
    else:  # mode == RAGMode.QUERY
        from app.agentic.rag_query import build_rag_query
        rm = build_rag_query(docs_dir, knowledge_base_name=knowledge_base_name)

    logger.info(
        "rag: creating pipeline docs_dir=%s knowledge_base=%s mode=%s lm_model=%s k=%d",
        docs_dir,
        knowledge_base_name,
        mode,
        lm_model,
        k,
    )

    if mode == RAGMode.QUERY:
        return CollectionsRAG(
            k=k,
            knowledge_base_name=knowledge_base_name,
            docs_dir=docs_dir,
        )
    return CollectionsRAG(k=k)


def run_rag_with_scoped_settings(
    *,
    question: str,
    docs_dir: str,
    knowledge_base_name: str,
    mode: Literal["loader", "query"],
    lm_model: str = AGT_RAG_MODEL_NAME_DEFAULT,
    k: int = 3,
    corpus_summary: str | None = None,
    usage_lms: list[Any] | None = None,
):
    """
    Run a RAG pipeline under a scoped DSPy settings context.

    DSPy settings are global; calling dspy.configure() per request is not thread-safe.
    Using a scoped context isolates lm/rm per call and avoids cross-thread mutation errors.

    corpus_summary: Optional text prepended to LLM context. If None in query mode, loaded
    from index-time ``corpus_summary.json`` via the retriever (see build_rag_loader).
    """
    if mode not in (RAGMode.LOADER, RAGMode.QUERY):
        raise ValueError(f"mode must be {RAGMode.LOADER!r} or {RAGMode.QUERY!r}, got {mode!r}")

    corpus_summary_metadata: dict | None = None
    lm = build_agentic_lm(lm_model)
    if usage_lms is not None:
        usage_lms.append(lm)

    if mode == RAGMode.LOADER:
        from app.agentic.rag_loader import build_rag_loader
        rm = build_rag_loader(
            docs_dir, knowledge_base_name=knowledge_base_name, lm_model=lm_model
        )
        rag = CollectionsRAG(k=k)
    else:
        from pathlib import Path

        from app.agentic.corpus_metadata_query import try_metadata_only_answer
        from app.agentic.rag_loader import RAG_CORPUS_SUMMARY_FILENAME

        try:
            mo = try_metadata_only_answer(
                question,
                knowledge_base_name,
                docs_dir,
                lm_model,
                lm=lm,
            )
        except Exception as e:
            logger.warning("rag: metadata-only query path failed, using RAG: %s", e)
            mo = None
        if mo is not None:
            answer, route_details = mo
            summary_text = None
            summary_meta = None
            chroma_name = knowledge_base_name.replace("-", "_")
            summary_path = (
                Path(docs_dir) / f".chroma_{chroma_name}" / RAG_CORPUS_SUMMARY_FILENAME
            )
            if summary_path.is_file():
                try:
                    import json as _json

                    summary_meta = _json.loads(summary_path.read_text(encoding="utf-8"))
                    summary_text = (
                        summary_meta.get("summary")
                        if isinstance(summary_meta, dict)
                        else None
                    )
                except Exception:
                    pass
            result = dspy.Prediction(
                answer=answer,
                reasoning=(
                    "Answer computed from document header metadata (expiry/signing dates); "
                    "not from retrieved agreement text."
                ),
                sources=[],
                titles=[],
                headings=[],
                chunk_ids=[],
                retrieved_content=[],
            )
            result.corpus_summary = summary_text
            result.corpus_summary_metadata = summary_meta
            result.metadata_query_route = route_details
            return result

        from app.agentic.rag_query import build_rag_query
        rm = build_rag_query(docs_dir, knowledge_base_name=knowledge_base_name)
        rag = CollectionsRAG(
            k=k,
            knowledge_base_name=knowledge_base_name,
            docs_dir=docs_dir,
        )
        if corpus_summary is None and hasattr(rm, "get_corpus_summary"):
            corpus_summary = rm.get_corpus_summary()
        if hasattr(rm, "get_corpus_summary_metadata"):
            corpus_summary_metadata = rm.get_corpus_summary_metadata()

    # DSPy >=3 provides a scoped settings context manager.
    ctx = getattr(getattr(dspy, "settings", None), "context", None)
    if ctx is None:
        raise RuntimeError(
            "DSPy settings context manager not found (expected dspy.settings.context). "
            "Upgrade dspy>=3 or adjust to your installed DSPy version."
        )

    with ctx(lm=lm, rm=rm):
        result = rag(question=question, corpus_summary=corpus_summary)

    if corpus_summary_metadata is not None:
        result.corpus_summary_metadata = corpus_summary_metadata
    elif mode == RAGMode.QUERY:
        result.corpus_summary_metadata = getattr(rm, "get_corpus_summary_metadata", lambda: None)()  # type: ignore[misc]
    return result
