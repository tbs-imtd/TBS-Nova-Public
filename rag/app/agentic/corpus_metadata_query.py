"""
Metadata-only Q&A for collective agreements: LLM routes intent, Python computes answers
from persisted or on-the-fly document header catalog (signing/expiry dates).
"""

from __future__ import annotations

import json
import logging
import re
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

RAG_CORPUS_CATALOG_FILENAME = "corpus_catalog.json"

# Shown to the router LLM so it knows what can be answered without RAG.
METADATA_CAPABILITIES = """From each agreement markdown file we only have header fields:
filename (source), title, abbreviation, union, signing_date, expiry_date (text + parsed YYYY-MM-DD when possible).
We can answer: how many documents total; how many have expiry on/after a date (treated as still in effect);
how many are expired (expiry before today); how many expired in a given calendar year; and short lists of
matching filenames/abbreviations. We cannot answer pay rates, article text, or anything requiring document body."""

_VALID_INTENTS = frozenset(
    {
        "rag",
        "count_all",
        "count_in_effect",
        "count_expired",
        "count_expired_in_year",
        "list_all",
        "list_in_effect",
        "list_expired",
    }
)


def parse_header_date(value: str | None) -> date | None:
    """Parse YYYY-MM-DD from header strings; return None if missing or unparseable."""
    if not value or not isinstance(value, str):
        return None
    s = value.strip()
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", s)
    if not m:
        return None
    try:
        return date(int(m.group(1)), int(m.group(2)), int(m.group(3)))
    except ValueError:
        return None


def build_document_catalog(docs_dir: Path) -> dict[str, Any]:
    """Scan *.md and collect header metadata + parsed dates."""
    from app.agentic.rag_loader import extract_header_metadata_from_md_file

    docs_dir = Path(docs_dir)
    rows: list[dict[str, Any]] = []
    for md_file in sorted(docs_dir.glob("*.md")):
        meta = extract_header_metadata_from_md_file(md_file)
        exp_raw = meta.get("expiry_date")
        sig_raw = meta.get("signing_date")
        rows.append(
            {
                "source": md_file.name,
                "title": meta.get("title") or md_file.stem,
                "abbreviation": meta.get("abbreviation") or "",
                "union": meta.get("union") or "",
                "signing_date": sig_raw or "",
                "expiry_date": exp_raw or "",
                "expiry_parsed": parse_header_date(exp_raw).isoformat()
                if parse_header_date(exp_raw)
                else None,
                "signing_parsed": parse_header_date(sig_raw).isoformat()
                if parse_header_date(sig_raw)
                else None,
            }
        )
    return {
        "documents": rows,
        "built_at": datetime.now(timezone.utc).isoformat(),
    }


def load_or_build_catalog(docs_dir: str | Path) -> dict[str, Any]:
    docs_path = Path(docs_dir)
    collection_name = "collective_agreements"
    catalog_path = docs_path / f".chroma_{collection_name}" / RAG_CORPUS_CATALOG_FILENAME
    if catalog_path.is_file():
        try:
            data = json.loads(catalog_path.read_text(encoding="utf-8"))
            if isinstance(data, dict) and isinstance(data.get("documents"), list):
                return data
        except Exception as e:
            logger.warning("corpus_metadata: failed to load catalog %s: %s", catalog_path, e)
    return build_document_catalog(docs_path)


def persist_corpus_catalog(
    persist_dir: Path, docs_dir: Path, raw_docs: list[dict[str, Any]]
) -> None:
    """Call from rag_loader after loading raw_docs (same sources as index)."""
    if not raw_docs:
        catalog: dict[str, Any] = {"documents": [], "built_at": datetime.now(timezone.utc).isoformat()}
    else:
        catalog = build_document_catalog(docs_dir)
        indexed_sources = {d["metadata"]["source"] for d in raw_docs}
        catalog["documents"] = [r for r in catalog["documents"] if r["source"] in indexed_sources]
        catalog["built_at"] = datetime.now(timezone.utc).isoformat()
    persist_dir = Path(persist_dir)
    persist_dir.mkdir(parents=True, exist_ok=True)
    path = persist_dir / RAG_CORPUS_CATALOG_FILENAME
    path.write_text(json.dumps(catalog, ensure_ascii=False, indent=2), encoding="utf-8")
    logger.info("corpus_metadata: wrote catalog %s (%d docs)", path, len(catalog["documents"]))


def _doc_expiry(d: dict[str, Any]) -> date | None:
    if d.get("expiry_parsed"):
        try:
            return date.fromisoformat(d["expiry_parsed"])
        except ValueError:
            pass
    return parse_header_date(d.get("expiry_date"))


def classify_metadata_query(
    question: str,
    knowledge_base_name: str,
    lm_model: str,
    *,
    lm: Any | None = None,
) -> dict[str, Any]:
    """
    LLM decides if the question can be answered from header metadata only.
    Returns dict: use_metadata (bool), intent (str), ref_year (int | None).
    """
    import dspy

    class MetadataRouter(dspy.Signature):
        """Route user questions for the collective agreements knowledge base."""

        question: str = dspy.InputField()
        knowledge_base_name: str = dspy.InputField()
        capabilities: str = dspy.InputField(desc="What metadata-only answers are supported")
        use_metadata_only: str = dspy.OutputField(
            desc='Reply exactly "yes" or "no". yes only if the answer needs only filename/header fields above.'
        )
        intent: str = dspy.OutputField(
            desc="Exactly one: rag | count_all | count_in_effect | count_expired | "
            "count_expired_in_year | list_all | list_in_effect | list_expired"
        )
        ref_calendar_year: str = dspy.OutputField(
            desc="If intent is count_expired_in_year, a 4-digit year (e.g. expired during that calendar year). "
            "Otherwise empty. For 'last year' use the previous calendar year."
        )

    from app.agentic.lm_config import build_agentic_lm

    lm = lm or build_agentic_lm(lm_model)
    predict = dspy.Predict(MetadataRouter)
    ctx = getattr(getattr(dspy, "settings", None), "context", None)
    if ctx is None:
        raise RuntimeError("dspy.settings.context required")
    with ctx(lm=lm):
        out = predict(
            question=question.strip(),
            knowledge_base_name=knowledge_base_name,
            capabilities=METADATA_CAPABILITIES,
        )
    use_raw = (getattr(out, "use_metadata_only", None) or "").strip().lower()
    use_metadata = use_raw.startswith("y")
    intent = (getattr(out, "intent", None) or "rag").strip().lower().replace(" ", "_")
    intent = intent.replace("count_expired_in_calendar_year", "count_expired_in_year")
    if intent not in _VALID_INTENTS:
        intent = "rag"
    ref_year_str = (getattr(out, "ref_calendar_year", None) or "").strip()
    ref_year: int | None = None
    if ref_year_str.isdigit() and len(ref_year_str) == 4:
        ref_year = int(ref_year_str)
    return {"use_metadata": use_metadata, "intent": intent, "ref_year": ref_year}


def looks_like_metadata_question(question: str) -> bool:
    """Cheap filter: skip LLM router for clearly non-metadata questions."""
    q = question.lower().strip()
    if len(q) > 400:
        return False
    triggers = (
        "how many",
        "how much",
        "list ",
        "which agreement",
        "in effect",
        "expired",
        "still active",
        "currently in",
        "knowledge base",
        "do you know",
        "do you have",
    )
    if any(t in q for t in triggers):
        return True
    if "collective agreement" in q and len(q) < 220:
        return True
    return False


def keyword_metadata_fallback(question: str) -> dict[str, Any] | None:
    """If LLM routing fails, coarse keyword routing for common meta_queries."""
    q = question.lower()
    if "how many" not in q and not q.startswith("list ") and "which" not in q[:20]:
        return None
    if "in effect" in q or "currently in effect" in q or "still in effect" in q or "active" in q:
        return {"use_metadata": True, "intent": "count_in_effect", "ref_year": None}
    if "expired last year" in q or "expire last year" in q:
        y = date.today().year - 1
        return {"use_metadata": True, "intent": "count_expired_in_year", "ref_year": y}
    if "expired" in q and "year" not in q and "last year" not in q:
        if "how many" in q:
            return {"use_metadata": True, "intent": "count_expired", "ref_year": None}
    if "how many" in q and ("collective agreement" in q or "agreement" in q):
        if "expir" not in q and "effect" not in q and "active" not in q:
            return {"use_metadata": True, "intent": "count_all", "ref_year": None}
    return None


def execute_metadata_intent(
    intent: str,
    catalog: dict[str, Any],
    *,
    as_of: date | None = None,
    ref_year: int | None = None,
    list_max: int = 40,
) -> tuple[str, dict[str, Any]]:
    """
    Deterministic answer from catalog. Returns (answer_text, debug_details).
    """
    as_of = as_of or date.today()
    docs = catalog.get("documents") or []
    n_total = len(docs)
    details: dict[str, Any] = {
        "intent": intent,
        "as_of": as_of.isoformat(),
        "ref_year": ref_year,
        "total_documents": n_total,
    }

    def _lines_for(matching: list[dict[str, Any]]) -> list[str]:
        lines = []
        for d in matching:
            abbr = d.get("abbreviation") or ""
            exp = d.get("expiry_date") or d.get("expiry_parsed") or "?"
            lines.append(f"- {d.get('source', '')} ({abbr}) expiry {exp}")
        return lines

    with_expiry: list[tuple[dict[str, Any], date]] = []
    without_expiry: list[dict[str, Any]] = []
    for d in docs:
        exp = _doc_expiry(d)
        if exp is not None:
            with_expiry.append((d, exp))
        else:
            without_expiry.append(d)

    in_effect = [d for d, exp in with_expiry if exp >= as_of]
    expired = [d for d, exp in with_expiry if exp < as_of]

    if intent == "count_all":
        msg = (
            f"There are **{n_total}** collective agreement document(s) in this knowledge base "
            f"(one markdown file per agreement), as of {as_of.isoformat()}."
        )
        if without_expiry:
            msg += f" {len(without_expiry)} file(s) have no parseable expiry date in the header."
        details["count"] = n_total
        return msg, details

    if intent == "count_in_effect":
        n = len(in_effect)
        msg = (
            f"As of **{as_of.isoformat()}**, **{n}** agreement(s) have an expiry date on or after that date "
            f"(treated as still in effect for this count), out of {n_total} document(s) in the knowledge base."
        )
        if without_expiry:
            msg += (
                f" **{len(without_expiry)}** document(s) have no parseable expiry date and are excluded from this in-effect count."
            )
        details["count"] = n
        details["unknown_expiry_count"] = len(without_expiry)
        return msg, details

    if intent == "count_expired":
        n = len(expired)
        msg = (
            f"As of **{as_of.isoformat()}**, **{n}** agreement(s) have an expiry date before that date "
            f"(treated as expired for this count), out of {len(without_expiry) + len(with_expiry)} with known expiry."
        )
        if without_expiry:
            msg += f" **{len(without_expiry)}** document(s) have no parseable expiry date."
        details["count"] = n
        return msg, details

    if intent == "count_expired_in_year":
        y = ref_year
        if y is None:
            y = as_of.year - 1
        in_year = [(d, exp) for d, exp in with_expiry if exp.year == y]
        n = len(in_year)
        msg = (
            f"**{n}** agreement(s) have an expiry date in calendar year **{y}** "
            f"(based on header expiry dates only), out of {n_total} document(s)."
        )
        if without_expiry:
            msg += f" Documents without a parseable expiry date are not included."
        details["count"] = n
        details["ref_year"] = y
        return msg, details

    if intent == "list_all":
        lines = _lines_for(docs[:list_max])
        extra = len(docs) - list_max
        msg = f"Documents in the knowledge base ({n_total} total, showing up to {list_max}):\n" + "\n".join(lines)
        if extra > 0:
            msg += f"\n… and {extra} more."
        return msg, details

    if intent == "list_in_effect":
        lines = _lines_for(in_effect[:list_max])
        extra = len(in_effect) - list_max
        msg = (
            f"Agreements with expiry on or after {as_of.isoformat()} ({len(in_effect)} total, showing up to {list_max}):\n"
            + "\n".join(lines)
        )
        if extra > 0:
            msg += f"\n… and {extra} more."
        if without_expiry:
            msg += f"\n\n{len(without_expiry)} document(s) omitted (no parseable expiry)."
        details["count"] = len(in_effect)
        return msg, details

    if intent == "list_expired":
        lines = _lines_for(expired[:list_max])
        extra = len(expired) - list_max
        msg = (
            f"Agreements with expiry before {as_of.isoformat()} ({len(expired)} total, showing up to {list_max}):\n"
            + "\n".join(lines)
        )
        if extra > 0:
            msg += f"\n… and {extra} more."
        details["count"] = len(expired)
        return msg, details

    return "", details


def try_metadata_only_answer(
    question: str,
    knowledge_base_name: str,
    docs_dir: str | Path,
    lm_model: str,
    *,
    lm: Any | None = None,
) -> tuple[str, dict[str, Any]] | None:
    """
    If the question is metadata-only, return (answer, route_details).
    Otherwise return None (caller should run full RAG).
    """
    if knowledge_base_name != "collective-agreements":
        return None
    catalog = load_or_build_catalog(docs_dir)
    if not catalog.get("documents"):
        return None

    routed: dict[str, Any] | None = keyword_metadata_fallback(question)
    if routed and routed.get("use_metadata"):
        pass  # use routed
    elif not looks_like_metadata_question(question):
        return None
    else:
        try:
            routed = classify_metadata_query(
                question,
                knowledge_base_name,
                lm_model,
                lm=lm,
            )
        except Exception as e:
            logger.warning("corpus_metadata: LLM router failed: %s", e)
            routed = None
        if not routed or not routed.get("use_metadata"):
            return None

    if not routed or not routed.get("use_metadata"):
        return None
    intent = routed.get("intent") or "rag"
    if intent == "rag":
        return None

    answer, details = execute_metadata_intent(
        intent,
        catalog,
        ref_year=routed.get("ref_year"),
    )
    details["router"] = routed
    if not answer:
        return None
    return answer, details
