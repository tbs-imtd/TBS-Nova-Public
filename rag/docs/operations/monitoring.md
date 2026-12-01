# Monitoring and Performance

## Health checks

### `GET /health`

The health endpoint verifies database connectivity and returns service status. Use this for:

- Load balancer health probes
- Kubernetes liveness/readiness checks
- Monitoring dashboards

No authentication is required.

```bash
curl http://localhost:8000/health
```

The health check logic is in `app/utils/health.py` and tests the configured vector database backend (PostgreSQL or MongoDB).

## RAG performance tracing

Standard upload and query routes emit structured log lines with the prefix `RAG_PERF`.

### Covered routes

- `/embed`
- `/embed-upload`
- `/local/embed`
- `/query`
- `/query_multiple`

### What's measured

Each event includes:

- **Total latency** — end-to-end request time
- **Stage timings** — nested breakdowns for:
  - Request handling
  - File save
  - File load
  - Document preparation
  - Content safety screening
  - Vector store insertion
  - Query embedding
  - Vector search
  - Authorization
  - Batch insert (when batching is enabled)

### Upload response

Upload routes include a `performance` field in the JSON response with the same structured timing payload.

### Query routes

Query routes keep their existing response shape; performance data is emitted through logs only.

## Performance reports

Convert application logs into an HTML performance report:

```bash
python scripts/generate_rag_perf_report.py path/to/app.log -o rag_perf_report.html
```

The report highlights:

- Average and p95 latency
- Cumulative stage share (which stages consume the most time)
- Slowest requests
- Timings grouped by operation and file extension

This helps identify bottlenecks in the standard upload/query flow.

## Structured logging

Set `CONSOLE_JSON=true` to emit JSON-formatted log lines suitable for cloud logging aggregations (Azure Monitor, CloudWatch, etc.).

## Debug logging

When `DEBUG_RAG_API=true`:

- Verbose server console output
- PostgreSQL debug routes enabled (`/db/tables`, `/records`, etc.)
- `DEBUG_PGVECTOR_QUERIES=true` adds detailed pgvector query logging

Control third-party library noise with `RAG_DEPENDENCY_LOG_LEVEL` (default `WARNING`).

## Benchmarking

A benchmark script is available for ingestion performance testing:

```bash
python scripts/benchmark_ingest.py
```

## Key metrics to monitor

| Metric | Source | Alert threshold guidance |
|--------|--------|--------------------------|
| Health check status | `GET /health` | Any non-200 response |
| Upload latency (p95) | `RAG_PERF` logs | Depends on file size; investigate stages |
| Query latency (p95) | `RAG_PERF` logs | Typically < 2s for small corpora |
| Embedding failures | Application error logs | Any increase |
| Presidio init failures | Startup logs | Blocks uploads when enabled |
| Content Safety failures | Upload error responses | May indicate service outage |
| Database connection pool | Application logs | Connection timeout errors |
| Memory usage | Container metrics | Spike during large uploads without batching |
| Agentic KB deploy duration | Startup logs | Long deploy times on boot |

## Startup events

Monitor these startup log messages:

| Event | Meaning |
|-------|---------|
| `Agentic KB startup deploy completed` | KB crawl/index succeeded |
| `Agentic KB startup deploy failed` | Startup blocked (when `AGENTIC_KB_DEPLOY_ON_STARTUP=true`) |
| `Flushed DSPy LLM cache on startup` | DSPy cache cleared |
| `JWT_SECRET not found` | Auth disabled (warning) |
| Vector index creation | Database indexes ensured |

## Container monitoring

In Docker/Kubernetes deployments, monitor:

- CPU usage (embedding and OCR are CPU-intensive)
- Memory usage (use `EMBEDDING_BATCH_SIZE` to control peaks)
- Disk usage (`uploads/`, `data-kb/`, ChromaDB indexes)
- Network latency to embedding APIs and Azure services
