"""
Sequential agentic knowledge-base crawl, index, and verification on app startup.

Gated by AGENTIC_KB_DEPLOY_ON_STARTUP. Uses a file lock so only one uvicorn worker
runs deploy; other workers wait and then verify the shared completion state.
"""

from __future__ import annotations

import fcntl
import json
import logging
import os
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.agentic import COLLECTIVE_AGREEMENTS, RAGMode, TBS_POLICIES, KnowledgeBaseName
from app.agentic.kb_crawler import run as kb_crawler_run
from app.agentic.rag import run_rag_with_scoped_settings
from app.agentic.rag_loader import (
    RAG_CORPUS_SUMMARY_FILENAME,
    build_rag_loader,
)
from app.config import AGT_RAG_MODEL_NAME_DEFAULT

logger = logging.getLogger(__name__)

AGENTIC_KB_DEPLOY_LOCK_PATH = os.getenv(
    "AGENTIC_KB_DEPLOY_LOCK_PATH", "/tmp/agentic_kb_deploy.lock"
)
AGENTIC_KB_DEPLOY_STATE_PATH = os.getenv(
    "AGENTIC_KB_DEPLOY_STATE_PATH", "/tmp/agentic_kb_deploy.state.json"
)
AGENTIC_KB_DEPLOY_WORKER_GENERATION = uuid.uuid4().hex


class AgenticKbStartupDeployError(RuntimeError):
    """Raised when startup KB deploy or verification fails."""


@dataclass(frozen=True)
class KbLocaleConfig:
    label: str
    docs_dir: str
    index_url: str
    query_question: str
    query_k: int


@dataclass(frozen=True)
class KbDeployConfig:
    knowledge_base_name: KnowledgeBaseName
    chunk_size: int
    overlap: int
    batch_size: int
    locales: tuple[KbLocaleConfig, ...]


KB_DEPLOY_CONFIGS: tuple[KbDeployConfig, ...] = (
    KbDeployConfig(
        knowledge_base_name=COLLECTIVE_AGREEMENTS,
        chunk_size=3000,
        overlap=500,
        batch_size=3000,
        locales=(
            KbLocaleConfig(
                label="English",
                docs_dir="data-kb/collective-agreements-en",
                index_url=(
                    "https://www.canada.ca/en/treasury-board-secretariat/"
                    "topics/pay/collective-agreements.html"
                ),
                query_question="What is the current annual pay for an IT-03 step 3?",
                query_k=10,
            ),
            KbLocaleConfig(
                label="French",
                docs_dir="data-kb/collective-agreements-fr",
                index_url=(
                    "https://www.canada.ca/fr/secretariat-conseil-tresor/"
                    "sujets/remuneration/conventions-collectives.html"
                ),
                query_question="Quel est le salaire annuel actuel pour un IT-03 échelon 3 ?",
                query_k=10,
            ),
        ),
    ),
    KbDeployConfig(
        knowledge_base_name=TBS_POLICIES,
        chunk_size=2000,
        overlap=200,
        batch_size=5000,
        locales=(
            KbLocaleConfig(
                label="English",
                docs_dir="data-kb/policies-en",
                index_url="https://www.tbs-sct.canada.ca/pol/hierarch-eng.aspx",
                query_question="What is the policy on official languages?",
                query_k=5,
            ),
            KbLocaleConfig(
                label="French",
                docs_dir="data-kb/policies-fr",
                index_url="https://www.tbs-sct.canada.ca/pol/hierarch-fra.aspx",
                query_question="Quelle est la politique sur les langues officielles ?",
                query_k=5,
            ),
        ),
    ),
)


def _chroma_persist_dir(docs_dir: str, knowledge_base_name: KnowledgeBaseName) -> Path:
    chroma_name = knowledge_base_name.replace("-", "_")
    return Path(docs_dir) / f".chroma_{chroma_name}"


def _crawl_output_payload(locale: KbLocaleConfig) -> dict[str, Any]:
    return {
        "overwrite": True,
        "storage": {"enabled": False, "container_name": "kb-data", "container_path": ""},
        "files": {"enabled": True, "local_path": locale.docs_dir},
    }


def _run_crawl(
    kb_config: KbDeployConfig,
    locale: KbLocaleConfig,
) -> dict[str, Any]:
    logger.info(
        "agentic_kb_startup: crawl started kb=%s locale=%s docs_dir=%s",
        kb_config.knowledge_base_name,
        locale.label,
        locale.docs_dir,
    )
    crawler_definition = {
        "description": f"{kb_config.knowledge_base_name} ({locale.label})",
        "index_url": locale.index_url,
    }
    paths, failed_urls = kb_crawler_run(
        knowledge_base_name=kb_config.knowledge_base_name,
        crawler_definition=crawler_definition,
        output=_crawl_output_payload(locale),
    )
    saved_count = len(paths)
    failed_count = len(failed_urls)
    logger.info(
        "agentic_kb_startup: crawl completed kb=%s locale=%s saved=%d failed=%d",
        kb_config.knowledge_base_name,
        locale.label,
        saved_count,
        failed_count,
    )
    if failed_urls:
        logger.warning(
            "agentic_kb_startup: crawl had failed URLs kb=%s locale=%s count=%d sample=%s",
            kb_config.knowledge_base_name,
            locale.label,
            failed_count,
            failed_urls[:5],
        )
    if saved_count == 0:
        raise AgenticKbStartupDeployError(
            f"Crawl saved no documents for {kb_config.knowledge_base_name} ({locale.label})"
        )
    return {
        "saved_count": saved_count,
        "failed_count": failed_count,
        "docs_dir": locale.docs_dir,
    }


def _run_load(kb_config: KbDeployConfig, locale: KbLocaleConfig) -> None:
    docs_dir = locale.docs_dir
    if not Path(docs_dir).exists():
        raise AgenticKbStartupDeployError(
            f"Documents directory not found before load: {docs_dir}"
        )
    logger.info(
        "agentic_kb_startup: load started kb=%s locale=%s docs_dir=%s",
        kb_config.knowledge_base_name,
        locale.label,
        docs_dir,
    )
    build_rag_loader(
        docs_dir,
        knowledge_base_name=kb_config.knowledge_base_name,
        chunk_size=kb_config.chunk_size,
        overlap=kb_config.overlap,
        add_batch_size=kb_config.batch_size,
        lm_model=AGT_RAG_MODEL_NAME_DEFAULT,
    )
    logger.info(
        "agentic_kb_startup: load completed kb=%s locale=%s docs_dir=%s",
        kb_config.knowledge_base_name,
        locale.label,
        docs_dir,
    )


def _verify_structural(
    kb_config: KbDeployConfig,
    locale: KbLocaleConfig,
    crawl_result: dict[str, Any],
) -> dict[str, Any]:
    docs_path = Path(locale.docs_dir)
    md_files = list(docs_path.glob("*.md"))
    if not md_files:
        raise AgenticKbStartupDeployError(
            f"No markdown files found after crawl for {locale.docs_dir}"
        )

    chroma_dir = _chroma_persist_dir(locale.docs_dir, kb_config.knowledge_base_name)
    if not chroma_dir.is_dir():
        raise AgenticKbStartupDeployError(
            f"Chroma persist directory missing after load: {chroma_dir}"
        )

    summary_path = chroma_dir / RAG_CORPUS_SUMMARY_FILENAME
    if not summary_path.is_file():
        raise AgenticKbStartupDeployError(
            f"Corpus summary missing after load: {summary_path}"
        )

    try:
        summary_meta = json.loads(summary_path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise AgenticKbStartupDeployError(
            f"Invalid corpus summary JSON at {summary_path}: {exc}"
        ) from exc

    document_count = summary_meta.get("document_count")
    if not isinstance(document_count, int) or document_count <= 0:
        raise AgenticKbStartupDeployError(
            f"Invalid document_count in corpus summary for {locale.docs_dir}: "
            f"{document_count!r}"
        )

    verification = {
        "markdown_file_count": len(md_files),
        "crawl_saved_count": crawl_result["saved_count"],
        "crawl_failed_count": crawl_result["failed_count"],
        "chroma_dir": str(chroma_dir),
        "document_count": document_count,
        "corpus_summary_llm_ok": summary_meta.get("llm_ok"),
    }
    logger.info(
        "agentic_kb_startup: structural verification passed kb=%s locale=%s %s",
        kb_config.knowledge_base_name,
        locale.label,
        verification,
    )
    return verification


def _verify_query(kb_config: KbDeployConfig, locale: KbLocaleConfig) -> dict[str, Any]:
    logger.info(
        "agentic_kb_startup: query verification started kb=%s locale=%s question=%r",
        kb_config.knowledge_base_name,
        locale.label,
        locale.query_question[:80],
    )
    result = run_rag_with_scoped_settings(
        question=locale.query_question,
        docs_dir=locale.docs_dir,
        knowledge_base_name=kb_config.knowledge_base_name,
        mode=RAGMode.QUERY,
        lm_model=AGT_RAG_MODEL_NAME_DEFAULT,
        k=locale.query_k,
    )
    answer = (getattr(result, "answer", None) or "").strip()
    sources = [s for s in (getattr(result, "sources", None) or []) if s]
    metadata_route = getattr(result, "metadata_query_route", None)

    if not answer:
        raise AgenticKbStartupDeployError(
            f"Query verification returned empty answer for {kb_config.knowledge_base_name} "
            f"({locale.label})"
        )
    if not sources and metadata_route is None:
        raise AgenticKbStartupDeployError(
            f"Query verification returned no sources for {kb_config.knowledge_base_name} "
            f"({locale.label})"
        )

    verification = {
        "answer_length": len(answer),
        "source_count": len(sources),
        "metadata_query_route": metadata_route,
    }
    logger.info(
        "agentic_kb_startup: query verification passed kb=%s locale=%s %s",
        kb_config.knowledge_base_name,
        locale.label,
        verification,
    )
    return verification


def _deploy_single_kb(kb_config: KbDeployConfig) -> dict[str, Any]:
    kb_summary: dict[str, Any] = {
        "knowledge_base_name": kb_config.knowledge_base_name,
        "locales": {},
    }
    crawl_results: dict[str, dict[str, Any]] = {}

    for locale in kb_config.locales:
        crawl_results[locale.docs_dir] = _run_crawl(kb_config, locale)

    for locale in kb_config.locales:
        _run_load(kb_config, locale)

    for locale in kb_config.locales:
        structural = _verify_structural(
            kb_config, locale, crawl_results[locale.docs_dir]
        )
        query = _verify_query(kb_config, locale)
        kb_summary["locales"][locale.docs_dir] = {
            "label": locale.label,
            "structural": structural,
            "query": query,
        }

    logger.info(
        "agentic_kb_startup: knowledge base deploy completed kb=%s locales=%s",
        kb_config.knowledge_base_name,
        list(kb_summary["locales"].keys()),
    )
    return kb_summary


def _write_deploy_state(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def _read_deploy_state(path: Path) -> dict[str, Any] | None:
    if not path.is_file():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError:
        return None


def _run_deploy_locked() -> dict[str, Any]:
    started = time.monotonic()
    results: dict[str, Any] = {"knowledge_bases": {}, "started_at_epoch": time.time()}

    for kb_config in KB_DEPLOY_CONFIGS:
        results["knowledge_bases"][kb_config.knowledge_base_name] = _deploy_single_kb(
            kb_config
        )

    results["duration_s"] = round(time.monotonic() - started, 3)
    results["status"] = "ok"
    logger.info(
        "agentic_kb_startup: all knowledge bases deployed and verified in %.3fs",
        results["duration_s"],
    )
    return results


def run_agentic_kb_startup_deploy() -> dict[str, Any]:
    """
    Run crawl, load, and verification for all configured agentic KBs.

    Uses an exclusive file lock so only one process performs work; other workers
    block until deploy completes and then validate the shared state file.
    """
    lock_path = Path(AGENTIC_KB_DEPLOY_LOCK_PATH)
    state_path = Path(AGENTIC_KB_DEPLOY_STATE_PATH)
    lock_path.parent.mkdir(parents=True, exist_ok=True)

    with lock_path.open("a+", encoding="utf-8") as lock_file:
        fcntl.flock(lock_file.fileno(), fcntl.LOCK_EX)
        try:
            existing = _read_deploy_state(state_path)
            if existing and existing.get("status") == "ok":
                logger.info(
                    "agentic_kb_startup: deploy already completed by another worker "
                    "(duration_s=%s)",
                    existing.get("duration_s"),
                )
                return existing

            if (
                existing
                and existing.get("status") == "error"
                and existing.get("worker_generation")
                == AGENTIC_KB_DEPLOY_WORKER_GENERATION
            ):
                raise AgenticKbStartupDeployError(
                    existing.get("message")
                    or "Previous agentic KB startup deploy failed in this worker"
                )

            if existing and existing.get("status") == "error":
                logger.warning(
                    "agentic_kb_startup: retrying deploy after a failure from a "
                    "previous worker (message=%s)",
                    existing.get("message"),
                )

            try:
                results = _run_deploy_locked()
                _write_deploy_state(state_path, results)
                return results
            except AgenticKbStartupDeployError as exc:
                _write_deploy_state(
                    state_path,
                    {
                        "status": "error",
                        "message": str(exc),
                        "worker_generation": AGENTIC_KB_DEPLOY_WORKER_GENERATION,
                    },
                )
                raise
            except Exception as exc:
                _write_deploy_state(
                    state_path,
                    {
                        "status": "error",
                        "message": str(exc),
                        "worker_generation": AGENTIC_KB_DEPLOY_WORKER_GENERATION,
                    },
                )
                raise AgenticKbStartupDeployError(
                    f"Unexpected agentic KB startup deploy failure: {exc}"
                ) from exc
        finally:
            fcntl.flock(lock_file.fileno(), fcntl.LOCK_UN)
