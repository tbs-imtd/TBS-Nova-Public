import os
import json
import jwt
import datetime
import pytest
from fastapi.testclient import TestClient
from langchain_core.documents import Document
from concurrent.futures import ThreadPoolExecutor

from main import app
from app.utils.content_safety import ContentSafetyError, ContentSafetyViolation

client = TestClient(app)


@pytest.fixture
def auth_headers():
    jwt_secret = "testsecret"
    os.environ["JWT_SECRET"] = jwt_secret
    payload = {
        "id": "testuser",
        "exp": datetime.datetime.now(datetime.timezone.utc)
        + datetime.timedelta(hours=1),
    }
    token = jwt.encode(payload, jwt_secret, algorithm="HS256")
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture(autouse=True)
def stub_content_safety(monkeypatch):
    from app.routes import document_routes

    async def noop_content_safety(*args, **kwargs):
        return None

    monkeypatch.setattr(document_routes, "content_safety_detection", noop_content_safety)


@pytest.fixture(autouse=True)
def override_vector_store(monkeypatch):
    from app.config import vector_store
    from app.services.vector_store.async_pg_vector import AsyncPgVector
    from app.routes import document_routes

    # Clear the LRU cache and patch the cached function to return dummy embeddings
    document_routes.get_cached_query_embedding.cache_clear()

    def dummy_get_cached_query_embedding(query):
        return [0.1, 0.2, 0.3]

    monkeypatch.setattr(
        document_routes, "get_cached_query_embedding", dummy_get_cached_query_embedding
    )

    # Initialize thread pool for tests since TestClient doesn't run lifespan
    if not hasattr(app.state, "thread_pool") or app.state.thread_pool is None:
        app.state.thread_pool = ThreadPoolExecutor(
            max_workers=2, thread_name_prefix="test-worker"
        )
    if not hasattr(app.state, "ocr_thread_pool") or app.state.ocr_thread_pool is None:
        app.state.ocr_thread_pool = ThreadPoolExecutor(
            max_workers=1, thread_name_prefix="test-ocr-worker"
        )

    # Override get_all_ids as an async function - patch at CLASS level to bypass run_in_executor
    async def dummy_get_all_ids(self, executor=None):
        return ["testid1", "testid2"]

    monkeypatch.setattr(AsyncPgVector, "get_all_ids", dummy_get_all_ids)

    # Override get_filtered_ids as an async function.
    async def dummy_get_filtered_ids(self, ids, executor=None):
        dummy_ids = ["testid1", "testid2"]
        return [id for id in dummy_ids if id in ids]

    monkeypatch.setattr(AsyncPgVector, "get_filtered_ids", dummy_get_filtered_ids)

    # Override get_documents_by_ids as an async function.
    async def dummy_get_documents_by_ids(self, ids, executor=None):
        return [
            Document(page_content="Test content", metadata={"file_id": id})
            for id in ids
        ]

    monkeypatch.setattr(
        AsyncPgVector, "get_documents_by_ids", dummy_get_documents_by_ids
    )

    # Override embedding_function with a dummy that doesn't call OpenAI
    class DummyEmbedding:
        def embed_query(self, query):
            return [0.1, 0.2, 0.3]

    vector_store.embedding_function = DummyEmbedding()

    # Override similarity search to return a tuple (Document, score).
    def dummy_similarity_search_with_score_by_vector(self, embedding, k, filter):
        doc = Document(
            page_content="Queried content",
            metadata={
                "file_id": filter.get("file_id", "testid1"),
                "user_id": "testuser",
            },
        )
        return [(doc, 0.9)]

    async def dummy_asimilarity_search_with_score_by_vector(
        self, embedding, k, filter=None, executor=None
    ):
        doc = Document(
            page_content="Queried content",
            metadata={
                "file_id": filter.get("file_id", "testid1") if filter else "testid1",
                "user_id": "testuser",
            },
        )
        return [(doc, 0.9)]

    monkeypatch.setattr(
        AsyncPgVector,
        "similarity_search_with_score_by_vector",
        dummy_similarity_search_with_score_by_vector,
    )
    monkeypatch.setattr(
        AsyncPgVector,
        "asimilarity_search_with_score_by_vector",
        dummy_asimilarity_search_with_score_by_vector,
    )

    # Override document addition functions.
    def dummy_add_documents(self, docs, ids):
        return ids

    async def dummy_aadd_documents(self, docs, ids=None, executor=None):
        return ids

    monkeypatch.setattr(AsyncPgVector, "add_documents", dummy_add_documents)
    monkeypatch.setattr(AsyncPgVector, "aadd_documents", dummy_aadd_documents)

    # Override delete function.
    async def dummy_delete(self, ids=None, collection_only=False, executor=None):
        return None

    monkeypatch.setattr(AsyncPgVector, "delete", dummy_delete)


def test_get_all_ids(auth_headers):
    response = client.get("/ids", headers=auth_headers)
    assert response.status_code == 200
    json_data = response.json()
    assert isinstance(json_data, list)
    assert "testid1" in json_data


def test_get_documents_by_ids(auth_headers):
    response = client.get(
        "/documents", params={"ids": ["testid1"]}, headers=auth_headers
    )
    assert response.status_code == 200
    json_data = response.json()
    assert isinstance(json_data, list)
    assert json_data[0]["page_content"] == "Test content"
    assert json_data[0]["metadata"]["file_id"] == "testid1"


def test_delete_documents(auth_headers):
    response = client.request(
        "DELETE", "/documents", json=["testid1"], headers=auth_headers
    )
    assert response.status_code == 200
    json_data = response.json()
    assert "Documents for" in json_data["message"]


def test_query_embeddings_by_file_id(auth_headers):
    data = {
        "query": "Test query",
        "file_id": "testid1",
        "k": 4,
        "entity_id": "testuser",
    }
    response = client.post("/query", json=data, headers=auth_headers)
    assert response.status_code == 200
    json_data = response.json()
    assert isinstance(json_data, list)
    if json_data:
        doc = json_data[0][0]
        assert doc["page_content"] == "Queried content"


def test_embed_local_file(tmp_path, auth_headers, monkeypatch):
    # Create a temporary file.
    test_file = tmp_path / "test.txt"
    test_file.write_text("This is a test document.")

    data = {
        "filepath": str(test_file),
        "filename": "test.txt",
        "file_content_type": "text/plain",
        "file_id": "testid1",
    }
    response = client.post("/local/embed", json=data, headers=auth_headers)
    assert response.status_code == 200, f"Response: {response.text}"
    json_data = response.json()
    assert json_data["status"] is True
    assert json_data["file_id"] == "testid1"
    assert json_data["performance"]["operation"] == "upload_embed_local"
    assert "document_preparation" in json_data["performance"]["stage_durations_ms"]
    assert "document_process_total" in json_data["performance"]["stage_durations_ms"]


def test_embed_file(tmp_path, auth_headers):
    file_content = "This is a test file for the embed endpoint."
    test_file = tmp_path / "test_embed.txt"
    test_file.write_text(file_content)
    with test_file.open("rb") as f:
        response = client.post(
            "/embed",
            data={"file_id": "testid1", "entity_id": "testuser"},
            files={"file": ("test_embed.txt", f, "text/plain")},
            headers=auth_headers,
        )
    assert response.status_code == 200, f"Response: {response.text}"
    json_data = response.json()
    assert json_data["status"] is True
    assert json_data["file_id"] == "testid1"
    assert json_data["performance"]["operation"] == "upload_embed"
    assert "upload_save" in json_data["performance"]["stage_durations_ms"]
    assert "document_process_total" in json_data["performance"]["stage_durations_ms"]
    assert "vector_store_add" in json_data["performance"]["stage_durations_ms"] or "vector_store_add_batched" in json_data["performance"]["stage_durations_ms"]


def test_collect_content_safety_text_counts_newline_separators():
    from app.routes.document_routes import _collect_content_safety_text

    docs = [
        Document(page_content="abc", metadata={}),
        Document(page_content="def", metadata={}),
    ]

    result = _collect_content_safety_text(docs, max_chars=6)

    assert result == "abc\nde"
    assert len(result) == 6


def test_embed_file_returns_422_for_content_safety_violation(
    tmp_path, auth_headers, monkeypatch
):
    from app.routes import document_routes

    async def fail_content_safety(*args, **kwargs):
        raise ContentSafetyViolation(
            kind="protected_material",
            detail="Protected material detected by Content Safety",
        )

    monkeypatch.setattr(
        document_routes, "content_safety_detection", fail_content_safety
    )

    test_file = tmp_path / "test_embed_blocked.txt"
    test_file.write_text("blocked content")

    with test_file.open("rb") as f:
        response = client.post(
            "/embed",
            data={"file_id": "testid1", "entity_id": "testuser"},
            files={"file": ("test_embed_blocked.txt", f, "text/plain")},
            headers=auth_headers,
        )

    assert response.status_code == 422, f"Response: {response.text}"
    assert response.json()["detail"] == "Upload blocked by Content Safety (protected_material)."


def test_embed_file_returns_502_for_content_safety_error(
    tmp_path, auth_headers, monkeypatch
):
    from app.routes import document_routes

    async def fail_content_safety(*args, **kwargs):
        raise ContentSafetyError("Content Safety request failed: timed out")

    monkeypatch.setattr(
        document_routes, "content_safety_detection", fail_content_safety
    )

    test_file = tmp_path / "test_embed_content_safety_timeout.txt"
    test_file.write_text("content safety timeout")

    with test_file.open("rb") as f:
        response = client.post(
            "/embed",
            data={"file_id": "testid1", "entity_id": "testuser"},
            files={"file": ("test_embed_content_safety_timeout.txt", f, "text/plain")},
            headers=auth_headers,
        )

    assert response.status_code == 502, f"Response: {response.text}"
    assert response.json()["detail"] == (
        "Content Safety check failed: Content Safety request failed: timed out"
    )


def test_embed_file_returns_500_for_store_error_payload(
    tmp_path, auth_headers, monkeypatch
):
    from app.routes import document_routes

    async def fake_store_data_in_vector_db(*args, **kwargs):
        return {"message": "An error occurred while adding documents.", "error": "DB failed"}

    monkeypatch.setattr(
        document_routes, "store_data_in_vector_db", fake_store_data_in_vector_db
    )

    test_file = tmp_path / "test_embed_store_error.txt"
    test_file.write_text("store error")

    with test_file.open("rb") as f:
        response = client.post(
            "/embed",
            data={"file_id": "testid1", "entity_id": "testuser"},
            files={"file": ("test_embed_store_error.txt", f, "text/plain")},
            headers=auth_headers,
        )

    assert response.status_code == 500, f"Response: {response.text}"
    assert response.json()["detail"] == "DB failed"


def test_embed_file_returns_422_when_no_text_can_be_extracted(
    tmp_path, auth_headers, monkeypatch
):
    from app.routes import document_routes

    async def fake_load_file_content(*args, **kwargs):
        return [Document(page_content="", metadata={})], True, "txt"

    calls = {"n": 0}

    async def fail_if_called(*args, **kwargs):
        calls["n"] += 1
        raise AssertionError("Content Safety should not be called for empty text")

    monkeypatch.setattr(document_routes, "load_file_content", fake_load_file_content)
    monkeypatch.setattr(document_routes, "content_safety_detection", fail_if_called)

    test_file = tmp_path / "test_embed_empty.txt"
    test_file.write_text("placeholder")

    with test_file.open("rb") as f:
        response = client.post(
            "/embed",
            data={"file_id": "testid1", "entity_id": "testuser"},
            files={"file": ("test_embed_empty.txt", f, "text/plain")},
            headers=auth_headers,
        )

    assert response.status_code == 422, f"Response: {response.text}"
    assert (
        response.json()["detail"]
        == "The uploaded file did not contain any extractable text."
    )
    assert calls["n"] == 0


def test_load_document_context(auth_headers):
    response = client.get("/documents/testid1/context", headers=auth_headers)
    assert response.status_code == 200, f"Response: {response.text}"
    content = response.text
    assert "testid1" in content or "Test content" in content


def test_embed_file_upload(tmp_path, auth_headers, monkeypatch):
    file_content = "Test content for embed upload."
    test_file = tmp_path / "upload_test.txt"
    test_file.write_text(file_content)

    with test_file.open("rb") as f:
        response = client.post(
            "/embed-upload",
            data={"file_id": "testid1", "entity_id": "testuser"},
            files={"uploaded_file": ("upload_test.txt", f, "text/plain")},
            headers={
                **auth_headers,
                "x-nova-metering-schema": "1",
                "x-nova-metering-event-id": "embed-event-123",
                "x-nova-request-id": "request-123",
            },
        )
    assert response.status_code == 200, f"Response: {response.text}"
    json_data = response.json()
    assert json_data["status"] is True
    assert json_data["file_id"] == "testid1"
    assert json_data["performance"]["operation"] == "upload_embed_upload"
    assert "document_process_total" in json_data["performance"]["stage_durations_ms"]
    assert "temp_file_cleanup" in json_data["performance"]["stage_durations_ms"]
    usage_event = json.loads(response.headers["x-nova-service-usage"])
    assert usage_event["eventId"] == "embed-event-123"
    assert usage_event["operation"] == "upload_embed_upload"
    assert usage_event["usage"]["requests"] == 1
    assert "filename" not in usage_event
    assert "file_id" not in usage_event


def test_query_multiple(auth_headers, monkeypatch):
    from app.services.vector_store.async_pg_vector import AsyncPgVector
    from langchain_core.documents import Document

    seen_filters = []

    async def per_file_similarity_search(self, embedding, k, filter=None, executor=None):
        seen_filters.append(filter)
        file_id = filter.get("file_id") if filter else "unknown"
        score_map = {"testid1": 0.4, "testid2": 0.2}
        doc = Document(
            page_content=f"Queried content for {file_id}",
            metadata={"file_id": file_id, "user_id": "testuser"},
        )
        return [(doc, score_map[file_id])]

    monkeypatch.setattr(
        AsyncPgVector,
        "asimilarity_search_with_score_by_vector",
        per_file_similarity_search,
    )

    data = {
        "query": "Test query multiple",
        "file_ids": ["testid1", "testid2"],
        "k": 4,
    }
    response = client.post(
        "/query_multiple",
        json=data,
        headers={
            **auth_headers,
            "x-nova-metering-schema": "1",
            "x-nova-metering-event-id": "query-event-123",
            "x-nova-request-id": "request-456",
        },
    )
    assert response.status_code == 200, f"Response: {response.text}"
    json_data = response.json()
    assert isinstance(json_data, list)
    if json_data:
        doc = json_data[0][0]
        assert doc["page_content"] == "Queried content for testid2"
    assert seen_filters == [{"file_id": "testid1"}, {"file_id": "testid2"}]
    usage_event = json.loads(response.headers["x-nova-service-usage"])
    assert usage_event["eventId"] == "query-event-123"
    assert usage_event["operation"] == "query_multiple_files"
    assert usage_event["usage"]["vectorSearches"] == 2
    assert usage_event["usage"]["results"] == 2
    assert "question_preview" not in usage_event
    assert "file_id_count" not in usage_event


def test_extract_text_from_file(tmp_path, auth_headers):
    """Test the /text endpoint for text extraction without embeddings."""
    file_content = "This is a test file for text extraction.\nIt has multiple lines.\nAnd should be extracted properly."
    test_file = tmp_path / "test_text_extraction.txt"
    test_file.write_text(file_content)

    with test_file.open("rb") as f:
        response = client.post(
            "/text",
            data={"file_id": "test_text_123", "entity_id": "testuser"},
            files={"file": ("test_text_extraction.txt", f, "text/plain")},
            headers=auth_headers,
        )

    assert response.status_code == 200, f"Response: {response.text}"
    json_data = response.json()

    # Check response structure
    assert "text" in json_data
    assert "file_id" in json_data
    assert "filename" in json_data
    assert "known_type" in json_data

    # Check response content
    assert json_data["text"] == file_content
    assert json_data["file_id"] == "test_text_123"
    assert json_data["filename"] == "test_text_extraction.txt"
    assert json_data["known_type"] is True  # text files are known types


def test_extract_text_from_file_redacts_loaded_docs_without_joining_first(
    tmp_path, auth_headers, monkeypatch
):
    """The /text path should preserve output while redacting per loaded document."""
    from app.routes import document_routes

    loaded_docs = [
        Document(page_content="First document text", metadata={"language": "en"}),
        Document(page_content="Second document text", metadata={"language": "en"}),
    ]
    redaction_calls = []

    async def fake_load_file_content(*args, **kwargs):
        return loaded_docs, True, "txt"

    class FakeStats:
        def __init__(self, text):
            self.text = text

        def as_dict(self, prefix="pii"):
            return {
                f"{prefix}_input_chars": len(self.text),
                f"{prefix}_output_chars": len(self.text),
                f"{prefix}_segment_count": 1,
                f"{prefix}_redaction_call_count": 1,
            }

    def fake_redact(text, language=None):
        redaction_calls.append(text)
        return text, FakeStats(text)

    monkeypatch.setattr(document_routes, "load_file_content", fake_load_file_content)
    monkeypatch.setattr(
        document_routes, "anonymize_text_if_enabled_with_stats", fake_redact
    )

    test_file = tmp_path / "test_text_bounded.txt"
    test_file.write_text("placeholder")

    with test_file.open("rb") as f:
        response = client.post(
            "/text",
            data={"file_id": "test_text_bounded", "entity_id": "testuser"},
            files={"file": ("test_text_bounded.txt", f, "text/plain")},
            headers=auth_headers,
        )

    assert response.status_code == 200, f"Response: {response.text}"
    assert response.json()["text"] == "First document text\nSecond document text"
    assert redaction_calls == ["First document text", "Second document text"]
    assert "First document text\nSecond document text" not in redaction_calls


def test_extract_text_from_file_returns_422_when_no_text_can_be_extracted(
    tmp_path, auth_headers, monkeypatch
):
    from app.routes import document_routes

    async def fake_load_file_content(*args, **kwargs):
        return [Document(page_content="", metadata={})], True, "txt"

    calls = {"n": 0}

    async def fail_if_called(*args, **kwargs):
        calls["n"] += 1
        raise AssertionError("Content Safety should not be called for empty text")

    monkeypatch.setattr(document_routes, "load_file_content", fake_load_file_content)
    monkeypatch.setattr(document_routes, "content_safety_detection", fail_if_called)

    test_file = tmp_path / "test_text_empty.txt"
    test_file.write_text("placeholder")

    with test_file.open("rb") as f:
        response = client.post(
            "/text",
            data={"file_id": "test_text_123", "entity_id": "testuser"},
            files={"file": ("test_text_empty.txt", f, "text/plain")},
            headers=auth_headers,
        )

    assert response.status_code == 422, f"Response: {response.text}"
    assert (
        response.json()["detail"]
        == "The uploaded file did not contain any extractable text."
    )
    assert calls["n"] == 0
