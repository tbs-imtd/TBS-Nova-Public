# Troubleshooting

Common issues and their resolutions.

## Startup failures

### Database connection refused

**Symptom**: API fails to start with PostgreSQL connection errors.

**Causes and fixes**:

| Cause | Fix |
|-------|-----|
| Database not running | Start with `docker compose -f db-compose.yaml up -d` |
| Wrong `DB_HOST` | Use `localhost` for local dev, `db` for Docker compose |
| Wrong `DB_PORT` | Use `5433` for local dev (mapped port), `5432` inside Docker network |
| pgvector extension missing | Run `CREATE EXTENSION vector;` in the database |

### Agentic KB deploy fails on startup

**Symptom**: `Agentic KB startup deploy failed` in logs; API does not serve traffic.

**Fixes**:

1. Verify Azure OpenAI credentials (`RAG_AZURE_OPENAI_*`)
2. Check network access to government websites (crawl phase)
3. Ensure sufficient disk space for `data-kb/`
4. Set `AGENTIC_KB_DEPLOY_ON_STARTUP=false` to skip and deploy manually
5. Check lock file: remove stale `/tmp/agentic_kb_deploy.lock` if a previous deploy crashed

### Presidio initialization failure

**Symptom**: Upload requests fail with Presidio-related errors.

**Fixes**:

1. Ensure spaCy models are installed (EN: `en_core_web_lg`, FR: `fr_core_news_lg`)
2. Verify model paths in `PRESIDIO_SPACY_MODEL_EN` / `PRESIDIO_SPACY_MODEL_FR`
3. Temporarily disable: `PRESIDIO_ANONYMIZE_ENABLED=false`

## Upload issues

### Content Safety rejection

**Symptom**: Upload returns a Content Safety error.

**Fixes**:

1. Verify `CONTENT_SAFETY_ENDPOINT` and `CONTENT_SAFETY_API_KEY` are correct
2. Check Azure Content Safety service health
3. For development: `CONTENT_SAFETY_ENABLED=false`

### Embedding API errors

**Symptom**: 500 errors during `/embed` with OpenAI/Azure errors.

**Fixes**:

| Cause | Fix |
|-------|-----|
| Invalid API key | Check `RAG_OPENAI_API_KEY` or Azure credentials |
| Wrong deployment name | Verify `EMBEDDINGS_MODEL` matches Azure deployment |
| Rate limiting | Reduce `EMBEDDING_BATCH_SIZE` or add retry logic |
| SSL issues | Set `RAG_OPENAI_CA_BUNDLE` or `RAG_OPENAI_DISABLE_SSL_VERIFY=true` (dev only) |
| Proxy required | Set `RAG_OPENAI_PROXY` or `HTTP_PROXY`/`HTTPS_PROXY` |

### Out of memory during upload

**Symptom**: Container killed (OOM) during large file embedding.

**Fixes**:

1. Set `EMBEDDING_BATCH_SIZE=100-250`
2. Reduce `EMBEDDING_MAX_QUEUE_SIZE`
3. Increase container memory limits
4. With Presidio enabled, use smaller batch sizes (100-250)

### OCR failures

**Symptom**: Empty or garbled text from PDF uploads.

**Fixes**:

1. Try `OCR_PROVIDER=azure_document_intelligence` for better OCR quality
2. Verify Azure DI endpoint and credentials
3. For local OCR, ensure `libgl1` is installed (included in Dockerfile)
4. Check `OCR_THREAD_POOL_SIZE` if OCR requests are timing out

## Query issues

### No results returned

**Symptom**: `/query` returns empty array.

**Fixes**:

1. Verify the `file_id` exists: `GET /ids`
2. Check that embedding model matches between upload and query
3. Increase `k` parameter
4. Verify vectors exist: enable `DEBUG_RAG_API=true` and check `/records`

### Slow queries

**Symptom**: High query latency.

**Fixes**:

1. Check `RAG_PERF` logs for bottleneck stage
2. Enable `DEBUG_PGVECTOR_QUERIES=true` to inspect SQL
3. Ensure vector indexes exist (created on startup)
4. For MongoDB: verify vector search index and `file_id` standard index

## Agentic RAG issues

### ChromaDB index not found

**Symptom**: `/agentic/rag-query` fails with index errors.

**Fixes**:

1. Run crawl and load first: see [Agentic RAG](../architecture/agentic-rag.md)
2. Check `data-kb/` directory exists with markdown and Chroma data
3. Verify `docs_dir` in request matches crawled output path

### LLM errors in agentic queries

**Symptom**: DSPy/LiteLLM errors during `/agentic/rag-query`.

**Fixes**:

1. Verify `RAG_AZURE_OPENAI_*` credentials
2. Check `AGT_RAG_MODEL_NAME_DEFAULT` and `AGT_RAG_MODEL_ALIASES`
3. For Foundry v1: ensure `RAG_AZURE_OPENAI_API_VERSION=v1`
4. Clear DSPy cache: `AGT_RAG_FLUSH_DSPY_CACHE_ON_STARTUP=true`

## Authentication issues

### 401 Unauthorized

**Symptom**: All requests return 401.

**Fixes**:

1. Ensure `Authorization: Bearer <token>` header is sent
2. Verify `JWT_SECRET` matches the token issuer (e.g. LibreChat)
3. Check token expiration (`exp` claim)
4. For development: unset `JWT_SECRET` to disable auth

## Docker issues

### Build fails on LFS assets

**Symptom**: `verify_lfs_assets.py` fails during Docker build.

**Fix**: Ensure Git LFS is installed and assets are pulled:

```bash
git lfs pull
```

### Container cannot reach database

**Symptom**: Connection refused from API container to database.

**Fix**: Use `DB_HOST=db` (Docker service name), not `localhost`, when both run in compose.

## Diagnostic commands

```bash
# Check health
curl http://localhost:8000/health

# List embedded file IDs
curl -H "Authorization: Bearer $TOKEN" http://localhost:8000/ids

# Enable debug routes
DEBUG_RAG_API=true uvicorn main:app

# Check database tables (debug mode)
curl http://localhost:8000/db/tables

# Generate performance report
python scripts/generate_rag_perf_report.py app.log -o report.html

# Run tests to verify installation
pytest -v
```

## Getting help

1. Check application logs with `DEBUG_RAG_API=true`
2. Review `RAG_PERF` timing data for performance issues
3. Consult the [API reference](../api/reference.md) for endpoint details
4. Review [environment variables](../configuration/environment-variables.md) for misconfiguration
