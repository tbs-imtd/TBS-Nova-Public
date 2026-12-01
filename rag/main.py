# main.py
import asyncio
import os
import uvicorn
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager
from concurrent.futures import ThreadPoolExecutor

from starlette.responses import JSONResponse

from app.config import (
    VectorDBType,
    debug_mode,
    RAG_HOST,
    RAG_PORT,
    CHUNK_SIZE,
    CHUNK_OVERLAP,
    PDF_EXTRACT_IMAGES,
    VECTOR_DB_TYPE,
    LogMiddleware,
    logger,
    AGENTIC_KB_DEPLOY_ON_STARTUP,
    AGT_RAG_FLUSH_DSPY_CACHE_ON_STARTUP,
    OCR_THREAD_POOL_SIZE,
    RAG_PREWARM_STANDARD_UPLOAD_PIPELINE_ON_STARTUP,
)
from app.middleware import security_middleware
from app.routes import document_routes, pgvector_routes, agentic_routes
from app.services.database import PSQLDatabase, ensure_vector_indexes
from app.utils.document_loader import PDF_LOADER_IMPLEMENTATION
from app.utils.agentic_kb_startup_deploy import (
    AgenticKbStartupDeployError,
    run_agentic_kb_startup_deploy,
)
from app.utils.upload_rag_warmup import warm_standard_upload_rag_document_pipeline


def _flush_dspy_cache_on_startup():
    """Flush DSPy LLM cache (memory + disk) when AGT_RAG_FLUSH_DSPY_CACHE_ON_STARTUP=true."""
    if not AGT_RAG_FLUSH_DSPY_CACHE_ON_STARTUP:
        return
    try:
        import dspy

        cache = dspy.cache
        cache.reset_memory_cache()
        disk = getattr(cache, "disk_cache", None)
        if disk is not None and hasattr(disk, "clear"):
            disk.clear()
        logger.info(
            "Flushed DSPy LLM cache on startup (AGT_RAG_FLUSH_DSPY_CACHE_ON_STARTUP=true)"
        )
    except Exception as e:
        logger.warning("Failed to flush DSPy cache on startup: %s", e)


async def _deploy_agentic_kbs_on_startup(executor):
    """Crawl, index, and verify agentic KBs before serving traffic."""
    if not AGENTIC_KB_DEPLOY_ON_STARTUP:
        return
    try:
        loop = asyncio.get_running_loop()
        summary = await loop.run_in_executor(executor, run_agentic_kb_startup_deploy)
        logger.info(
            "Agentic KB startup deploy completed (duration_s=%s, knowledge_bases=%s)",
            summary.get("duration_s"),
            list((summary.get("knowledge_bases") or {}).keys()),
        )
    except AgenticKbStartupDeployError:
        logger.exception("Agentic KB startup deploy failed")
        raise
    except Exception as e:
        logger.exception("Unexpected agentic KB startup deploy failure")
        raise AgenticKbStartupDeployError(
            f"Unexpected agentic KB startup deploy failure: {e}"
        ) from e


async def _prewarm_standard_upload_pipeline_on_startup(executor):
    """Warm standard upload document-processing dependencies before serving traffic."""
    if not RAG_PREWARM_STANDARD_UPLOAD_PIPELINE_ON_STARTUP:
        return
    try:
        loop = asyncio.get_running_loop()
        metrics = await loop.run_in_executor(
            executor, warm_standard_upload_rag_document_pipeline
        )
        logger.info(
            "Pre-warmed standard upload RAG pipeline on startup "
            "(langid=%s, langid_ms=%.3f, presidio_warmed=%s, presidio_ms=%.3f, total_ms=%.3f)",
            metrics["langid_language"],
            metrics["langid_ms"],
            metrics["presidio_warmed"],
            metrics["presidio_ms"],
            metrics["total_ms"],
        )
    except Exception as e:
        logger.warning(
            "Failed to pre-warm standard upload RAG pipeline on startup: %s", e
        )


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Startup logic goes here
    _flush_dspy_cache_on_startup()

    # Create bounded thread pool executor based on CPU cores
    max_workers = min(
        int(os.getenv("RAG_THREAD_POOL_SIZE", str(os.cpu_count()))), 8
    )  # Cap at 8
    app.state.thread_pool = ThreadPoolExecutor(
        max_workers=max_workers, thread_name_prefix="rag-worker"
    )
    app.state.ocr_thread_pool = ThreadPoolExecutor(
        max_workers=OCR_THREAD_POOL_SIZE, thread_name_prefix="rag-ocr-worker"
    )
    logger.info(
        f"Initialized thread pool with {max_workers} workers (CPU cores: {os.cpu_count()})"
    )
    logger.info("Initialized OCR thread pool with %d workers", OCR_THREAD_POOL_SIZE)
    logger.info("PDF loader implementation: %s", PDF_LOADER_IMPLEMENTATION)
    await _prewarm_standard_upload_pipeline_on_startup(app.state.thread_pool)
    await _deploy_agentic_kbs_on_startup(app.state.thread_pool)

    if VECTOR_DB_TYPE == VectorDBType.PGVECTOR:
        await PSQLDatabase.get_pool()  # Initialize the pool
        await ensure_vector_indexes()

    yield

    # Cleanup logic
    logger.info("Shutting down OCR thread pool")
    app.state.ocr_thread_pool.shutdown(wait=True)
    logger.info("OCR thread pool shutdown complete")

    logger.info("Shutting down thread pool")
    app.state.thread_pool.shutdown(wait=True)
    logger.info("Thread pool shutdown complete")


app = FastAPI(lifespan=lifespan, debug=debug_mode)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.add_middleware(LogMiddleware)

app.middleware("http")(security_middleware)

# Set state variables for use in routes
app.state.CHUNK_SIZE = CHUNK_SIZE
app.state.CHUNK_OVERLAP = CHUNK_OVERLAP
app.state.PDF_EXTRACT_IMAGES = PDF_EXTRACT_IMAGES

# Include routers
app.include_router(document_routes.router)
app.include_router(agentic_routes.router)
if debug_mode:
    app.include_router(router=pgvector_routes.router)


@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    body = await request.body()
    logger.debug(f"Validation error occurred")
    logger.debug(f"Raw request body: {body.decode()}")
    logger.debug(f"Validation errors: {exc.errors()}")
    return JSONResponse(
        status_code=422,
        content={
            "detail": exc.errors(),
            "body": body.decode(),
            "message": "Request validation failed",
        },
    )

# BEGIN Temporary fix for SSL verification errors (e.g. behind corporate proxy)
# Set HTTPX_SSL_VERIFY=0 or false to disable SSL verification for httpx clients (e.g. Chroma ONNX download).
import httpx

_ssl_verify_env = os.getenv("HTTPX_SSL_VERIFY", "true").strip().lower()
_httpx_verify = _ssl_verify_env not in ("0", "false", "no")

_original_client_init = httpx.Client.__init__

def _client_init_with_verify_from_env(self, *args, **kwargs):
    kwargs.setdefault("verify", _httpx_verify)
    _original_client_init(self, *args, **kwargs)

httpx.Client.__init__ = _client_init_with_verify_from_env
# END Temporary fix for SSL verification errors


if __name__ == "__main__":
    uvicorn.run(app, host=RAG_HOST, port=RAG_PORT, log_config=None)
