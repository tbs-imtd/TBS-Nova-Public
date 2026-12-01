# Docker Deployment

The project provides multiple Docker Compose configurations for different deployment scenarios.

## Compose files

| File | Services | Use case |
|------|----------|----------|
| `docker-compose.yaml` | `db` + `fastapi` | Full local stack |
| `db-compose.yaml` | `db` only | Database for local API development |
| `api-compose.yaml` | `fastapi` only | API container with external database |
| `db-compose-local.yaml` | `db` (local variant) | Alternative local DB config |

## Full stack

```bash
docker compose up
```

Starts:
- **db** — `ankane/pgvector:latest` on port `5433:5432`
- **fastapi** — API on port `8000:8000`

The API container reads configuration from `.env` and connects to the `db` service via `DB_HOST=db`.

### docker-compose.yaml services

```yaml
services:
  db:
    image: ankane/pgvector:latest
    ports: ["5433:5432"]
    environment:
      POSTGRES_DB: mydatabase
      POSTGRES_USER: myuser
      POSTGRES_PASSWORD: mypassword

  fastapi:
    build: .
    ports: ["8000:8000"]
    environment:
      - DB_HOST=db
      - DB_PORT=5432
    volumes:
      - ./uploads:/app/uploads
    env_file: .env
```

## Database only

```bash
docker compose -f db-compose.yaml up -d
```

Run the API locally with `DB_HOST=localhost` and `DB_PORT=5433`.

## API only

```bash
docker compose -f api-compose.yaml up
```

For deployments where PostgreSQL is hosted externally (RDS, Azure Database, etc.).

## Dockerfile

The production Dockerfile (`Dockerfile`):

- **Base image**: `python:3.12`
- **System packages**: pandoc, netcat, libgl1 (for OCR)
- **NLTK data**: Pre-downloaded to avoid runtime downloads
- **Workers**: `UVICORN_WORKERS=2` (configurable)
- **Thread pools**: `RAG_THREAD_POOL_SIZE=2`, `OCR_THREAD_POOL_SIZE=2`
- **LFS verification**: Runs `scripts/verify_lfs_assets.py` at build time
- **Entrypoint**: `uvicorn main:app --host 0.0.0.0 --port ${RAG_PORT:-8000} --workers ${UVICORN_WORKERS}`

A lite variant (`Dockerfile.lite`) excludes sentence-transformers for smaller images.

### Build

```bash
docker compose build

# Force clean rebuild
docker compose build --no-cache
```

### Build scripts

Helper scripts in `utils/docker/`:

- `docker-build.sh` — Build the container image
- `docker-push.sh` — Push to registry

## Volumes

| Volume / mount | Purpose |
|----------------|---------|
| `pgdata2` | Persistent PostgreSQL data |
| `./uploads:/app/uploads` | Uploaded file storage (`RAG_UPLOAD_DIR`) |
| `data-kb/` (runtime) | Agentic KB markdown and Chroma indexes |

## Resource limits

The default compose file limits the API container to 2 CPUs:

```yaml
deploy:
  resources:
    limits:
      cpus: "2"
```

## Proxy configuration

For LibreChat deployments behind a corporate proxy, create `docker-compose.override.yml`:

```yaml
services:
  fastapi:
    environment:
      - HTTP_PROXY=<your-proxy>
      - HTTPS_PROXY=<your-proxy>
```

An example is provided in `docker-compose.override.yml.example`.

## Environment file

All compose configurations load `.env` for API configuration. Required variables depend on your deployment — see [Environment variables](../configuration/environment-variables.md).

## Health checks

After starting containers:

```bash
curl http://localhost:8000/health
```

## Stopping and cleanup

```bash
# Stop services
docker compose down

# Stop and remove volumes (deletes database data)
docker compose down -v
```
