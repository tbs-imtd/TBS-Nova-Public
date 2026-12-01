import json

from app.utils.rag_perf import RAG_PERF_LOG_PREFIX
from app.utils.rag_perf_report import (
    extract_rag_perf_payload,
    render_rag_perf_report_html,
    summarize_rag_perf_events,
)


def test_extract_rag_perf_payload_from_plain_and_json_logs():
    payload = {
        "request_id": "req-123",
        "status": "ok",
        "total_duration_ms": 125.0,
        "stages": [],
    }
    payload_json = json.dumps(payload, sort_keys=True)
    plain_line = (
        f"2026-05-22 12:00:00,000 - root - INFO - "
        f"{RAG_PERF_LOG_PREFIX} {payload_json}"
    )
    json_line = json.dumps(
        {
            "timestamp": "2026-05-22T12:00:00+00:00",
            "level": "INFO",
            "message": f"{RAG_PERF_LOG_PREFIX} {payload_json}",
        }
    )

    parsed_plain = extract_rag_perf_payload(plain_line)
    parsed_json = extract_rag_perf_payload(json_line)

    assert parsed_plain == payload
    assert parsed_json is not None
    assert parsed_json["request_id"] == "req-123"
    assert parsed_json["log_timestamp"] == "2026-05-22T12:00:00+00:00"


def test_summarize_and_render_rag_perf_report():
    events = [
        {
            "request_id": "req-a",
            "status": "ok",
            "started_at_utc": "2026-05-22T10:00:00+00:00",
            "operation": "upload_embed",
            "file_extension": "pdf",
            "filename": "contract.pdf",
            "total_duration_ms": 420.0,
            "prepared_chunk_count": 12,
            "result_count": 12,
            "stages": [
                {"name": "request_total", "duration_ms": 420.0, "status": "ok", "metadata": {}},
                {"name": "file_load", "duration_ms": 110.0, "status": "ok", "metadata": {}},
                {"name": "vector_store_add", "duration_ms": 210.0, "status": "ok", "metadata": {}},
            ],
        },
        {
            "request_id": "req-b",
            "status": "ok",
            "started_at_utc": "2026-05-22T10:05:00+00:00",
            "operation": "query_single_file",
            "file_extension": "",
            "question_preview": "What is the overtime rate?",
            "total_duration_ms": 90.0,
            "result_count": 1,
            "stages": [
                {"name": "request_total", "duration_ms": 90.0, "status": "ok", "metadata": {}},
                {"name": "query_embedding", "duration_ms": 15.0, "status": "ok", "metadata": {}},
                {"name": "vector_search", "duration_ms": 50.0, "status": "ok", "metadata": {}},
            ],
        },
    ]

    summary = summarize_rag_perf_events(events, source_files=["sample.log"])
    html = render_rag_perf_report_html(summary)

    assert summary["request_count"] == 2
    assert summary["total_latency"]["p95_ms"] >= summary["total_latency"]["p50_ms"]
    assert any(row["name"] == "vector_store_add" for row in summary["stage_summaries"])
    assert any(row["operation"] == "upload_embed" for row in summary["operation_summaries"])
    assert "RAG Performance Report" in html
    assert "vector_store_add" in html
    assert "sample.log" in html
