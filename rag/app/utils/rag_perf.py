"""Structured performance tracing helpers for the standard RAG pipeline."""

from __future__ import annotations

import json
from collections import defaultdict
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from time import perf_counter
from typing import Any, Iterator
from uuid import uuid4

RAG_PERF_LOG_PREFIX = "RAG_PERF"
REQUEST_TOTAL_STAGE = "request_total"


def utc_now_iso() -> str:
    """Return the current UTC timestamp in ISO-8601 format."""
    return datetime.now(timezone.utc).isoformat()


def compact_text(value: str | None, *, limit: int = 120) -> str:
    """Collapse whitespace and truncate long text for logs and reports."""
    if not value:
        return ""
    collapsed = " ".join(str(value).split())
    if len(collapsed) <= limit:
        return collapsed
    return collapsed[: limit - 3] + "..."


def _json_safe(value: Any) -> Any:
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, Path):
        return str(value)
    if isinstance(value, dict):
        return {str(key): _json_safe(item) for key, item in value.items()}
    if isinstance(value, (list, tuple, set)):
        return [_json_safe(item) for item in value]
    return str(value)


@dataclass
class _StageMeasurement:
    name: str
    metadata: dict[str, Any] = field(default_factory=dict)

    def set(self, **kwargs: Any) -> None:
        """Add JSON-safe metadata to a stage."""
        for key, value in kwargs.items():
            self.metadata[key] = _json_safe(value)


@dataclass
class RAGPerformanceTrace:
    """Collect timing stages and metadata for a single standard RAG request."""

    request_id: str = field(default_factory=lambda: uuid4().hex[:12])
    attributes: dict[str, Any] = field(default_factory=dict)
    stages: list[dict[str, Any]] = field(default_factory=list)
    errors: list[dict[str, str]] = field(default_factory=list)
    status: str = "in_progress"
    started_at_utc: str = field(default_factory=utc_now_iso)
    completed_at_utc: str | None = None
    total_duration_ms: float | None = None
    _started_at_perf: float = field(default_factory=perf_counter, repr=False)

    def set_attributes(self, **kwargs: Any) -> None:
        """Merge request-level metadata into the trace."""
        for key, value in kwargs.items():
            self.attributes[key] = _json_safe(value)

    def record_error(self, exc: Exception) -> None:
        """Capture a compact error summary for the request."""
        self.errors.append(
            {
                "type": type(exc).__name__,
                "message": compact_text(str(exc), limit=300),
            }
        )

    @contextmanager
    def stage(self, name: str, **metadata: Any) -> Iterator[_StageMeasurement]:
        """Measure a single pipeline stage."""
        measurement = _StageMeasurement(name=name)
        measurement.set(**metadata)
        started = perf_counter()
        status = "ok"
        try:
            yield measurement
        except Exception as exc:
            status = "error"
            measurement.set(
                error_type=type(exc).__name__,
                error_message=compact_text(str(exc), limit=240),
            )
            raise
        finally:
            duration_ms = round((perf_counter() - started) * 1000, 3)
            self.stages.append(
                {
                    "name": name,
                    "status": status,
                    "duration_ms": duration_ms,
                    "metadata": measurement.metadata,
                }
            )

    def finish(self, *, status: str = "ok") -> None:
        """Finalize total request timing."""
        self.status = status
        self.completed_at_utc = utc_now_iso()
        self.total_duration_ms = round(
            (perf_counter() - self._started_at_perf) * 1000,
            3,
        )

    def to_payload(self) -> dict[str, Any]:
        """Return the structured payload suitable for logs and responses."""
        stage_durations: dict[str, float] = defaultdict(float)
        for stage in self.stages:
            stage_durations[stage["name"]] += float(stage["duration_ms"])

        payload = {
            "request_id": self.request_id,
            "status": self.status,
            "started_at_utc": self.started_at_utc,
            "completed_at_utc": self.completed_at_utc,
            "total_duration_ms": self.total_duration_ms,
            "stage_durations_ms": {
                name: round(duration, 3)
                for name, duration in stage_durations.items()
            },
            "stages": self.stages,
            "errors": self.errors,
        }
        payload.update(self.attributes)
        return payload


def emit_rag_perf_log(logger: Any, trace: RAGPerformanceTrace) -> None:
    """Write a single structured performance event to the application logger."""
    payload = json.dumps(trace.to_payload(), ensure_ascii=True, sort_keys=True)
    logger.info("%s %s", RAG_PERF_LOG_PREFIX, payload)
