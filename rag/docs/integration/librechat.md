# LibreChat Integration

The Agentic RAG API was designed primarily for integration with [LibreChat](https://librechat.ai), an open-source AI chat platform. This document covers the integration patterns and configuration considerations.

## How it works

LibreChat manages user conversations and file uploads. When a user attaches a file, LibreChat:

1. Uploads the file to the RAG API via `POST /embed` with a unique `file_id`
2. Stores file metadata in its own database
3. On user queries, calls `POST /query` with the `file_id` to retrieve relevant chunks
4. Injects retrieved chunks into the LLM prompt for answer generation

The RAG API handles embedding and retrieval only — LibreChat handles the chat/LLM layer for standard uploads.

## Configuration

### Environment variables for LibreChat compatibility

| Variable | Why |
|----------|-----|
| `RAG_OPENAI_API_KEY` | Uses `RAG_` prefix to avoid conflicting with LibreChat's `OPENAI_API_KEY` |
| `JWT_SECRET` | Must match LibreChat's JWT secret for authenticated requests |
| `RAG_HOST` / `RAG_PORT` | API bind address (default `0.0.0.0:8000`) |

### LibreChat docker-compose configuration

In LibreChat's `docker-compose.yml`, the RAG API is typically configured as a service:

```yaml
rag_api:
  image: <your-rag-api-image>
  environment:
    - DB_HOST=vectordb
    - RAG_OPENAI_API_KEY=${RAG_OPENAI_API_KEY}
    - JWT_SECRET=${JWT_SECRET}
  depends_on:
    - vectordb
```

### Proxy configuration

If LibreChat runs behind a corporate proxy, configure proxy settings in LibreChat's `docker-compose.override.yml`:

```yaml
rag_api:
  environment:
    - HTTP_PROXY=<your-proxy>
    - HTTPS_PROXY=<your-proxy>
```

See `docker-compose.override.yml.example` in this repository for a reference template.

Alternatively, set proxy variables on the RAG API directly:

```bash
RAG_OPENAI_PROXY=<your-proxy>
```

## Authentication flow

1. LibreChat authenticates users and issues JWT tokens signed with `JWT_SECRET`
2. LibreChat forwards requests to the RAG API with `Authorization: Bearer <token>`
3. The RAG API verifies the token (see [Authentication](../api/authentication.md))

Both services must share the same `JWT_SECRET`.

## Vector store separation

### PostgreSQL / pgvector (recommended)

LibreChat and the RAG API can share a PostgreSQL instance but should use separate concerns:

- LibreChat uses its own tables for chat/conversation data
- The RAG API uses the `COLLECTION_NAME` collection for vector embeddings
- The `vector` extension must be enabled: `CREATE EXTENSION vector;`

### Atlas MongoDB (alternative)

If using `VECTOR_DB_TYPE=atlas-mongo`:

- The RAG API collection (`COLLECTION_NAME`) must be **completely separate** from LibreChat's MongoDB collections
- Create a dedicated vector search index with `file_id` filter field
- See [Environment variables](../configuration/environment-variables.md#atlas-mongodb)

## API endpoints used by LibreChat

| Endpoint | LibreChat usage |
|----------|-----------------|
| `POST /embed` | Upload and embed user-attached files |
| `POST /query` | Retrieve relevant chunks for a user's question |
| `DELETE /documents` | Remove embeddings when files are deleted |
| `GET /health` | Service health monitoring |

## Embedding provider selection

LibreChat does not dictate the embedding provider. Configure based on your infrastructure:

| Provider | Configuration |
|----------|---------------|
| OpenAI | `EMBEDDINGS_PROVIDER=openai`, `RAG_OPENAI_API_KEY` |
| Azure OpenAI | `EMBEDDINGS_PROVIDER=azure`, `RAG_AZURE_OPENAI_*` |
| HuggingFace (local) | `EMBEDDINGS_PROVIDER=huggingface` (bundled model in `embedding_models/`) |
| Ollama | `EMBEDDINGS_PROVIDER=ollama`, `OLLAMA_BASE_URL` |

**Important**: The same embedding model must be used for both upload and query. Changing the model requires re-embedding all documents.

## File ID convention

LibreChat generates unique `file_id` values for each uploaded file. The RAG API stores all chunks with this ID in metadata, enabling filtered similarity search per file.

## Content safety and PII

By default, the RAG API applies:

- **Presidio PII redaction** (`PRESIDIO_ANONYMIZE_ENABLED=true`) — redacts personal identifiers before embedding
- **Azure Content Safety** (`CONTENT_SAFETY_ENABLED=true`) — screens for protected material and prompt attacks

These run on every LibreChat file upload. Ensure the corresponding Azure credentials are configured, or disable for development:

```bash
CONTENT_SAFETY_ENABLED=false
PRESIDIO_ANONYMIZE_ENABLED=false
```

## Agentic RAG with LibreChat

The agentic RAG endpoints (`/agentic/*`) are separate from LibreChat's standard file upload flow. They provide pre-indexed government knowledge base Q&A and are typically accessed directly or through custom LibreChat tool/plugin integrations.

Knowledge bases:
- `collective-agreements` — Federal collective bargaining agreements
- `tbs-policies` — Treasury Board Secretariat policies

## Deployment topologies

### Co-located (docker compose)

LibreChat and RAG API run in the same Docker Compose stack, sharing a PostgreSQL instance.

### Separate services

RAG API runs as an independent service, with LibreChat configured to point to its URL.

### Network considerations

- LibreChat must reach the RAG API on the configured host/port
- The RAG API must reach the embedding provider API (OpenAI, Azure, etc.)
- For agentic RAG, the API must reach government websites (crawl) and Azure OpenAI (LLM)

## Troubleshooting LibreChat integration

| Issue | Check |
|-------|-------|
| Files not embedding | RAG API health, `RAG_OPENAI_API_KEY`, Content Safety config |
| Queries return nothing | `file_id` match, `GET /ids` to verify embeddings exist |
| 401 errors | `JWT_SECRET` matches between LibreChat and RAG API |
| Slow uploads | `EMBEDDING_BATCH_SIZE`, `RAG_PERF` logs, file size |
| Proxy errors | `HTTP_PROXY`/`HTTPS_PROXY` in compose override |

See [Troubleshooting](../operations/troubleshooting.md) for more diagnostic steps.
