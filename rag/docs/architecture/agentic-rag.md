# Agentic RAG Architecture

The agentic RAG system provides intelligent question-answering over curated Canadian government knowledge bases. Unlike standard RAG (which stores user uploads), agentic RAG crawls public web sources, indexes them in ChromaDB, and answers questions using a multi-step DSPy pipeline with LiteLLM/Azure OpenAI.

![Agentic RAG flow](../diagrams/agentic-rag-flow.png)

> Editable source: [`agentic-rag-flow.drawio`](../diagrams/agentic-rag-flow.drawio)

## Knowledge bases

| Name | Description | Source |
|------|-------------|--------|
| `collective-agreements` | Federal collective bargaining agreements | Canada.ca |
| `tbs-policies` | Treasury Board Secretariat policy instruments | TBS web pages |

Each knowledge base is crawled in **English and French**, producing markdown files under `data-kb/` (gitignored).

## Three-phase lifecycle

### Phase 1: Crawl (`POST /agentic/crawl-export`)

- **Component**: `app/agentic/kb_crawler.py`
- Scrapes index pages and linked documents from government websites
- Converts HTML to markdown with metadata headers
- Writes output to configurable local path (default under `data-kb/`)
- Optional Azure Blob Storage upload

### Phase 2: Index (`POST /agentic/rag-loader`)

- **Component**: `app/agentic/rag_loader.py`
- Reads crawled markdown from locale directories
- Extracts header metadata (table of contents, document info)
- Chunks text with configurable `chunk_size`, `overlap`, `batch_size`
- Embeds chunks and stores in ChromaDB index per knowledge base
- Generates `corpus_summary.json` for metadata-only queries

### Phase 3: Query (`POST /agentic/rag-query`)

- **Component**: `app/agentic/rag.py`
- Runs the DSPy `CollectionsRAG` pipeline:

```
Question
   │
   ▼
Document Router (DSPy Predict)     ← selects relevant .md file (collective-agreements)
   │
   ▼
TOC Relevance (DSPy Predict)       ← filters table-of-contents entries
   │
   ▼
Retrieve (ChromaDB, top-k)         ← vector similarity search
   │
   ▼
Chain-of-Thought Answer (DSPy)     ← generates answer via LiteLLM/Azure OpenAI
```

For `tbs-policies`, the document router is skipped when there are many source files (>50).

### Metadata-only queries

`corpus_metadata_query.py` handles date/count questions about collective agreements without full RAG retrieval when the question can be answered from corpus summary metadata alone.

## DSPy and LLM configuration

- **LLM backend**: LiteLLM via `app/agentic/lm_config.py`
- **Default model**: `AGT_RAG_MODEL_NAME_DEFAULT` (default: `azure/gpt-5.1`)
- **Model aliases**: `AGT_RAG_MODEL_ALIASES` JSON map for friendly names → LiteLLM provider IDs
- **Azure endpoints**: Supports classic Azure OpenAI and Foundry v1 (`/openai/v1/`) paths
- **Cache**: DSPy LLM cache; optionally flushed on startup via `AGT_RAG_FLUSH_DSPY_CACHE_ON_STARTUP`

## Automated startup deploy

Set `AGENTIC_KB_DEPLOY_ON_STARTUP=true` to run the full pipeline on boot:

1. Crawl each KB (EN + FR)
2. Build Chroma indexes
3. Verify markdown, corpus summary, and smoke `rag-query` per locale

The API blocks traffic until deploy succeeds. Multi-worker deployments use a file lock (`AGENTIC_KB_DEPLOY_LOCK_PATH`) so only one worker runs deploy.

## Manual deploy scripts

For ad hoc testing, shell scripts under `utils/agentic_KBs/`:

```
utils/agentic_KBs/
├── collective_agreements/
│   ├── agentic_rag_cba_crawl.sh
│   ├── agentic_rag_cba_load.sh
│   └── test_agentic_rag_cba_query.sh
└── policies/
    ├── agentic_rag_policies_crawl.sh
    ├── agentic_rag_policies_load.sh
    └── test_agentic_rag_policies_query.sh
```

Each script accepts an optional base URL (default `http://localhost:8000`).

## Storage layout

```
data-kb/
├── collective_agreements/
│   ├── en/          # English markdown + Chroma index
│   └── fr/          # French markdown + Chroma index
└── policies/
    ├── en/
    └── fr/
```

ChromaDB indexes are stored on the local filesystem alongside crawled markdown.

## Privacy and safety (agentic paths)

Agentic routes have separate toggles from standard uploads:

| Variable | Default | Scope |
|----------|---------|-------|
| `AGENTIC_PRESIDIO_ANONYMIZE_ENABLED` | `false` | Indexing (`/agentic/rag-loader`) |
| `AGENTIC_CONTENT_SAFETY_ENABLED` | `false` | Agentic request paths |

## Sequence diagram

![Agentic query sequence](../diagrams/api-sequence-agentic.png)

> Editable source: [`api-sequence-agentic.drawio`](../diagrams/api-sequence-agentic.drawio)

## API endpoints

| Method | Path | Purpose |
|--------|------|---------|
| `POST` | `/agentic/crawl-export` | Crawl KB index page → save markdown |
| `POST` | `/agentic/rag-loader` | Build Chroma index from crawled markdown |
| `POST` | `/agentic/rag-query` | Query with question + KB name + optional model |

See [API reference](../api/reference.md) for request bodies and examples.
