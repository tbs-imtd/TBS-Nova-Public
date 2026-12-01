"""English/French language inference using langid (local, offline)."""

from __future__ import annotations

import threading
from typing import Any, Iterable, List, Optional

import langid

_lock = threading.Lock()
# langid is unreliable on very short strings; fall back to default.
MIN_TEXT_CHARS_FOR_DETECTION = 20
_MAX_SAMPLE = 8000
_WARMUP_SAMPLE = (
    "This warmup sample primes English and French language detection for uploads."
)


def detect_en_or_fr_from_text(text: str, default: str = "en") -> str:
    """
    Classify text as English or French. Other languages are mapped to ``default``
    when not using restricted classification; with ``en``/``fr`` restriction, only
    those two labels are returned.
    """
    if not text:
        return default if default in ("en", "fr") else "en"
    stripped = text.strip()
    if len(stripped) < MIN_TEXT_CHARS_FOR_DETECTION:
        return default if default in ("en", "fr") else "en"
    sample = stripped[:_MAX_SAMPLE]
    with _lock:
        langid.set_languages(["en", "fr"])
        code, _ = langid.classify(sample)
    return code if code in ("en", "fr") else "en"


def _aggregate_sample(documents: Iterable[Any], max_chars: int = _MAX_SAMPLE) -> str:
    parts: List[str] = []
    n = 0
    for doc in documents:
        pc = getattr(doc, "page_content", None) or ""
        if not pc.strip():
            continue
        parts.append(pc)
        n += len(pc)
        if n >= max_chars:
            break
    joined = "\n".join(parts)
    return joined[:max_chars]


def apply_inferred_en_fr_language(documents: List[Any]) -> None:
    """
    Set ``metadata[\"language\"]`` on documents that lack it: reuse the first
    explicit language in the batch, or run langid on aggregated text.
    """
    with_pages = [d for d in documents if getattr(d, "page_content", None)]
    first_lang: Optional[str] = None
    for doc in with_pages:
        lang = (doc.metadata or {}).get("language")
        if lang:
            first_lang = str(lang)
            break
    if first_lang:
        for doc in with_pages:
            md = doc.metadata or {}
            if not md.get("language"):
                doc.metadata = {**md, "language": first_lang}
        return
    sample = _aggregate_sample(with_pages)
    if not sample.strip():
        return
    detected = detect_en_or_fr_from_text(sample)
    for doc in with_pages:
        md = doc.metadata or {}
        if not md.get("language"):
            doc.metadata = {**md, "language": detected}


def warm_langid() -> str:
    """Initialize langid and restrict classification to the supported languages."""
    return detect_en_or_fr_from_text(_WARMUP_SAMPLE)
