# ID-based RAG FastAPI

## Documentation

Full project documentation is available in the [`docs/`](docs/) directory:

- [Documentation index](docs/README.md) — complete guide for developers, DevOps, and stakeholders
- [Architecture overview](docs/architecture/overview.md) — system design, tech stack, dual RAG systems
- [API reference](docs/api/reference.md) — all endpoints with request/response examples
- [Deployment guides](docs/deployment/local-development.md) — local, Docker, and production
- [Configuration reference](docs/configuration/environment-variables.md) — all environment variables
- [Diagrams](docs/diagrams/) — architecture and flow diagrams (draw.io + PNG)

## Overview
This project integrates Langchain with FastAPI in an Asynchronous, Scalable manner, providing a framework for document indexing and retrieval, using PostgreSQL/pgvector.

Files are organized into embeddings by `file_id`. The primary use case is for integration with [LibreChat](https://librechat.ai), but this simple API can be used for any ID-based use case.

The main reason to use the ID approach is to work with embeddings on a file-level. This makes for targeted queries when combined with file metadata stored in a database, such as is done by LibreChat.

The API will evolve over time to employ different querying/re-ranking methods, embedding models, and vector stores.

## Features
- **Document Management**: Methods for adding, retrieving, and deleting documents.
- **Vector Store**: Utilizes Langchain's vector store for efficient document retrieval.
- **Asynchronous Support**: Offers async operations for enhanced performance.
- **RAG Performance Tracing**: Standard upload and query routes emit structured `RAG_PERF` timing events for bottleneck analysis.

## Setup

### Getting Started

- **Configure `.env` file based on [section below](#environment-variables)**
- **Setup pgvector database:**
  - Run an existing PSQL/PGVector setup, or,
  - Docker: `docker compose up` (also starts RAG API)
    - or, use docker just for DB: `docker compose -f ./db-compose.yaml up`
- **Run API**:
  - Docker: `docker compose up` (also starts PSQL/pgvector)
    - or, use docker just for RAG API: `docker compose -f ./api-compose.yaml up`
  - Local:
    - Make sure to setup `DB_HOST` to the correct database hostname
    - Run the following commands (preferably in a [virtual environment](https://realpython.com/python-virtual-environments-a-primer/))
```bash
pip install -r requirements.txt
uvicorn main:app
```

### Clean Install (Local Development)

To do a clean reinstall of all dependencies (e.g., after updating `requirements.txt`):

```bash
# Remove existing virtual environment and recreate it
rm -rf venv
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

For the lite version (without sentence_transformers/huggingface):

```bash
rm -rf venv
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.lite.txt
```

For Docker, rebuild without cache:

```bash
docker compose build --no-cache
```

### Environment Variables

The following environment variables are required to run the application:

- `RAG_OPENAI_API_KEY`: The API key for OpenAI API Embeddings (if using default settings).
    - Note: `OPENAI_API_KEY` will work but `RAG_OPENAI_API_KEY` will override it in order to not conflict with LibreChat setting.
- `RAG_OPENAI_BASEURL`: (Optional) The base URL for your OpenAI API Embeddings
- `RAG_OPENAI_PROXY`: (Optional) Proxy for OpenAI API Embeddings
    - Note: When using with LibreChat, you can also set `HTTP_PROXY` and `HTTPS_PROXY` environment variables in the `docker-compose.override.yml` file (see [Proxy Configuration](#proxy-configuration) section below)
- `RAG_OPENAI_CA_BUNDLE`: (Optional) Path to a CA bundle for OpenAI SSL verification (use for self-signed certs).
- `RAG_OPENAI_DISABLE_SSL_VERIFY`: (Optional) Set to "True" to disable SSL verification for OpenAI calls (dev-only).
- `VECTOR_DB_TYPE`: (Optional) select vector database type, default to `pgvector`.
- `POSTGRES_USE_UNIX_SOCKET`: (Optional) Set to "True" when connecting to the PostgreSQL database server with Unix Socket.
- `POSTGRES_DB`: (Optional) The name of the PostgreSQL database, used when `VECTOR_DB_TYPE=pgvector`.
- `POSTGRES_USER`: (Optional) The username for connecting to the PostgreSQL database.
- `POSTGRES_PASSWORD`: (Optional) The password for connecting to the PostgreSQL database.
- `DB_HOST`: (Optional) The hostname or IP address of the PostgreSQL database server.
- `DB_PORT`: (Optional) The port number of the PostgreSQL database server.
- `RAG_HOST`: (Optional) The hostname or IP address where the API server will run. Defaults to "0.0.0.0"
- `RAG_PORT`: (Optional) The port number where the API server will run. Defaults to port 8000.
- `JWT_SECRET`: (Optional) The secret key used for verifying JWT tokens for requests.
  - The secret is only used for verification. This basic approach assumes a signed JWT from elsewhere.
  - Omit to run API without requiring authentication

- `COLLECTION_NAME`: (Optional) The name of the collection in the vector store. Default value is "testcollection".
- `CHUNK_SIZE`: (Optional) The size of the chunks for text processing. Default value is "1500".
- `CHUNK_OVERLAP`: (Optional) The overlap between chunks during text processing. Default value is "100".
- `EMBEDDING_BATCH_SIZE`: (Optional) Number of document chunks to process per batch. Set to `0` (default) to disable batching. Recommended value is `750` for `text-embedding-3-small`.
- `EMBEDDING_MAX_QUEUE_SIZE`: (Optional) Maximum number of batches to buffer in memory during async processing. Default value is "3".
- `RAG_UPLOAD_DIR`: (Optional) The directory where uploaded files are stored. Default value is "./uploads/".
- `PDF_EXTRACT_IMAGES`: (Optional) A boolean value indicating whether to extract images from PDF files. Default value is "False".
- `OCR_PROVIDER`: (Optional) OCR backend for PDF fallback processing. Use `local` for the built-in PyMuPDF/RapidOCR path, or `azure_document_intelligence` for Azure AI Document Intelligence. Default value is `local`.
- `AZURE_DOCUMENT_INTELLIGENCE_ENABLED`: (Optional) Legacy compatibility switch. If `OCR_PROVIDER` is unset and this is `true`, the API uses `azure_document_intelligence`.
- `AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT`: Required when Azure Document Intelligence OCR is selected. Example: `https://YOUR_RESOURCE_NAME.cognitiveservices.azure.com`.
- `AZURE_DOCUMENT_INTELLIGENCE_API_KEY`: (Optional) API key for Azure Document Intelligence. If omitted, the service uses `DefaultAzureCredential`.
- `AZURE_DOCUMENT_INTELLIGENCE_MODEL`: (Optional) Document Intelligence model ID. Default value is `prebuilt-read`.
- `AZURE_DOCUMENT_INTELLIGENCE_API_VERSION`: (Optional) Document Intelligence API version. If omitted, the installed SDK default is used.
- `AZURE_DOCUMENT_INTELLIGENCE_TIMEOUT_SECONDS`: (Optional) Timeout for waiting on Azure OCR analysis results. Default value is "120".
- `AZURE_DOCUMENT_INTELLIGENCE_PAGE_BATCH_SIZE`: (Optional) Number of pages per Azure OCR request for large PDFs or page subsets. Default value is "10". Set to "0" to disable page batching.
- `AZURE_DOCUMENT_INTELLIGENCE_PAGE_BATCH_CONCURRENCY`: (Optional) Number of Azure page-batch OCR requests to run at once. Default value is "3".
- `AZURE_DOCUMENT_INTELLIGENCE_MAX_FULL_DOC_PAGES`: (Optional) PDFs above this page count are sent to Azure in page batches immediately. Default value is "20".
- `DEBUG_RAG_API`: (Optional) Set to "True" to show more verbose logging output in the server console, and to enable postgresql database routes
- `RAG_DEPENDENCY_LOG_LEVEL`: (Optional) Minimum log level for noisy third-party dependencies when `DEBUG_RAG_API=True`. Defaults to `WARNING` so Presidio/httpx/LiteLLM debug internals do not flood upload logs.
- `PRESIDIO_ANALYZER_LOG_LEVEL`, `PRESIDIO_ANONYMIZER_LOG_LEVEL`, `HTTPCORE_LOG_LEVEL`, `HTTPX_LOG_LEVEL`, `LITELLM_LOG_LEVEL`, `HTMLDATE_LOG_LEVEL`, `AZURE_SDK_LOG_LEVEL`: (Optional) Per-library overrides for dependency logging. Most defaults inherit from `RAG_DEPENDENCY_LOG_LEVEL`; Presidio analyzer/anonymizer default to `ERROR` to suppress startup recognizer chatter.
- `PRESIDIO_ENTITIES`: (Optional) Comma-separated Presidio entities to redact. Defaults focus on direct personal and financial identifiers.
- `DEBUG_PGVECTOR_QUERIES`: (Optional) Set to "True" to enable detailed PostgreSQL query logging for pgvector operations. Useful for debugging performance issues with vector database queries.
- `CONSOLE_JSON`: (Optional) Set to "True" to log as json for Cloud Logging aggregations
- `EMBEDDINGS_PROVIDER`: (Optional) either "openai", "bedrock", "azure", "huggingface", "huggingfacetei", "google_genai", "vertexai", or "ollama", where "huggingface" uses sentence_transformers; defaults to "openai"
- `EMBEDDINGS_MODEL`: (Optional) Set a valid embeddings model to use from the configured provider.
    - **Defaults**
    - openai: "text-embedding-3-small"
    - azure: "text-embedding-3-small" (will be used as your Azure Deployment)
    - huggingface: "sentence-transformers/all-MiniLM-L6-v2"
    - huggingfacetei: "http://huggingfacetei:3000". Hugging Face TEI uses model defined on TEI service launch.
    - vertexai: "text-embedding-004"
    - ollama: "nomic-embed-text"
    - bedrock: "amazon.titan-embed-text-v1"
    - google_genai: "gemini-embedding-001"
- `RAG_AZURE_OPENAI_API_VERSION`: (Optional) Azure OpenAI API version. Falls back to `AZURE_API_VERSION` if unset. Use a dated value such as `2024-10-21` for classic Azure OpenAI endpoints. Use `v1` or `latest` for the modern OpenAI-compatible `/openai/v1/` path.
- `RAG_AZURE_OPENAI_API_KEY`: (Optional) The API key for Azure OpenAI service. Falls back to `AZURE_API_KEY`, then `AZURE_OPENAI_API_KEY`, if unset.
- `RAG_AZURE_OPENAI_ENDPOINT`: (Optional) The endpoint URL for Azure OpenAI service, including the resource.
    - Classic Azure example: `https://YOUR_RESOURCE_NAME.openai.azure.com`.
    - Foundry v1 example: `https://YOUR_RESOURCE_NAME.services.ai.azure.com`. The API derives `https://YOUR_RESOURCE_NAME.services.ai.azure.com/openai/v1/` for v1 calls.
    - Falls back to `AZURE_API_BASE`, then `AZURE_OPENAI_ENDPOINT`, if unset.
- `RAG_AZURE_OPENAI_EMBEDDINGS_DEPLOYMENT`: (Optional) Azure deployment name used for embeddings. Defaults to `EMBEDDINGS_MODEL`.
- `AGT_RAG_MODEL_ALIASES`: (Optional) JSON object mapping agentic RAG friendly model names to LiteLLM provider model IDs. Example for Foundry v1: `{"gpt-5.1":"openai/gpt-5-1-deployment"}`. Example for classic Azure: `{"gpt-5.1":"azure/gpt-5-1-deployment"}`.
- `AGENTIC_KB_DEPLOY_ON_STARTUP`: (Optional) When `true`, crawls, indexes, and verifies the agentic knowledge bases (collective agreements and TBS policies, English and French) during app startup before the API accepts traffic. Defaults to `false`. See [Agentic knowledge base deployment](#agentic-knowledge-base-deployment) below.
- `HF_TOKEN`: (Optional) if needed for `huggingface` option.
- `OLLAMA_BASE_URL`: (Optional) defaults to `http://ollama:11434`.
- `ATLAS_SEARCH_INDEX`: (Optional) the name of the vector search index if using Atlas MongoDB, defaults to `vector_index`
- `MONGO_VECTOR_COLLECTION`: Deprecated for MongoDB, please use `ATLAS_SEARCH_INDEX` and `COLLECTION_NAME`
- `AWS_DEFAULT_REGION`: (Optional) defaults to `us-east-1`
- `AWS_ACCESS_KEY_ID`: (Optional) needed for bedrock embeddings
- `AWS_SECRET_ACCESS_KEY`: (Optional) needed for bedrock embeddings
- `GOOGLE_API_KEY`, `GOOGLE_KEY`, `RAG_GOOGLE_API_KEY`: (Optional) Google API key for Google GenAI embeddings. Priority order: RAG_GOOGLE_API_KEY > GOOGLE_KEY > GOOGLE_API_KEY
- `AWS_SESSION_TOKEN`: (Optional) may be needed for bedrock embeddings
- `GOOGLE_APPLICATION_CREDENTIALS`: (Optional) needed for Google VertexAI embeddings. This should be a path to a service account credential file in JSON format, as accepted by [langchain](https://python.langchain.com/api_reference/google_vertexai/index.html)
- `RAG_CHECK_EMBEDDING_CTX_LENGTH` (Optional) Default is true, disabling this will send raw input to the embedder, use this for custom embedding models.

#### OCR Provider Examples

Local OCR, which is the default and requires no Azure Document Intelligence resource:

```bash
OCR_PROVIDER=local
OCR_FALLBACK_ENABLED=true
```

Azure Document Intelligence OCR, with local OCR retained as the fallback if Azure returns no text or fails:

```bash
OCR_PROVIDER=azure_document_intelligence
AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT=https://YOUR_RESOURCE_NAME.cognitiveservices.azure.com
AZURE_DOCUMENT_INTELLIGENCE_API_KEY=<document-intelligence-key>
AZURE_DOCUMENT_INTELLIGENCE_MODEL=prebuilt-read
```

#### Azure OpenAI Examples

Classic Azure OpenAI endpoint:

```bash
EMBEDDINGS_PROVIDER=azure
EMBEDDINGS_MODEL=text-embedding-3-small
RAG_AZURE_OPENAI_ENDPOINT=https://YOUR_RESOURCE_NAME.openai.azure.com
RAG_AZURE_OPENAI_API_VERSION=2024-10-21
RAG_AZURE_OPENAI_API_KEY=<azure-openai-key>
RAG_AZURE_OPENAI_EMBEDDINGS_DEPLOYMENT=<embedding-deployment-name>
AGT_RAG_MODEL_ALIASES={"gpt-5.1":"azure/<chat-deployment-name>"}
```

Azure Foundry / OpenAI-compatible v1 endpoint:

```bash
EMBEDDINGS_PROVIDER=azure
EMBEDDINGS_MODEL=text-embedding-3-small
RAG_AZURE_OPENAI_ENDPOINT=https://YOUR_RESOURCE_NAME.services.ai.azure.com
RAG_AZURE_OPENAI_API_VERSION=v1
RAG_AZURE_OPENAI_API_KEY=<azure-openai-key>
RAG_AZURE_OPENAI_EMBEDDINGS_DEPLOYMENT=<embedding-deployment-name>
AGT_RAG_MODEL_ALIASES={"gpt-5.1":"openai/<chat-deployment-name>"}
```

### Privacy / PII Redaction (Microsoft Presidio)

The API includes an optional privacy layer that detects and anonymizes personally identifiable information (PII) before content is embedded. This is implemented with Microsoft Presidio.

- Document upload routes use `PRESIDIO_ANONYMIZE_ENABLED`
- Agentic indexing routes use `AGENTIC_PRESIDIO_ANONYMIZE_ENABLED`
- Presidio engines initialize when either flag is enabled
- If Presidio is enabled but cannot initialize, the request fails rather than silently skipping redaction

#### Privacy / PII Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `PRESIDIO_ANONYMIZE_ENABLED` | `true` | Enables PII anonymization for standard document ingestion and upload flows. When enabled, extracted text is redacted before embedding. |
| `AGENTIC_PRESIDIO_ANONYMIZE_ENABLED` | `false` | Enables PII anonymization for agentic ingestion paths such as `/agentic/rag-loader`. This is separate so agentic flows (Knowledge base) can be turned on independently from standard uploads. |
| `PRESIDIO_LANGUAGE` | `en` | Default analyzer language when a request does not provide a language hint. Common English and French variants are normalized to `en` or `fr`. |
| `PRESIDIO_SPACY_MODEL` | `models/nlp/_spacy_pkgs/en_core_web_lg/en_core_web_lg-3.8.0` | Optional shared fallback spaCy model path. This is mainly used as the default source for `PRESIDIO_SPACY_MODEL_EN` when that variable is not set explicitly. |
| `PRESIDIO_SPACY_MODEL_EN` | `models/nlp/_spacy_pkgs/en_core_web_lg/en_core_web_lg-3.8.0` | spaCy model path used by Presidio for English PII analysis. Override this if your deployment stores the English model somewhere else. |
| `PRESIDIO_SPACY_MODEL_FR` | `models/nlp/_spacy_pkgs/fr_core_news_lg/fr_core_news_lg-3.8.0` | spaCy model path used by Presidio for French PII analysis. Override this if your deployment stores the French model somewhere else. |
| `PRESIDIO_SCORE_THRESHOLD` | `0.35` | Minimum Presidio confidence score required before an entity is treated as PII and anonymized. Lower values are more aggressive; higher values are more conservative. |
| `PRESIDIO_MAX_TEXT_CHARS` | `60000` | Maximum text length Presidio processes in a single pass. Longer text is automatically split into chunks to avoid slow or fragile processing on very large payloads. |
| `PRESIDIO_PHONE_LENIENCY` | `2` | Strictness for Presidio phone matching (`0` lenient, `3` strictest). Default `2` avoids false positives on dotted IPv4 values such as `192.168.1.254` while still matching North American phone numbers. |
| `PRESIDIO_ENTITIES` | `PERSON,EMAIL_ADDRESS,PHONE_NUMBER,US_SSN,CA_SIN,CREDIT_CARD,IBAN_CODE,MEDICAL_LICENSE` | Comma-separated Presidio entities to detect and redact. The default focuses on direct personal and financial identifiers such as names, email, phone, SSN/SIN-style IDs, and payment/account numbers. `ORGANIZATION`, `IP_ADDRESS`, `LOCATION`, `DATE_TIME`, `URL`, and `CRYPTO` are intentionally excluded by default. |

#### Notes

- Presidio requires `presidio-analyzer`, `presidio-anonymizer`, and the configured spaCy language models to be installed and loadable
- English and French are the supported analyzer languages configured by default
- Several Presidio entity types are disabled by default (`ORGANIZATION`, `IP_ADDRESS`, `LOCATION`, `DATE_TIME`, `URL`, `CRYPTO`). Add them to `PRESIDIO_ENTITIES` only when that broader redaction is required.
- If privacy redaction is disabled, original extracted text is embedded without Presidio anonymization

### Content Safety (Azure AI Content Safety)

The API also includes an optional content safety gate for upload and ingest flows. This layer sends a bounded text sample to Azure AI Content Safety before embeddings are created.

- Protected material is checked with `detectProtectedMaterial`
- Jailbreak or prompt attack content is checked with Prompt Shields via `shieldPrompt`
- The integration is fail-closed: if the safety service is enabled but the request cannot be evaluated successfully, the upload is rejected

#### Content Safety Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `CONTENT_SAFETY_ENABLED` | `true` | Enables Content Safety checks for normal upload and ingestion flows. When enabled, content is screened before embedding proceeds. |
| `AGENTIC_CONTENT_SAFETY_ENABLED` | `false` | Enables Content Safety checks for agentic request paths (Knowledge base). This can be turned on separately from the standard upload path. |
| `CONTENT_SAFETY_ENDPOINT` | `""` | Base Azure AI Content Safety endpoint, without a trailing slash. Example: `https://<your-resource>.cognitiveservices.azure.com`. |
| `CONTENT_SAFETY_API_KEY` | `""` | Azure AI Content Safety subscription key used to authenticate the API calls. |
| `CONTENT_SAFETY_TIMEOUT_S` | `10` | Request timeout, in seconds, for each Azure Content Safety call. Increase this if your deployment experiences network latency or slower service responses. |
| `CONTENT_SAFETY_MAX_TEXT_CHARS` | `9900` | Maximum number of characters sent to Azure Content Safety from a document sample. Values above the Azure service limit are clamped internally so requests stay below the service's text-size restriction. |

#### Notes

- `CONTENT_SAFETY_ENDPOINT` and `CONTENT_SAFETY_API_KEY` are required whenever `CONTENT_SAFETY_ENABLED=true`
- The service checks only a bounded text slice, not the full document body, to keep requests within Azure payload limits
- If Azure returns an error, an unexpected schema, or cannot be reached, the API fails the upload instead of bypassing the safety check
- If content is positively flagged, the API blocks the upload with a user-facing Content Safety error

### Agentic knowledge base deployment

The agentic RAG endpoints (`/agentic/crawl-export`, `/agentic/rag-loader`, `/agentic/rag-query`) support collective agreements and TBS policies knowledge bases. Crawled markdown and Chroma indexes are written under `data-kb/` (gitignored).

#### Automated startup deploy

Set `AGENTIC_KB_DEPLOY_ON_STARTUP=true` to run the full knowledge-base pipeline automatically when the server boots, instead of calling the manual shell scripts in `utils/agentic_KBs/`. The startup sequence is sequential and blocking:

1. For each knowledge base (collective agreements, then TBS policies): crawl English and French source pages to `data-kb/`
2. Build Chroma indexes for each locale directory
3. Verify markdown files, corpus summary metadata, and a smoke `rag-query` per locale

The API does not serve traffic until deploy and verification succeed. If any step fails, startup fails.

| Variable | Default | Description |
|----------|---------|-------------|
| `AGENTIC_KB_DEPLOY_ON_STARTUP` | `false` | When `true`, run automated crawl, index, and verification for all agentic knowledge bases on startup. |
| `AGENTIC_KB_DEPLOY_LOCK_PATH` | `/tmp/agentic_kb_deploy.lock` | File lock path used when multiple uvicorn workers are configured; only one worker runs deploy. |
| `AGENTIC_KB_DEPLOY_STATE_PATH` | `/tmp/agentic_kb_deploy.state.json` | Shared completion state written after a successful deploy so other workers can proceed. |

Example:

```bash
AGENTIC_KB_DEPLOY_ON_STARTUP=true
# Embeddings and agentic LLM credentials must also be configured (see Azure OpenAI examples above).
uvicorn main:app
```

#### Manual deploy scripts

For ad hoc testing or one-off refreshes, use the curl wrappers under `utils/agentic_KBs/`:

- `collective_agreements/agentic_rag_cba_crawl.sh` and `agentic_rag_cba_load.sh`
- `policies/agentic_rag_policies_crawl.sh` and `agentic_rag_policies_load.sh`

Each script accepts an optional base URL (default `http://localhost:8000`). For routine deployments, prefer `AGENTIC_KB_DEPLOY_ON_STARTUP=true` so crawl, load, and verification run automatically on boot.

Make sure to set these environment variables before running the application. You can set them in a `.env` file or as system environment variables.

### RAG Performance Reporting

The standard upload/query routes now emit one structured log line per request with the prefix `RAG_PERF`.

Covered routes:

- `/embed`
- `/embed-upload`
- `/local/embed`
- `/query`
- `/query_multiple`

For uploads, the JSON response also includes a `performance` field with the same structured timing payload. Query routes keep their existing response shape and emit metrics through logs only.

Each event includes total latency plus nested stage timings for request handling, file save, file load, document preparation, content safety, vector-store insertion, query embedding, vector search, authorization, and batch insert work when batching is enabled.

To convert one or more application logs into a static HTML report:

```bash
python scripts/generate_rag_perf_report.py path/to/app.log -o rag_perf_report.html
```

The generated report highlights average and p95 latency, cumulative stage share, slowest requests, and timings grouped by operation and file extension so you can focus optimization work on the real bottlenecks in the standard user-upload RAG flow.

### Embedding Batch Processing

For large files, you can enable batched embedding processing to reduce memory consumption. This is particularly useful in memory-constrained environments like Kubernetes pods with memory limits.

#### Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `EMBEDDING_BATCH_SIZE` | `0` | Number of document chunks to process per batch. `0` disables batching (original behavior). |
| `EMBEDDING_MAX_QUEUE_SIZE` | `3` | Compatibility setting retained from the previous async queue implementation. Standard uploads now prepare, embed, and insert one batch at a time. |

#### Recommended Settings

For `text-embedding-3-small` model:
- `EMBEDDING_BATCH_SIZE=750` - Good balance of throughput and memory

For memory-constrained environments (< 2GB RAM):
- `EMBEDDING_BATCH_SIZE=100-250`

For large files with `PRESIDIO_ANONYMIZE_ENABLED=true`:
- `EMBEDDING_BATCH_SIZE=100-250` - Keeps Presidio redaction, text splitting, embedding, and insertion bounded by smaller prepared batches

For high-throughput environments:
- `EMBEDDING_BATCH_SIZE=1000-2000`

#### Behavior

When `EMBEDDING_BATCH_SIZE > 0`:
- Text is cleaned, split, redacted, embedded, and inserted in batches of the specified size
- Each batch is embedded and inserted before the next batch starts
- On failure, the whole file is rolled back by `file_id`
- Prepared chunk memory is bounded by `EMBEDDING_BATCH_SIZE`

When `EMBEDDING_BATCH_SIZE = 0` (default):
- All documents are processed at once (original behavior)
- Better for small files or memory-rich environments

### Use Atlas MongoDB as Vector Database

Instead of using the default pgvector, we could use [Atlas MongoDB](https://www.mongodb.com/products/platform/atlas-vector-search) as the vector database. To do so, set the following environment variables

```env
VECTOR_DB_TYPE=atlas-mongo
ATLAS_MONGO_DB_URI=<mongodb+srv://...>
COLLECTION_NAME=<vector collection>
ATLAS_SEARCH_INDEX=<vector search index>
```

The `ATLAS_MONGO_DB_URI` could be the same or different from what is used by LibreChat. Even if it is the same, the `$COLLECTION_NAME` collection needs to be a completely new one, separate from all collections used by LibreChat. In addition,  create a vector search index for collection above (remember to assign `$ATLAS_SEARCH_INDEX`) with the following json:

```json
{
  "fields": [
    {
      "numDimensions": 1536,
      "path": "embedding",
      "similarity": "cosine",
      "type": "vector"
    },
    {
      "path": "file_id",
      "type": "filter"
    }
  ]
}
```

Follow one of the [four documented methods](https://www.mongodb.com/docs/atlas/atlas-vector-search/create-index/#procedure) to create the vector index.

#### Create a `file_id` Index (recommended)

We recommend creating a standard MongoDB index on `file_id` to keep lookups fast. After creating the collection, run the following once (via Atlas UI, Compass, or `mongosh`):

```javascript
db.getCollection("<COLLECTION_NAME>").createIndex({ file_id: 1 })
```

Replace `<COLLECTION_NAME>` with the same collection used by the RAG API. This ensures lookups remain fast even as the number of embedded documents grows.


### Proxy Configuration

When using the RAG API with LibreChat and you need to configure proxy settings, you can set the `HTTP_PROXY` and `HTTPS_PROXY` environment variables in the [`docker-compose.override.yml`](https://www.librechat.ai/docs/configuration/docker_override) file (from the LibreChat repository):

```yaml
rag_api:
    environment:
        - HTTP_PROXY=<your-proxy>
        - HTTPS_PROXY=<your-proxy>
```

This configuration will ensure that all HTTP/HTTPS requests from the RAG API container are routed through your specified proxy server.


### Cloud Installation Settings:

#### AWS:
Make sure your RDS Postgres instance adheres to this requirement:

`The pgvector extension version 0.5.0 is available on database instances in Amazon RDS running PostgreSQL 15.4-R2 and higher, 14.9-R2 and higher, 13.12-R2 and higher, and 12.16-R2 and higher in all applicable AWS Regions, including the AWS GovCloud (US) Regions.`

In order to setup RDS Postgres with RAG API, you can follow these steps:

* Create a RDS Instance/Cluster using the provided [AWS Documentation](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_CreateDBInstance.html).
* Login to the RDS Cluster using the Endpoint connection string from the RDS Console or from your IaC Solution output.
* The login is via the *Master User*.
* Create a dedicated database for rag_api:
``` create database rag_api;```.
* Create a dedicated user\role for that database:
``` create role rag;```

* Switch to the database you just created: ```\c rag_api```
* Enable the Vector extension: ```create extension vector;```
* Use the documentation provided above to set up the connection string to the RDS Postgres Instance\Cluster.

Notes:
  * Even though you're logging with a Master user, it doesn't have all the super user privileges, that's why we cannot use the command: ```create role x with superuser;```
  * If you do not enable the extension, rag_api service will throw an error that it cannot create the extension due to the note above.

### Dev notes:

#### Running Tests

##### Prerequisites

Install test dependencies:

```bash
pip install -r test_requirements.txt
```

##### Running All Tests

```bash
# Run all tests
pytest

# Run with verbose output
pytest -v

# Run with coverage (if pytest-cov is installed)
pytest --cov=app
```

##### Running Specific Test Files

```bash
# Run batch processing unit tests
pytest tests/test_batch_processing.py -v

# Run batch processing integration tests (memory optimization tests)
pytest tests/test_batch_processing_integration.py -v

# Run main API tests
pytest tests/test_main.py -v
```

##### Running Tests by Category

```bash
# Run only integration tests (marked with @pytest.mark.integration)
pytest -m integration -v

# Skip integration tests
pytest -m "not integration" -v

# Run only async tests
pytest -k "async" -v
```

##### Test Categories

| Test File | Description |
|-----------|-------------|
| `test_batch_processing.py` | Unit tests for batch processing functions |
| `test_batch_processing_integration.py` | Memory optimization and integration tests |
| `test_main.py` | API endpoint tests |
| `test_config.py` | Configuration tests |
| `test_middleware.py` | Middleware tests |
| `test_models.py` | Model tests |

##### Memory Optimization Tests

The `test_batch_processing_integration.py` file includes tests that verify the memory optimization behavior:

- **`test_memory_bounded_by_batch_size`**: Verifies that the number of documents in memory at any time is bounded by `EMBEDDING_BATCH_SIZE`
- **`test_memory_tracking_with_tracemalloc`**: Uses Python's `tracemalloc` to monitor memory usage during batch processing
- **`test_sync_memory_bounded_by_batch_size`**: Same verification for the synchronous code path

Run memory tests specifically:

```bash
pytest tests/test_batch_processing_integration.py::TestMemoryOptimization -v
pytest tests/test_batch_processing_integration.py::TestSyncBatchedMemory -v
```

#### Installing pre-commit formatter

Run the following commands to install pre-commit formatter, which uses [black](https://github.com/psf/black) code formatter:

```bash
pip install pre-commit
pre-commit install
```

