"""
PII detection and redaction via Microsoft Presidio (optional).

Document uploads use ``PRESIDIO_ANONYMIZE_ENABLED`` (default: true). Agentic
``/agentic/rag-loader`` indexing uses ``AGENTIC_PRESIDIO_ANONYMIZE_ENABLED``
(default: false). Presidio engines initialize when either flag is enabled; each
path only anonymizes when its own flag is on. When enabled, Presidio must be
installed and engines must load successfully; otherwise initialization raises
RuntimeError.

Loads spaCy models for **English** and **French** (see requirements.txt / local model
installs) so Presidio does not have to fall back to defaults. Override with
``PRESIDIO_SPACY_MODEL`` / ``PRESIDIO_SPACY_MODEL_EN`` / ``PRESIDIO_SPACY_MODEL_FR``.
"""

from __future__ import annotations

import os
import logging
import queue
import threading
from contextlib import contextmanager
from dataclasses import dataclass
from typing import Iterator, Optional, Tuple

_TRUE = ("true", "1", "yes", "y", "t")


def _env_flag(name: str, default: str) -> bool:
    return os.getenv(name, default).lower() in _TRUE


PRESIDIO_ANONYMIZE_ENABLED = _env_flag("PRESIDIO_ANONYMIZE_ENABLED", "true")
AGENTIC_PRESIDIO_ANONYMIZE_ENABLED = _env_flag(
    "AGENTIC_PRESIDIO_ANONYMIZE_ENABLED", "false"
)
# Default analyzer language when no per-call hint is provided (see resolve_analyzer_language).
PRESIDIO_LANGUAGE = os.getenv("PRESIDIO_LANGUAGE", "en")
# Presidio defaults to en_core_web_lg; prefer explicitly configured models.
PRESIDIO_SPACY_MODEL_EN = os.getenv(
    "PRESIDIO_SPACY_MODEL_EN",
    os.getenv("PRESIDIO_SPACY_MODEL", "models/nlp/_spacy_pkgs/en_core_web_lg/en_core_web_lg-3.8.0"),
)
PRESIDIO_SPACY_MODEL_FR = os.getenv("PRESIDIO_SPACY_MODEL_FR", "models/nlp/_spacy_pkgs/fr_core_news_lg/fr_core_news_lg-3.8.0")
PRESIDIO_SCORE_THRESHOLD = float(os.getenv("PRESIDIO_SCORE_THRESHOLD", "0.35"))
# Analyzer/anonymizer can be slow on huge strings; chunk to avoid failures.
PRESIDIO_MAX_TEXT_CHARS = int(os.getenv("PRESIDIO_MAX_TEXT_CHARS", "60000"))
# Presidio defaults to leniency=1, which treats dotted quads like 192.168.1.254 as phones.
PRESIDIO_PHONE_LENIENCY = min(
    3, max(0, int(os.getenv("PRESIDIO_PHONE_LENIENCY", "2")))
)

# spaCy/Presidio engines are not thread-safe; pool size caps concurrent analyze passes
# per process (memory ~= one en+fr model set per slot). This number should be equal to the number of workers in the app.
PRESIDIO_ENGINE_POOL_SIZE = max(
    1, int(os.getenv("PRESIDIO_ENGINE_POOL_SIZE", "2"))
)
_DEFAULT_PRESIDIO_ENTITIES = (
    "PERSON,EMAIL_ADDRESS,PHONE_NUMBER,US_SSN,CA_SIN,"
    "CREDIT_CARD,IBAN_CODE,MEDICAL_LICENSE"
)


def _parse_presidio_entities(raw: str) -> list[str]:
    return [entity.strip().upper() for entity in raw.split(",") if entity.strip()]


PRESIDIO_ENTITIES = _parse_presidio_entities(
    os.getenv("PRESIDIO_ENTITIES", _DEFAULT_PRESIDIO_ENTITIES)
)
PRESIDIO_SPACY_ENTITY_MAPPING = {
    "PERSON": "PERSON",
    "PER": "PERSON",
    "FAC": "LOCATION",
    "GPE": "LOCATION",
    "LOC": "LOCATION",
    "DATE": "DATE_TIME",
    "TIME": "DATE_TIME",
    "NORP": "NRP",
}
PRESIDIO_SPACY_LABELS_TO_IGNORE = [
    "CARDINAL",
    "EVENT",
    "LANGUAGE",
    "LAW",
    "MISC",
    "MONEY",
    "ORDINAL",
    "ORG",
    "PERCENT",
    "PRODUCT",
    "QUANTITY",
    "WORK_OF_ART",
]

logger = logging.getLogger(__name__)
logger.debug(
    "Presidio config | enabled=%s agentic_enabled=%s model_en=%s model_fr=%s "
    "score_threshold=%s max_text_chars=%s engine_pool_size=%s entities=%s",
    PRESIDIO_ANONYMIZE_ENABLED,
    AGENTIC_PRESIDIO_ANONYMIZE_ENABLED,
    PRESIDIO_SPACY_MODEL_EN,
    PRESIDIO_SPACY_MODEL_FR,
    PRESIDIO_SCORE_THRESHOLD,
    PRESIDIO_MAX_TEXT_CHARS,
    PRESIDIO_ENGINE_POOL_SIZE,
    ",".join(PRESIDIO_ENTITIES),
)

_pool_lock = threading.Lock()
_engine_pool: queue.Queue | None = None
_init_error: Optional[str] = None
_WARMUP_SAMPLES = {
    "en": "Warmup sample for Presidio from Jane Doe at ACME Corp.",
    "fr": "Exemple d echauffement Presidio pour Jean Dupont chez ACME.",
}


@dataclass(frozen=True)
class PresidioRedactionStats:
    """Small metrics payload for callers that need ingestion tracing."""

    input_chars: int = 0
    output_chars: int = 0
    segment_count: int = 0
    redaction_call_count: int = 0

    def as_dict(self, prefix: str = "pii") -> dict[str, int]:
        return {
            f"{prefix}_input_chars": self.input_chars,
            f"{prefix}_output_chars": self.output_chars,
            f"{prefix}_segment_count": self.segment_count,
            f"{prefix}_redaction_call_count": self.redaction_call_count,
        }


def _presidio_init_failure_message() -> str:
    return (
        "Presidio is enabled (PRESIDIO_ANONYMIZE_ENABLED and/or "
        "AGENTIC_PRESIDIO_ANONYMIZE_ENABLED) but failed to initialize: "
        f"{_init_error}. Install presidio-analyzer, presidio-anonymizer, and "
        "the spaCy models (en_core_web_lg, fr_core_news_lg). "
        "Override with PRESIDIO_SPACY_MODEL_EN / PRESIDIO_SPACY_MODEL_FR if needed."
    )


def _presidio_should_initialize_engines() -> bool:
    return PRESIDIO_ANONYMIZE_ENABLED or AGENTIC_PRESIDIO_ANONYMIZE_ENABLED


def _normalize_analyzer_language(raw: str) -> str:
    """Map common tags to Presidio/spaCy language codes (en | fr)."""
    low = raw.strip().lower()
    if low.startswith("fr") or low in ("fra", "french"):
        return "fr"
    if low.startswith("en") or low in ("eng", "english"):
        return "en"
    if low == "eng":
        return "en"
    if low == "fra":
        return "fr"
    return "en"


def resolve_analyzer_language(language: Optional[str] = None) -> str:
    """Language passed to Presidio ``analyze`` when not explicitly overridden per call."""
    if language is not None and str(language).strip():
        return _normalize_analyzer_language(str(language))
    return _normalize_analyzer_language(PRESIDIO_LANGUAGE)


def _create_engines() -> Tuple[object, object]:
    from presidio_analyzer import AnalyzerEngine
    from presidio_analyzer.nlp_engine import NlpEngineProvider
    from presidio_anonymizer import AnonymizerEngine

    nlp_configuration = {
        "nlp_engine_name": "spacy",
        "models": [
            {"lang_code": "en", "model_name": PRESIDIO_SPACY_MODEL_EN},
            {"lang_code": "fr", "model_name": PRESIDIO_SPACY_MODEL_FR},
        ],
        "ner_model_configuration": {
            "model_to_presidio_entity_mapping": PRESIDIO_SPACY_ENTITY_MAPPING,
            "labels_to_ignore": PRESIDIO_SPACY_LABELS_TO_IGNORE,
        },
    }
    nlp_engine = NlpEngineProvider(nlp_configuration=nlp_configuration).create_engine()
    analyzer = AnalyzerEngine(
        nlp_engine=nlp_engine,
        supported_languages=["en", "fr"],
    )
    _register_custom_recognizers(analyzer)
    anonymizer = AnonymizerEngine()
    return analyzer, anonymizer


def _ensure_engine_pool() -> queue.Queue:
    global _engine_pool, _init_error
    if not _presidio_should_initialize_engines():
        raise RuntimeError("Presidio engine pool requested while Presidio is disabled")
    if _init_error is not None:
        raise RuntimeError(_presidio_init_failure_message())
    if _engine_pool is not None:
        return _engine_pool
    with _pool_lock:
        if _init_error is not None:
            raise RuntimeError(_presidio_init_failure_message())
        if _engine_pool is not None:
            return _engine_pool
        try:
            pool: queue.Queue = queue.Queue(maxsize=PRESIDIO_ENGINE_POOL_SIZE)
            for _ in range(PRESIDIO_ENGINE_POOL_SIZE):
                pool.put(_create_engines())
            _engine_pool = pool
            return _engine_pool
        except Exception as e:
            _init_error = str(e)
            raise RuntimeError(_presidio_init_failure_message()) from e


@contextmanager
def _borrow_engines() -> Iterator[Tuple[object, object]]:
    pool = _ensure_engine_pool()
    engines = pool.get()
    try:
        yield engines
    finally:
        pool.put(engines)


def _load_engines() -> Tuple[Optional[object], Optional[object]]:
    """Return one Presidio engine pair after ensuring the pool is initialized."""
    if not _presidio_should_initialize_engines():
        return None, None
    pool = _ensure_engine_pool()
    engines = pool.get()
    pool.put(engines)
    return engines


def _register_custom_recognizers(analyzer) -> None:
    """Register small local recognizers not always present in Presidio defaults."""
    registry = getattr(analyzer, "registry", None)
    if registry is None or not hasattr(registry, "add_recognizer"):
        return
    _configure_phone_recognizer(registry)
    try:
        from presidio_analyzer import Pattern, PatternRecognizer

        sin_pattern = Pattern(
            name="canadian_sin",
            regex=r"\b(?:\d{3}[- ]?\d{3}[- ]?\d{3})\b",
            score=0.65,
        )
        for language, context in (
            ("en", ["sin", "social insurance number"]),
            ("fr", ["nas", "numero d assurance sociale"]),
        ):
            registry.add_recognizer(
                PatternRecognizer(
                    supported_entity="CA_SIN",
                    patterns=[sin_pattern],
                    context=context,
                    supported_language=language,
                )
            )
    except Exception:
        logger.debug("Unable to register custom Presidio CA_SIN recognizer", exc_info=True)


def _configure_phone_recognizer(registry) -> None:
    """Use stricter phone matching to avoid IPv4 false positives (e.g. 192.168.1.254)."""
    if not hasattr(registry, "remove_recognizer"):
        return
    try:
        from presidio_analyzer.predefined_recognizers import PhoneRecognizer

        registry.remove_recognizer("PhoneRecognizer")
        for language in ("en", "fr"):
            registry.add_recognizer(
                PhoneRecognizer(
                    supported_language=language,
                    leniency=PRESIDIO_PHONE_LENIENCY,
                )
            )
    except Exception:
        logger.debug("Unable to configure Presidio PhoneRecognizer", exc_info=True)


def _presidio_entities_for_language(analyzer, language: str) -> list[str]:
    registry = getattr(analyzer, "registry", None)
    if registry is None or not hasattr(registry, "get_supported_entities"):
        return PRESIDIO_ENTITIES
    try:
        supported = set(registry.get_supported_entities(languages=[language]))
    except Exception:
        logger.debug("Unable to inspect Presidio supported entities", exc_info=True)
        return PRESIDIO_ENTITIES
    return [entity for entity in PRESIDIO_ENTITIES if entity in supported]


def _anonymize_segment(
    text: str, analyzer, anonymizer, language: str
) -> str:
    if not text:
        return text
    results = analyzer.analyze(
        text=text,
        entities=_presidio_entities_for_language(analyzer, language),
        language=language,
        score_threshold=PRESIDIO_SCORE_THRESHOLD,
    )
    out = anonymizer.anonymize(text=text, analyzer_results=results)
    return out.text


def _anonymize_text_full(text: str, language: Optional[str] = None) -> str:
    """Run Presidio on full text (internal; callers must gate with env flags)."""
    return _anonymize_text_full_with_stats(text, language)[0]


def _anonymize_text_full_with_stats(
    text: str, language: Optional[str] = None
) -> tuple[str, PresidioRedactionStats]:
    """Run Presidio on full text and return bounded redaction metrics."""
    lang = resolve_analyzer_language(language)

    with _borrow_engines() as (analyzer, anonymizer):
        if len(text) <= PRESIDIO_MAX_TEXT_CHARS:
            redacted = _anonymize_segment(text, analyzer, anonymizer, lang)
            return redacted, PresidioRedactionStats(
                input_chars=len(text),
                output_chars=len(redacted),
                segment_count=1 if text else 0,
                redaction_call_count=1 if text else 0,
            )

        parts = []
        step = PRESIDIO_MAX_TEXT_CHARS
        segment_count = 0
        for i in range(0, len(text), step):
            chunk = text[i : i + step]
            if chunk:
                segment_count += 1
            parts.append(_anonymize_segment(chunk, analyzer, anonymizer, lang))
        redacted = "".join(parts)
        return redacted, PresidioRedactionStats(
            input_chars=len(text),
            output_chars=len(redacted),
            segment_count=segment_count,
            redaction_call_count=segment_count,
        )


def anonymize_text_if_enabled(text: str, language: Optional[str] = None) -> str:
    """Return redacted text when Presidio is enabled; original text when disabled.

    ``language`` is optional (e.g. ``\"en\"``, ``\"fr\"``, ``\"eng\"``, ``\"fra\"`` from
    metadata). When omitted, ``PRESIDIO_LANGUAGE`` is used.

    When enabled, raises RuntimeError if Presidio cannot be initialized.
    """
    if not text or not PRESIDIO_ANONYMIZE_ENABLED:
        return text
    return _anonymize_text_full(text, language)


def anonymize_text_if_enabled_with_stats(
    text: str, language: Optional[str] = None
) -> tuple[str, PresidioRedactionStats]:
    """Return redacted text plus metrics for document upload ingestion."""
    if not text or not PRESIDIO_ANONYMIZE_ENABLED:
        return text, PresidioRedactionStats(
            input_chars=len(text) if text else 0,
            output_chars=len(text) if text else 0,
        )
    return _anonymize_text_full_with_stats(text, language)


def anonymize_text_for_agentic_ingest(
    text: str, language: Optional[str] = None
) -> str:
    """Presidio redaction for agentic RAG indexing (``/agentic/rag-loader``).

    Controlled only by ``AGENTIC_PRESIDIO_ANONYMIZE_ENABLED`` (default false).
    Engines still initialize if either document or agentic Presidio flag is on.

    When enabled, raises RuntimeError if Presidio cannot be initialized.
    """
    if not text or not AGENTIC_PRESIDIO_ANONYMIZE_ENABLED:
        return text
    return _anonymize_text_full(text, language)


def warm_presidio() -> bool:
    """Load Presidio engines and run tiny analyzer passes for supported languages."""
    if not _presidio_should_initialize_engines():
        return False
    with _borrow_engines() as (analyzer, anonymizer):
        for language, sample in _WARMUP_SAMPLES.items():
            _anonymize_segment(sample, analyzer, anonymizer, language)
    return True
