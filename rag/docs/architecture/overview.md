# Architecture Overview

## Purpose

The Agentic RAG API provides two complementary retrieval systems:

1. **Standard RAG** — ID-based document embedding and similarity search keyed by `file_id`. Designed for integration with LibreChat and any application that needs per-file vector storage.
2. **Agentic RAG** — A DSPy-powered question-answering pipeline over pre-crawled Canadian government knowledge bases (collective agreements and Treasury Board Secretariat policies).

![System architecture](../diagrams/arch-overview.png)

> Editable source: [`arch-overview.drawio`](../diagrams/arch-overview.drawio)

## High-level architecture

```
Client (LibreChat / custom app)
        │
        ▼
   FastAPI (main.py)
        │
   ┌────┴────┬──────────────┐
   ▼         ▼              ▼
 JWT     document_routes  agentic_routes
         (standard RAG)    (agentic RAG)
   │         │              │
   │    Document pipeline   KB crawler + DSPy
   │    Presidio + Safety   ChromaDB indexes
   │         │              │
   └────┬────┴──────────────┘
        ▼
   Embeddings (LangChain)
        │
   ┌────┴────┐
   ▼         ▼
pgvector   ChromaDB
(Postgres) (filesystem)
```

## Key design principles

| Principle | Description |
|-----------|-------------|
| **ID-based retrieval** | Every embedded document is tagged with a `file_id` in metadata, enabling targeted queries per file or file set. |
| **Dual vector stores** | Standard RAG uses PostgreSQL/pgvector (or Atlas MongoDB). Agentic RAG uses local ChromaDB under `data-kb/`. These are independent. |
| **Fail-closed safety** | When Presidio or Azure Content Safety is enabled, failures reject uploads rather than silently skipping checks. |
| **Async-first** | CPU-heavy work (OCR, embedding, crawling) runs in thread pools; pgvector operations are async via asyncpg. |
| **Pluggable providers** | Embeddings, OCR, vector DB, and LLM backends are selected via environment variables. |

## Technology stack

| Layer | Technology |
|-------|------------|
| Web framework | FastAPI 0.125, Uvicorn, Starlette |
| Standard RAG | LangChain 1.2, langchain-openai/aws/huggingface/ollama/google |
| Agentic RAG | DSPy 3.1, LiteLLM 1.88, ChromaDB 1.5 |
| Vector databases | pgvector 0.2.5 + asyncpg; optional MongoDB Atlas Vector Search |
| Document parsing | unstructured, PyMuPDF, pypandoc, python-pptx, extract-msg |
| OCR | RapidOCR (local); Azure Document Intelligence (optional) |
| Privacy | Microsoft Presidio + spaCy (EN/FR) |
| Content safety | Azure AI Content Safety |
| Auth | PyJWT (HS256 Bearer tokens) |
| Testing | pytest, pytest-asyncio |
| CI/CD | GitHub Actions |
| Containers | Docker (Python 3.12 base from `registry.example.com`) |

## Application entry point

`main.py` bootstraps the FastAPI application with:

- **Lifespan hooks** — thread pool creation, optional agentic KB deploy, pipeline prewarm, database index creation
- **CORS middleware** — cross-origin support for web clients
- **JWT security middleware** — optional Bearer token verification
- **Route registration** — `document_routes`, `agentic_routes`, and conditional `pgvector_routes` (debug only)

## Startup sequence

When the server starts (`AGENTIC_KB_DEPLOY_ON_STARTUP=false`, default):

1. Create RAG and OCR thread pools
2. Optionally flush DSPy cache (`AGT_RAG_FLUSH_DSPY_CACHE_ON_STARTUP`)
3. Optionally prewarm standard upload pipeline (langid, Presidio) (`RAG_PREWARM_STANDARD_UPLOAD_PIPELINE_ON_STARTUP`)
4. Initialize PostgreSQL connection pool and ensure vector indexes
5. Begin serving traffic on `RAG_HOST:RAG_PORT` (default `0.0.0.0:8000`)

When `AGENTIC_KB_DEPLOY_ON_STARTUP=true`, step 3 is replaced by a blocking crawl → index → verify sequence for all agentic knowledge bases before traffic is accepted.

## Related documentation

- [Standard RAG](standard-rag.md)
- [Agentic RAG](agentic-rag.md)
- [Module dependencies](modules.md)
- [Deployment topology](../deployment/docker.md)
