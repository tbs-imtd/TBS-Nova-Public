# Environment Variables

Complete reference for all environment variables used by the Agentic RAG API. Variables marked with **(required)** must be set for the corresponding feature to work.

## API keys and embeddings

| Variable | Default | Description |
|----------|---------|-------------|
| `RAG_OPENAI_API_KEY` | — | OpenAI API key for embeddings. Overrides `OPENAI_API_KEY` to avoid LibreChat conflicts. |
| `OPENAI_API_KEY` | — | Fallback OpenAI key if `RAG_OPENAI_API_KEY` is unset |
| `RAG_OPENAI_BASEURL` | — | Custom base URL for OpenAI embeddings |
| `RAG_OPENAI_PROXY` | — | Proxy for OpenAI API calls |
| `RAG_OPENAI_CA_BUNDLE` | — | Path to CA bundle for SSL verification |
| `RAG_OPENAI_DISABLE_SSL_VERIFY` | — | Set `True` to disable SSL verification (dev only) |
| `EMBEDDINGS_PROVIDER` | `openai` | Provider: `openai`, `azure`, `huggingface`, `huggingfacetei`, `ollama`, `bedrock`, `google_genai`, `vertexai` |
| `EMBEDDINGS_MODEL` | provider-specific | Model/deployment name (see defaults below) |
| `RAG_CHECK_EMBEDDING_CTX_LENGTH` | `true` | Validate embedding input length; disable for custom models |

### Embedding model defaults

| Provider | Default model |
|----------|---------------|
| `openai` | `text-embedding-3-small` |
| `azure` | `text-embedding-3-small` |
| `huggingface` | `sentence-transformers/all-MiniLM-L6-v2` |
| `huggingfacetei` | `http://huggingfacetei:3000` |
| `vertexai` | `text-embedding-004` |
| `ollama` | `nomic-embed-text` |
| `bedrock` | `amazon.titan-embed-text-v1` |
| `google_genai` | `gemini-embedding-001` |

## Azure OpenAI

| Variable | Default | Description |
|----------|---------|-------------|
| `RAG_AZURE_OPENAI_ENDPOINT` | — | Azure OpenAI or Foundry endpoint URL |
| `RAG_AZURE_OPENAI_API_KEY` | — | API key (falls back to `AZURE_API_KEY`, `AZURE_OPENAI_API_KEY`) |
| `RAG_AZURE_OPENAI_API_VERSION` | — | API version: `2024-10-21` (classic) or `v1` (Foundry) |
| `RAG_AZURE_OPENAI_EMBEDDINGS_DEPLOYMENT` | `EMBEDDINGS_MODEL` | Azure deployment name for embeddings |
| `AGT_RAG_MODEL_NAME_DEFAULT` | `azure/gpt-5.1` | Default LLM for agentic RAG queries |
| `AGT_RAG_MODEL_ALIASES` | — | JSON map of friendly names → LiteLLM model IDs |

### Azure OpenAI examples

Classic endpoint:

```bash
EMBEDDINGS_PROVIDER=azure
RAG_AZURE_OPENAI_ENDPOINT=https://YOUR_RESOURCE.openai.azure.com
RAG_AZURE_OPENAI_API_VERSION=2024-10-21
AGT_RAG_MODEL_ALIASES={"gpt-5.1":"azure/<deployment>"}
```

Foundry v1 endpoint:

```bash
RAG_AZURE_OPENAI_ENDPOINT=https://YOUR_RESOURCE.services.ai.azure.com
RAG_AZURE_OPENAI_API_VERSION=v1
AGT_RAG_MODEL_ALIASES={"gpt-5.1":"openai/<deployment>"}
```

## Database (PostgreSQL / pgvector)

| Variable | Default | Description |
|----------|---------|-------------|
| `VECTOR_DB_TYPE` | `pgvector` | Vector database: `pgvector` or `atlas-mongo` |
| `DB_HOST` | `db` | PostgreSQL hostname |
| `DB_PORT` | `5432` | PostgreSQL port |
| `POSTGRES_DB` | `mydatabase` | Database name |
| `POSTGRES_USER` | `myuser` | Database user |
| `POSTGRES_PASSWORD` | `mypassword` | Database password |
| `POSTGRES_USE_UNIX_SOCKET` | — | Set `True` for Unix socket connections |
| `COLLECTION_NAME` | `testcollection` | Vector store collection name |
| `DEBUG_PGVECTOR_QUERIES` | — | Enable detailed pgvector query logging |

## Atlas MongoDB

| Variable | Default | Description |
|----------|---------|-------------|
| `ATLAS_MONGO_DB_URI` | — | MongoDB connection URI (`mongodb+srv://...`) |
| `ATLAS_SEARCH_INDEX` | `vector_index` | Vector search index name |

Required vector index definition:

```json
{
  "fields": [
    { "numDimensions": 1536, "path": "embedding", "similarity": "cosine", "type": "vector" },
    { "path": "file_id", "type": "filter" }
  ]
}
```

## Server

| Variable | Default | Description |
|----------|---------|-------------|
| `RAG_HOST` | `0.0.0.0` | API bind host |
| `RAG_PORT` | `8000` | API bind port |
| `UVICORN_WORKERS` | `2` | Number of Uvicorn worker processes |
| `RAG_THREAD_POOL_SIZE` | CPU count (max 8) | Thread pool for CPU-heavy work |
| `OCR_THREAD_POOL_SIZE` | `5` | Thread pool for OCR operations |
| `JWT_SECRET` | — | HS256 secret for JWT verification (omit to disable auth) |
| `DEBUG_RAG_API` | `false` | Verbose logging + debug DB routes |
| `CONSOLE_JSON` | — | JSON log format for cloud logging |
| `RAG_DEPENDENCY_LOG_LEVEL` | `WARNING` | Log level for third-party libraries when debug is on |

## Document processing

| Variable | Default | Description |
|----------|---------|-------------|
| `CHUNK_SIZE` | `1500` | Text chunk size for splitting |
| `CHUNK_OVERLAP` | `100` | Overlap between chunks |
| `EMBEDDING_BATCH_SIZE` | `0` | Batch size for embedding (0 = all at once) |
| `EMBEDDING_MAX_QUEUE_SIZE` | `3` | Max buffered batches (compatibility setting) |
| `RAG_UPLOAD_DIR` | `./uploads/` | Directory for uploaded files |
| `PDF_EXTRACT_IMAGES` | `False` | Extract images from PDFs |

### Embedding batch processing

| `EMBEDDING_BATCH_SIZE` | Use case |
|------------------------|----------|
| `0` | Small files, memory-rich environments |
| `750` | Recommended for `text-embedding-3-small` |
| `100-250` | Memory-constrained (< 2GB RAM) or with Presidio enabled |
| `1000-2000` | High-throughput environments |

## OCR

| Variable | Default | Description |
|----------|---------|-------------|
| `OCR_PROVIDER` | `local` | `local` (PyMuPDF/RapidOCR) or `azure_document_intelligence` |
| `AZURE_DOCUMENT_INTELLIGENCE_ENABLED` | — | Legacy switch; used when `OCR_PROVIDER` is unset |
| `AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT` | — | Azure DI endpoint (required for Azure OCR) |
| `AZURE_DOCUMENT_INTELLIGENCE_API_KEY` | — | API key (omit for `DefaultAzureCredential`) |
| `AZURE_DOCUMENT_INTELLIGENCE_MODEL` | `prebuilt-read` | Document Intelligence model |
| `AZURE_DOCUMENT_INTELLIGENCE_TIMEOUT_SECONDS` | `120` | OCR analysis timeout |
| `AZURE_DOCUMENT_INTELLIGENCE_PAGE_BATCH_SIZE` | `10` | Pages per OCR request |
| `AZURE_DOCUMENT_INTELLIGENCE_PAGE_BATCH_CONCURRENCY` | `3` | Concurrent page-batch requests |
| `AZURE_DOCUMENT_INTELLIGENCE_MAX_FULL_DOC_PAGES` | `20` | Page threshold for immediate batching |

## Privacy / PII (Presidio)

| Variable | Default | Description |
|----------|---------|-------------|
| `PRESIDIO_ANONYMIZE_ENABLED` | `true` | PII redaction for standard uploads |
| `AGENTIC_PRESIDIO_ANONYMIZE_ENABLED` | `false` | PII redaction for agentic indexing |
| `PRESIDIO_LANGUAGE` | `en` | Default analyzer language |
| `PRESIDIO_SPACY_MODEL_EN` | bundled path | English spaCy model |
| `PRESIDIO_SPACY_MODEL_FR` | bundled path | French spaCy model |
| `PRESIDIO_SCORE_THRESHOLD` | `0.35` | Minimum confidence for PII detection |
| `PRESIDIO_MAX_TEXT_CHARS` | `60000` | Max text length per Presidio pass |
| `PRESIDIO_PHONE_LENIENCY` | `2` | Phone matching strictness (0-3) |
| `PRESIDIO_ENTITIES` | see below | Comma-separated entities to redact |

Default entities: `PERSON`, `EMAIL_ADDRESS`, `PHONE_NUMBER`, `US_SSN`, `CA_SIN`, `CREDIT_CARD`, `IBAN_CODE`, `MEDICAL_LICENSE`

## Content Safety (Azure)

| Variable | Default | Description |
|----------|---------|-------------|
| `CONTENT_SAFETY_ENABLED` | `true` | Content safety for standard uploads |
| `AGENTIC_CONTENT_SAFETY_ENABLED` | `false` | Content safety for agentic paths |
| `CONTENT_SAFETY_ENDPOINT` | — | Azure Content Safety endpoint |
| `CONTENT_SAFETY_API_KEY` | — | API key |
| `CONTENT_SAFETY_TIMEOUT_S` | `10` | Request timeout in seconds |
| `CONTENT_SAFETY_MAX_TEXT_CHARS` | `9900` | Max characters sent for screening |

## Agentic knowledge base

| Variable | Default | Description |
|----------|---------|-------------|
| `AGENTIC_KB_DEPLOY_ON_STARTUP` | `false` | Auto crawl/index/verify on boot |
| `AGENTIC_KB_DEPLOY_LOCK_PATH` | `/tmp/agentic_kb_deploy.lock` | Multi-worker deploy lock |
| `AGENTIC_KB_DEPLOY_STATE_PATH` | `/tmp/agentic_kb_deploy.state.json` | Shared deploy completion state |
| `AGT_RAG_FLUSH_DSPY_CACHE_ON_STARTUP` | `false` | Clear DSPy cache on boot |
| `RAG_PREWARM_STANDARD_UPLOAD_PIPELINE_ON_STARTUP` | `true` | Warm langid/Presidio on boot |

## Provider-specific

| Variable | Default | Description |
|----------|---------|-------------|
| `HF_TOKEN` | — | HuggingFace token (if needed) |
| `OLLAMA_BASE_URL` | `http://ollama:11434` | Ollama server URL |
| `AWS_DEFAULT_REGION` | `us-east-1` | AWS region for Bedrock |
| `AWS_ACCESS_KEY_ID` | — | AWS credentials for Bedrock |
| `AWS_SECRET_ACCESS_KEY` | — | AWS credentials for Bedrock |
| `AWS_SESSION_TOKEN` | — | AWS session token (if needed) |
| `GOOGLE_API_KEY` / `GOOGLE_KEY` / `RAG_GOOGLE_API_KEY` | — | Google API key (priority: RAG > GOOGLE_KEY > GOOGLE_API_KEY) |
| `GOOGLE_APPLICATION_CREDENTIALS` | — | Path to Google service account JSON for VertexAI |

## Dependency log level overrides

| Variable | Default | Description |
|----------|---------|-------------|
| `PRESIDIO_ANALYZER_LOG_LEVEL` | `ERROR` | Presidio analyzer log level |
| `PRESIDIO_ANONYMIZER_LOG_LEVEL` | `ERROR` | Presidio anonymizer log level |
| `HTTPCORE_LOG_LEVEL` | inherits | httpcore log level |
| `HTTPX_LOG_LEVEL` | inherits | httpx log level |
| `LITELLM_LOG_LEVEL` | inherits | LiteLLM log level |
| `HTMLDATE_LOG_LEVEL` | inherits | htmldate log level |
| `AZURE_SDK_LOG_LEVEL` | inherits | Azure SDK log level |
