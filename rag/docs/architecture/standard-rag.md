# Standard RAG Architecture

The standard RAG system handles user-uploaded documents: extract text, optionally redact PII and screen content, chunk, embed, and store vectors keyed by `file_id`. Queries embed the question and perform similarity search filtered to one or more `file_id` values.

![Standard RAG flow](../diagrams/standard-rag-flow.png)

> Editable source: [`standard-rag-flow.drawio`](../diagrams/standard-rag-flow.drawio)

## Upload pipeline

| Stage | Component | Description |
|-------|-----------|-------------|
| 1. Receive | `document_routes` | Accept multipart upload (`/embed`, `/embed-upload`) or local path (`/local/embed`) |
| 2. Extract | `document_loader.py` | Parse PDF, DOCX, PPTX, XLSX, code, email, and other formats via unstructured/PyMuPDF |
| 3. OCR (optional) | Local RapidOCR or Azure Document Intelligence | Fallback when native text extraction is insufficient |
| 4. Language detect | `lang_detect.py` | Detect EN/FR for Presidio analyzer selection |
| 5. PII redaction | `pii_presidio.py` | Microsoft Presidio anonymization (enabled by default for uploads) |
| 6. Content safety | `content_safety.py` | Azure AI Content Safety — protected material + prompt shields |
| 7. Chunk | LangChain text splitters | `CHUNK_SIZE` / `CHUNK_OVERLAP` configuration |
| 8. Embed | LangChain embeddings | Provider selected via `EMBEDDINGS_PROVIDER` |
| 9. Store | Vector store factory | Insert into pgvector or Atlas MongoDB with `file_id` metadata |

### Batched embedding

When `EMBEDDING_BATCH_SIZE > 0`, chunks are processed in batches to bound memory usage. On failure, the entire `file_id` is rolled back. See [Environment variables](../configuration/environment-variables.md#embedding-batch-processing).

## Query pipeline

| Stage | Description |
|-------|-------------|
| 1. Authenticate | JWT middleware (if `JWT_SECRET` is set) |
| 2. Embed query | Same embedding provider/model as ingestion |
| 3. Search | Similarity search in vector store, filtered by `file_id` (or multiple IDs for `/query_multiple`) |
| 4. Return | Top-`k` document chunks with metadata |

Query routes do not call an LLM — they return retrieved chunks for the calling application (e.g. LibreChat) to use in its own generation step.

## Vector store options

### PostgreSQL / pgvector (default)

- Connection via `DB_HOST`, `DB_PORT`, `POSTGRES_*` variables
- Async operations through `async_pg_vector.py`
- Collection name from `COLLECTION_NAME`
- Indexes created automatically on startup

### Atlas MongoDB (optional)

- Set `VECTOR_DB_TYPE=atlas-mongo`
- Requires a dedicated collection and vector search index with `file_id` filter field
- See [Environment variables](../configuration/environment-variables.md#atlas-mongodb)

## Supported file formats

The document loader supports a wide range of formats including:

- PDF (with optional image extraction and OCR)
- Microsoft Office: DOCX, PPTX, XLSX
- Plain text, Markdown, HTML, code files
- Email: MSG, EML
- And more via the `unstructured` library

## Performance tracing

Upload and query routes emit structured `RAG_PERF` log events with per-stage timings. Upload responses include a `performance` field. See [Monitoring](../operations/monitoring.md).

## API endpoints

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/embed` | Upload and embed a file |
| `POST` | `/embed-upload` | Alternative upload endpoint |
| `POST` | `/local/embed` | Embed from server-local filepath |
| `POST` | `/query` | Query a single `file_id` |
| `POST` | `/query_multiple` | Query across multiple `file_id`s |
| `POST` | `/text` | Extract text only (no embedding) |
| `GET` | `/ids` | List all embedded `file_id`s |
| `GET` | `/documents` | Retrieve documents by IDs |
| `DELETE` | `/documents` | Delete documents by `file_id` |
| `GET` | `/documents/{id}/context` | Full context for a file |
| `POST` | `/kb-import` | Legacy KB import from URLs |

Full request/response details: [API reference](../api/reference.md).

## Sequence diagram

![Embed sequence](../diagrams/api-sequence-embed.png) ![Query sequence](../diagrams/api-sequence-query.png)
