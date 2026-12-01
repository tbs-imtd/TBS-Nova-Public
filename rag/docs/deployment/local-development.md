# Local Development

This guide covers setting up the Agentic RAG API for local development.

## Prerequisites

- Python 3.12
- Docker (for PostgreSQL/pgvector)
- Git LFS (for embedding model assets — verified by `scripts/verify_lfs_assets.py`)

## Setup steps

### 1. Clone and configure

```bash
git clone <repository-url>
cd rag
```

Create a `.env` file with required variables. At minimum:

```bash
RAG_OPENAI_API_KEY=sk-...
DB_HOST=localhost
DB_PORT=5433
CONTENT_SAFETY_ENABLED=false   # disable if no Azure Content Safety resource
```

See [Environment variables](../configuration/environment-variables.md) for the full list.

### 2. Start PostgreSQL with pgvector

```bash
docker compose -f db-compose.yaml up -d
```

This starts `ankane/pgvector:latest` on port **5433** (mapped from container port 5432) with:
- Database: `mydatabase`
- User: `myuser`
- Password: `mypassword`

### 3. Create virtual environment and install dependencies

```bash
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

For a lighter install without HuggingFace sentence-transformers:

```bash
pip install -r requirements.lite.txt
```

### 4. Run the API

```bash
uvicorn main:app --reload
```

The API is available at `http://localhost:8000`.

- Swagger UI: `http://localhost:8000/docs`
- Health check: `http://localhost:8000/health`

### 5. Verify

```bash
curl http://localhost:8000/health
```

## Dev container

A VS Code dev container is configured in `.devcontainer/devcontainer.json`. It exposes port 8000 and includes the development environment.

## Running tests

```bash
pip install -r test_requirements.txt
pytest
```

With verbose output:

```bash
pytest -v
```

Run specific test categories:

```bash
# Integration tests only
pytest -m integration -v

# Skip integration tests
pytest -m "not integration" -v

# Memory optimization tests
pytest tests/test_batch_processing_integration.py::TestMemoryOptimization -v
```

## Pre-commit hooks

```bash
pip install pre-commit
pre-commit install
```

Uses [black](https://github.com/psf/black) for code formatting.

## Agentic RAG local setup

To use agentic endpoints locally, configure Azure OpenAI credentials:

```bash
RAG_AZURE_OPENAI_ENDPOINT=https://YOUR_RESOURCE.openai.azure.com
RAG_AZURE_OPENAI_API_KEY=<key>
RAG_AZURE_OPENAI_API_VERSION=2024-10-21
AGT_RAG_MODEL_NAME_DEFAULT=azure/gpt-5.1
```

Then either:

**Option A** — Automated startup deploy:

```bash
AGENTIC_KB_DEPLOY_ON_STARTUP=true uvicorn main:app
```

**Option B** — Manual scripts:

```bash
# Crawl collective agreements
bash utils/agentic_KBs/collective_agreements/agentic_rag_cba_crawl.sh

# Build index
bash utils/agentic_KBs/collective_agreements/agentic_rag_cba_load.sh

# Test query
bash utils/agentic_KBs/collective_agreements/test_agentic_rag_cba_query.sh
```

## Clean reinstall

```bash
rm -rf venv
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt
```

## Local database connection

When running the API outside Docker but the database inside Docker:

| Variable | Value |
|----------|-------|
| `DB_HOST` | `localhost` |
| `DB_PORT` | `5433` |
| `POSTGRES_DB` | `mydatabase` |
| `POSTGRES_USER` | `myuser` |
| `POSTGRES_PASSWORD` | `mypassword` |

## Debug mode

Enable verbose logging and PostgreSQL debug routes:

```bash
DEBUG_RAG_API=true uvicorn main:app --reload
```

This exposes `/db/tables`, `/records`, and other introspection endpoints.

## VS Code launch configuration

A launch configuration is available in `.vscode/launch.json` for debugging with the Python extension.
