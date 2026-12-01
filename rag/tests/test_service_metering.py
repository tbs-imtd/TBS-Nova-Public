import json
from types import SimpleNamespace

from fastapi import Request, Response

from app.utils.rag_perf import RAGPerformanceTrace
from app.utils.service_metering import (
    SERVICE_USAGE_HEADER,
    attach_service_usage_header,
    build_service_usage_event,
    collect_agentic_model_calls,
)


def _request(headers: dict[str, str]) -> Request:
    return Request(
        {
            "type": "http",
            "method": "POST",
            "path": "/embed",
            "headers": [
                (key.lower().encode("ascii"), value.encode("ascii"))
                for key, value in headers.items()
            ],
        }
    )


def _finished_trace() -> RAGPerformanceTrace:
    trace = RAGPerformanceTrace()
    trace.set_attributes(
        operation="upload_embed",
        filename="sensitive-name.docx",
        file_id="file-sensitive",
        question_preview="sensitive prompt",
        source_path="/private/sensitive-name.docx",
        user_id="private-user",
        file_size_bytes=4096,
        prepared_chunk_count=8,
        batch_count=2,
        result_count=4,
    )
    trace.finish(status="ok")
    return trace


def test_build_service_usage_event_is_opt_in_and_sanitized():
    request = _request(
        {
            "x-nova-metering-schema": "1",
            "x-nova-metering-event-id": "rag-event-123",
            "x-nova-request-id": "request-456",
        }
    )

    event = build_service_usage_event(request, _finished_trace())

    assert event is not None
    assert event["eventId"] == "rag-event-123"
    assert event["requestId"] == "request-456"
    assert event["service"] == "rag"
    assert event["usage"] == {
        "requests": 1,
        "preparedChunks": 8,
        "embeddingBatches": 2,
        "results": 4,
        "uploadBytes": 4096,
    }
    serialized = json.dumps(event)
    for sensitive_value in (
        "sensitive-name.docx",
        "file-sensitive",
        "sensitive prompt",
        "/private/sensitive-name.docx",
        "private-user",
    ):
        assert sensitive_value not in serialized


def test_build_service_usage_event_rejects_missing_or_invalid_contract_headers():
    trace = _finished_trace()

    assert build_service_usage_event(_request({}), trace) is None
    assert (
        build_service_usage_event(
            _request(
                {
                    "x-nova-metering-schema": "1",
                    "x-nova-metering-event-id": "contains spaces",
                }
            ),
            trace,
        )
        is None
    )


def test_attach_service_usage_header_preserves_compact_json_contract():
    request = _request(
        {
            "x-nova-metering-schema": "1",
            "x-nova-metering-event-id": "rag-event-123",
        }
    )
    response = Response()

    attach_service_usage_header(request, response, _finished_trace())

    payload = json.loads(response.headers[SERVICE_USAGE_HEADER])
    assert payload["schemaVersion"] == 1
    assert payload["coverage"] == "measured"


def test_collect_agentic_model_calls_keeps_only_completed_provider_calls():
    lm = SimpleNamespace(
        history=[
            {
                "response": SimpleNamespace(cache_hit=False),
                "response_model": "gpt-5.4",
                "usage": {
                    "prompt_tokens": 120,
                    "completion_tokens": 30,
                    "total_tokens": 150,
                    "prompt_tokens_details": {"cached_tokens": 20},
                    "completion_tokens_details": {"reasoning_tokens": 10},
                },
            },
            {
                "response": SimpleNamespace(cache_hit=True),
                "response_model": "gpt-5.4",
                "usage": {
                    "prompt_tokens": 999,
                    "completion_tokens": 999,
                    "total_tokens": 1998,
                },
            },
            {
                "response": SimpleNamespace(cache_hit=False),
                "response_model": "gpt-5.4",
                "usage": {},
            },
        ]
    )

    assert collect_agentic_model_calls([lm]) == [
        {
            "seq": 0,
            "model": "gpt-5.4",
            "provider": "azureOpenAI",
            "inputTokens": 120,
            "outputTokens": 30,
            "totalTokens": 150,
            "cacheReadTokens": 20,
            "cacheWriteTokens": 0,
            "reasoningTokens": 10,
        }
    ]


def test_agentic_error_event_reports_only_calls_completed_before_failure():
    request = _request(
        {
            "x-nova-metering-schema": "1",
            "x-nova-metering-event-id": "agentic-event-123",
        }
    )
    trace = RAGPerformanceTrace()
    trace.set_attributes(operation="agentic_rag_query")
    trace.finish(status="error")
    model_calls = [
        {
            "seq": 0,
            "model": "gpt-5.4",
            "provider": "azureOpenAI",
            "inputTokens": 80,
            "outputTokens": 20,
            "totalTokens": 100,
            "cacheReadTokens": 0,
            "cacheWriteTokens": 0,
            "reasoningTokens": 0,
        }
    ]

    event = build_service_usage_event(request, trace, model_calls=model_calls)

    assert event is not None
    assert event["outcome"] == "error"
    assert event["source"]["component"] == "agentic_rag"
    assert event["usage"]["modelCallsCompleted"] == 1
    assert event["modelCalls"] == [
        {
            **model_calls[0],
            "callId": "agentic-event-123:0",
        }
    ]
