# API Reference

Interactive API documentation is available at `http://localhost:8000/docs` (Swagger UI) and `http://localhost:8000/openapi.json` when the server is running.

All endpoints except `/health`, `/docs`, and `/openapi.json` require a valid JWT Bearer token when `JWT_SECRET` is configured. See [Authentication](authentication.md).

## Standard RAG endpoints

### Health

#### `GET /health`

Health check with database connectivity verification.

**Auth**: None required

**Response**: `200 OK` with health status

---

### Document management

#### `GET /ids`

List all embedded `file_id` values in the vector store.

**Response**: Array of file ID strings

#### `GET /documents?ids=id1,id2`

Retrieve document chunks by `file_id` list.

**Query parameters**:
- `ids` — comma-separated file IDs

**Response**: `DocumentResponse[]` with `page_content` and `metadata`

#### `DELETE /documents`

Delete all vectors for the given `file_id` values.

**Request body**: Array of file ID strings

#### `GET /documents/{id}/context`

Return the full concatenated context for a single file.

---

### Embedding

#### `POST /embed`

Upload a file and create embeddings.

**Content-Type**: `multipart/form-data`

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `file_id` | string | Yes | Unique identifier for the document |
| `file` | file | Yes | Document file to embed |
| `entity_id` | string | No | Optional entity association |

**Response**: Includes `performance` timing data when RAG_PERF tracing is active.

#### `POST /embed-upload`

Alternative upload endpoint with the same semantics as `/embed`.

#### `POST /local/embed`

Embed a file already present on the server filesystem.

**Content-Type**: `application/json`

```json
{
  "filepath": "/path/to/file.pdf",
  "filename": "file.pdf",
  "file_content_type": "application/pdf",
  "file_id": "unique-file-id"
}
```

---

### Querying

#### `POST /query`

Query a single embedded document.

**Content-Type**: `application/json`

```json
{
  "query": "What is the vacation policy?",
  "file_id": "doc-123",
  "k": 4,
  "entity_id": null
}
```

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `query` | string | required | Search query text |
| `file_id` | string | required | Target document ID |
| `k` | int | 4 | Number of chunks to return |
| `entity_id` | string | null | Optional entity filter |

**Response**: Array of `DocumentResponse` with matching chunks.

#### `POST /query_multiple`

Query across multiple files.

```json
{
  "query": "What are the key terms?",
  "file_ids": ["doc-1", "doc-2"],
  "k": 4
}
```

---

### Text extraction

#### `POST /text`

Extract text from a file without creating embeddings.

**Content-Type**: `multipart/form-data` (same fields as `/embed`)

---

### Knowledge base import

#### `POST /kb-import`

Crawl and import knowledge base content from URLs (legacy path). Supports TBS policies, custom crawlers, and Azure Blob sources.

---

## Agentic RAG endpoints

All agentic endpoints are prefixed with `/agentic`.

### `POST /agentic/crawl-export`

Crawl a knowledge base index page and save markdown files.

```json
{
  "knowledge_base_name": "collective-agreements",
  "crawler_definition": {
    "description": "Federal collective agreements",
    "index_url": "https://www.canada.ca/..."
  },
  "output": {
    "overwrite": true,
    "storage": {
      "enabled": true,
      "container_name": "kb-data",
      "container_path": "collective-agreements"
    },
    "files": {
      "enabled": true,
      "local_path": "data-kb/collective_agreements/en"
    }
  }
}
```

**Knowledge base names**: `collective-agreements`, `tbs-policies`

### `POST /agentic/rag-loader`

Build a ChromaDB index from crawled markdown.

```json
{
  "knowledge_base_name": "collective-agreements",
  "docs_dir": "data-kb/collective_agreements/en",
  "chunk_size": 1000,
  "overlap": 100,
  "batch_size": 50,
  "lm_model": "azure/gpt-5.1"
}
```

### `POST /agentic/rag-query`

Query the agentic RAG pipeline.

```json
{
  "question": "What is the parental leave provision?",
  "knowledge_base_name": "collective-agreements",
  "docs_dir": null,
  "lm_model": "azure/gpt-5.1",
  "k": 3,
  "corpus_summary": null
}
```

**Response**: Generated answer with source references from the DSPy pipeline.

---

## Debug endpoints

Available only when `DEBUG_RAG_API=true`:

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/db/tables` | List PostgreSQL tables |
| `GET` | `/db/tables/columns` | List columns for a table |
| `GET` | `/records/all` | All records from langchain tables |
| `GET` | `/records` | Records filtered by `custom_id` |
| `GET` | `/test/check_index` | Check if vector index exists |

## Response models

### DocumentResponse

```python
{
  "page_content": "chunk text...",
  "metadata": {
    "file_id": "doc-123",
    "source": "filename.pdf",
    ...
  }
}
```

## Error responses

| Status | Condition |
|--------|-----------|
| `401` | Missing, invalid, or expired JWT token |
| `422` | Request validation error |
| `500` | Internal server error (embedding failure, DB error, etc.) |

Content Safety and Presidio failures return user-facing error messages defined in `app/constants.py`.

## Example: full embed and query flow

```bash
# 1. Embed a document
curl -X POST http://localhost:8000/embed \
  -H "Authorization: Bearer $JWT_TOKEN" \
  -F "file_id=my-doc-001" \
  -F "file=@report.pdf"

# 2. Query the document
curl -X POST http://localhost:8000/query \
  -H "Authorization: Bearer $JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"query": "Summarize the key findings", "file_id": "my-doc-001", "k": 4}'

# 3. Agentic query
curl -X POST http://localhost:8000/agentic/rag-query \
  -H "Authorization: Bearer $JWT_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"question": "What is the telework policy?", "knowledge_base_name": "tbs-policies"}'
```
