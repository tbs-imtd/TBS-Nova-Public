# Module Dependencies

This page maps the codebase structure and how modules relate to each other.

![Module dependencies](../diagrams/module-dependencies.png)

> Editable source: [`module-dependencies.drawio`](../diagrams/module-dependencies.drawio)

## Directory structure

```
agentic_rag_api/
├── main.py                          # Application entry point
├── requirements.txt                 # Full dependencies
├── requirements.lite.txt            # Lite (no sentence-transformers)
├── test_requirements.txt            # Test dependencies
├── Dockerfile / Dockerfile.lite     # Container builds
├── docker-compose.yaml              # DB + API
├── db-compose.yaml                  # DB only
├── api-compose.yaml                 # API only
│
├── app/
│   ├── config.py                    # Central configuration
│   ├── constants.py                 # Error messages
│   ├── middleware.py                # JWT auth
│   ├── models.py                    # Pydantic request/response models
│   ├── routes/
│   │   ├── document_routes.py       # Standard RAG API (~2300 lines)
│   │   ├── agentic_routes.py        # Agentic RAG API
│   │   └── pgvector_routes.py       # Debug DB routes
│   ├── services/
│   │   ├── database.py              # asyncpg connection pool
│   │   ├── mongo_client.py          # Mongo health check
│   │   └── vector_store/
│   │       ├── factory.py           # Vector store factory
│   │       ├── async_pg_vector.py   # Async pgvector
│   │       ├── extended_pg_vector.py
│   │       └── atlas_mongo_vector.py
│   ├── agentic/
│   │   ├── rag.py                   # DSPy RAG pipeline
│   │   ├── rag_loader.py            # Chroma index builder
│   │   ├── rag_query.py
│   │   ├── kb_crawler.py            # Web crawler for gov KBs
│   │   ├── lm_config.py             # LiteLLM/Azure LM setup
│   │   ├── chroma_embeddings.py
│   │   └── corpus_metadata_query.py # Metadata-only Q&A
│   ├── utils/
│   │   ├── document_loader.py       # Multi-format file loading
│   │   ├── pii_presidio.py          # PII redaction
│   │   ├── content_safety.py        # Azure content safety
│   │   ├── rag_perf.py              # Performance tracing
│   │   ├── rag_perf_report.py
│   │   ├── health.py
│   │   ├── lang_detect.py
│   │   ├── upload_rag_warmup.py
│   │   ├── agentic_kb_startup_deploy.py
│   │   └── tbs_policy_crawl.py
│   └── preprocessor/
│       └── crawler_extract_list.py
│
├── tests/                           # pytest suite
├── scripts/
│   ├── generate_rag_perf_report.py
│   ├── benchmark_ingest.py
│   ├── normalize_pgvector_dimensions.py
│   └── verify_lfs_assets.py
├── utils/
│   ├── agentic_KBs/                 # Manual KB deploy shell scripts
│   ├── legacy_kb_import/
│   └── docker/
├── embedding_models/                # Bundled HuggingFace model
├── .github/workflows/               # GitHub Actions
└── .devcontainer/                   # VS Code dev container
```

## Module dependency graph

### Entry layer

| Module | Depends on | Role |
|--------|------------|------|
| `main.py` | `config`, `middleware`, all route modules, `database`, `agentic_kb_startup_deploy`, `upload_rag_warmup` | App bootstrap, lifespan, route registration |

### Configuration layer

| Module | Depends on | Role |
|--------|------------|------|
| `app/config.py` | `vector_store.factory`, env vars | Embeddings init, vector store init, all config constants |
| `app/models.py` | pydantic | Request/response schemas |
| `app/constants.py` | — | Shared error messages |

### Route layer

| Module | Depends on | Role |
|--------|------------|------|
| `document_routes.py` | `config`, `models`, `document_loader`, `pii_presidio`, `content_safety`, `vector_store`, `rag_perf` | Standard RAG endpoints |
| `agentic_routes.py` | `config`, `kb_crawler`, `rag`, `rag_loader` | Agentic crawl/index/query |
| `pgvector_routes.py` | `database`, `config` | Debug DB introspection (requires `DEBUG_RAG_API=true`) |

### Service layer

| Module | Depends on | Role |
|--------|------------|------|
| `database.py` | asyncpg, `config` | Connection pool, index management |
| `vector_store/factory.py` | pgvector + mongo implementations | Returns correct vector store adapter |
| `vector_store/async_pg_vector.py` | asyncpg, langchain | Async pgvector operations |
| `vector_store/atlas_mongo_vector.py` | pymongo, langchain | Atlas MongoDB vector search |

### Agentic layer

| Module | Depends on | Role |
|--------|------------|------|
| `rag.py` | dspy, `lm_config`, chroma retriever | DSPy RAG pipeline |
| `rag_loader.py` | chromadb, `chroma_embeddings` | Index builder |
| `kb_crawler.py` | trafilatura, beautifulsoup | Web scraping |
| `lm_config.py` | litellm, `config` | LLM provider setup |
| `corpus_metadata_query.py` | — | Metadata-only answers |

### Utility layer

| Module | Depends on | Role |
|--------|------------|------|
| `document_loader.py` | unstructured, PyMuPDF, pypandoc, OCR providers | Multi-format text extraction |
| `pii_presidio.py` | presidio, spaCy | PII detection and anonymization |
| `content_safety.py` | Azure REST API | Content safety screening |
| `rag_perf.py` | — | Structured performance tracing |
| `health.py` | `database`, `mongo_client` | Health check logic |
| `agentic_kb_startup_deploy.py` | crawler, loader, rag | Startup KB deploy orchestration |

### Middleware

| Module | Depends on | Role |
|--------|------------|------|
| `middleware.py` | PyJWT, `config` | Bearer token verification |

## Key patterns

1. **Factory pattern** — `vector_store/factory.py` selects pgvector or Atlas MongoDB based on `VECTOR_DB_TYPE`.
2. **Thread pool offloading** — CPU-bound work (OCR, embedding, crawling) runs via `run_in_executor` on dedicated thread pools.
3. **Scoped settings** — Agentic RAG uses `run_rag_with_scoped_settings` to configure DSPy per request without global state leaks.
4. **Fail-closed safety** — Presidio and Content Safety raise on failure when enabled, never silently skip.
5. **Performance instrumentation** — `RAGPerformanceTrace` context manager wraps upload/query stages with structured timing.

## Test coverage

| Test file | Coverage area |
|-----------|---------------|
| `test_main.py` | API endpoints |
| `test_config.py` | Configuration |
| `test_middleware.py` | JWT auth |
| `test_models.py` | Pydantic models |
| `test_batch_processing.py` | Batch embedding unit tests |
| `test_batch_processing_integration.py` | Memory optimization |
| `test_pii_presidio.py` | PII redaction |
| `test_content_safety.py` | Content safety |
| `test_agentic_kb_startup_deploy.py` | KB startup deploy |
| `tests/agentic/` | Agentic RAG validation |
