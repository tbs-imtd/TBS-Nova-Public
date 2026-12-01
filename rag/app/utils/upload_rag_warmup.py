from __future__ import annotations

import time

from app.utils.lang_detect import warm_langid
from app.utils.pii_presidio import warm_presidio


def warm_standard_upload_rag_document_pipeline() -> dict[str, float | bool | str]:
    """Preload the standard upload document-preparation dependencies."""
    overall_started = time.perf_counter()

    langid_started = time.perf_counter()
    langid_language = warm_langid()
    langid_ms = round((time.perf_counter() - langid_started) * 1000, 3)

    presidio_started = time.perf_counter()
    presidio_warmed = warm_presidio()
    presidio_ms = round((time.perf_counter() - presidio_started) * 1000, 3)

    total_ms = round((time.perf_counter() - overall_started) * 1000, 3)
    return {
        "langid_language": langid_language,
        "langid_ms": langid_ms,
        "presidio_warmed": presidio_warmed,
        "presidio_ms": presidio_ms,
        "total_ms": total_ms,
    }
