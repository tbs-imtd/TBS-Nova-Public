"""Privacy-safe service metering contract for Nova callers."""

from __future__ import annotations

import json
import re
from typing import Any

from fastapi import Request, Response

from app.utils.rag_perf import RAGPerformanceTrace

METERING_SCHEMA_VERSION = 1
METERING_SCHEMA_HEADER = "x-nova-metering-schema"
METERING_EVENT_ID_HEADER = "x-nova-metering-event-id"
METERING_REQUEST_ID_HEADER = "x-nova-request-id"
SERVICE_USAGE_HEADER = "x-nova-service-usage"

_SAFE_IDENTIFIER_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$")
_UPLOAD_OPERATIONS = {
    "upload_embed",
    "upload_embed_local",
    "upload_embed_upload",
}
_AGENTIC_RAG_OPERATION = "agentic_rag_query"
_MAX_AGENTIC_MODEL_CALLS = 16


def _safe_identifier(value: str | None) -> str | None:
    if not value or not _SAFE_IDENTIFIER_PATTERN.fullmatch(value):
        return None
    return value


def _nonnegative_int(value: Any) -> int | None:
    if isinstance(value, bool):
        return None
    try:
        parsed = int(value)
    except (TypeError, ValueError, OverflowError):
        return None
    return parsed if parsed >= 0 else None


def _build_usage(trace: RAGPerformanceTrace) -> dict[str, int]:
    attributes = trace.attributes
    operation = str(attributes.get("operation", ""))
    usage = {"requests": 1}

    candidates = {
        "preparedChunks": attributes.get("prepared_chunk_count"),
        "embeddingBatches": attributes.get("batch_count"),
        "results": attributes.get("result_count"),
    }
    if operation in _UPLOAD_OPERATIONS:
        candidates["uploadBytes"] = attributes.get("file_size_bytes")
    if operation == "query_single_file":
        candidates["vectorSearches"] = 1
    elif operation == "query_multiple_files":
        candidates["vectorSearches"] = attributes.get("unique_file_count")

    for key, value in candidates.items():
        parsed = _nonnegative_int(value)
        if parsed is not None:
            usage[key] = parsed

    return usage


def _value(container: Any, key: str) -> Any:
    if isinstance(container, dict):
        return container.get(key)
    return getattr(container, key, None)


def _usage_value(usage: Any, *keys: str) -> int | None:
    for key in keys:
        value = _value(usage, key)
        if isinstance(value, int) and not isinstance(value, bool) and value >= 0:
            return value
    return None


def collect_agentic_model_calls(lms: list[Any]) -> list[dict[str, Any]]:
    """Return privacy-safe usage for completed, non-cached DSPy model calls."""
    completed: list[dict[str, Any]] = []
    for lm in lms:
        for entry in getattr(lm, "history", None) or []:
            response = _value(entry, "response")
            if bool(_value(response, "cache_hit")):
                continue

            usage = _value(entry, "usage")
            input_tokens = _usage_value(usage, "prompt_tokens", "input_tokens")
            output_tokens = _usage_value(usage, "completion_tokens", "output_tokens")
            if input_tokens is None or output_tokens is None:
                continue

            model = _value(entry, "response_model") or _value(entry, "model")
            if not isinstance(model, str) or not model.strip() or len(model.strip()) > 128:
                continue

            prompt_details = _value(usage, "prompt_tokens_details") or _value(
                usage, "input_tokens_details"
            )
            output_details = _value(usage, "completion_tokens_details") or _value(
                usage, "output_tokens_details"
            )
            cache_read = _usage_value(
                prompt_details, "cached_tokens", "cache_read", "cache_read_tokens"
            )
            cache_write = _usage_value(
                prompt_details,
                "cache_creation",
                "cache_creation_tokens",
                "cache_write_tokens",
            )
            reasoning = _usage_value(
                output_details, "reasoning_tokens", "reasoning"
            )
            total_tokens = _usage_value(usage, "total_tokens")

            completed.append(
                {
                    "seq": len(completed),
                    "model": model.strip(),
                    "provider": "azureOpenAI",
                    "inputTokens": input_tokens,
                    "outputTokens": output_tokens,
                    "totalTokens": total_tokens
                    if total_tokens is not None
                    else input_tokens + output_tokens,
                    "cacheReadTokens": cache_read or 0,
                    "cacheWriteTokens": cache_write or 0,
                    "reasoningTokens": reasoning or 0,
                }
            )
            if len(completed) >= _MAX_AGENTIC_MODEL_CALLS:
                return completed
    return completed


def build_service_usage_event(
    request: Request,
    trace: RAGPerformanceTrace,
    *,
    model_calls: list[dict[str, Any]] | None = None,
) -> dict[str, Any] | None:
    """Build the versioned, sanitized event requested by a Nova caller."""
    if request.headers.get(METERING_SCHEMA_HEADER) != str(METERING_SCHEMA_VERSION):
        return None

    event_id = _safe_identifier(request.headers.get(METERING_EVENT_ID_HEADER))
    if event_id is None:
        return None

    request_id = _safe_identifier(request.headers.get(METERING_REQUEST_ID_HEADER))
    operation = _safe_identifier(str(trace.attributes.get("operation", "")))
    if operation is None:
        return None

    usage = _build_usage(trace)
    if operation == _AGENTIC_RAG_OPERATION:
        usage["modelCallsCompleted"] = len(model_calls or [])

    event = {
        "schemaVersion": METERING_SCHEMA_VERSION,
        "eventId": event_id,
        "requestId": request_id,
        "serviceRequestId": trace.request_id,
        "service": "rag",
        "operation": operation,
        "occurredAt": trace.started_at_utc,
        "durationMs": trace.total_duration_ms,
        "outcome": "success" if trace.status == "ok" else "error",
        "coverage": "measured",
        "usage": usage,
        "source": {
            "component": (
                "agentic_rag"
                if operation == _AGENTIC_RAG_OPERATION
                else "standard_upload_rag"
            ),
            "adapterVersion": METERING_SCHEMA_VERSION,
        },
    }
    if operation == _AGENTIC_RAG_OPERATION and model_calls:
        event["modelCalls"] = [
            {**model_call, "callId": f"{event_id}:{model_call['seq']}"}
            for model_call in model_calls
        ]
    return event


def attach_service_usage_header(
    request: Request,
    response: Response,
    trace: RAGPerformanceTrace,
    *,
    model_calls: list[dict[str, Any]] | None = None,
) -> None:
    """Attach a compact metering event without changing the route response body."""
    event = build_service_usage_event(request, trace, model_calls=model_calls)
    if event is None:
        return
    response.headers[SERVICE_USAGE_HEADER] = json.dumps(
        event,
        ensure_ascii=True,
        separators=(",", ":"),
        sort_keys=True,
    )
