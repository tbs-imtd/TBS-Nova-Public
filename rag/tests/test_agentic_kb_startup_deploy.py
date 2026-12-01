import json
from pathlib import Path

import pytest

from app.utils import agentic_kb_startup_deploy as deploy


@pytest.fixture
def deploy_paths(tmp_path, monkeypatch):
    lock_path = tmp_path / "agentic_kb_deploy.lock"
    state_path = tmp_path / "agentic_kb_deploy.state.json"
    monkeypatch.setattr(deploy, "AGENTIC_KB_DEPLOY_LOCK_PATH", str(lock_path))
    monkeypatch.setattr(deploy, "AGENTIC_KB_DEPLOY_STATE_PATH", str(state_path))
    return lock_path, state_path


def test_agentic_kb_deploy_config_matches_shell_script_paths():
    kb_names = [cfg.knowledge_base_name for cfg in deploy.KB_DEPLOY_CONFIGS]
    assert kb_names == ["collective-agreements", "tbs-policies"]
    cba = deploy.KB_DEPLOY_CONFIGS[0]
    assert cba.locales[0].docs_dir == "data-kb/collective-agreements-en"
    assert cba.locales[1].docs_dir == "data-kb/collective-agreements-fr"
    policies = deploy.KB_DEPLOY_CONFIGS[1]
    assert policies.locales[0].docs_dir == "data-kb/policies-en"
    assert policies.locales[1].docs_dir == "data-kb/policies-fr"


def test_run_deploy_executes_crawl_load_and_verification_in_order(
    deploy_paths, monkeypatch
):
    events: list[str] = []

    def fake_crawl(kb_config, locale):
        events.append(f"crawl:{kb_config.knowledge_base_name}:{locale.label}")
        return {"saved_count": 2, "failed_count": 0, "docs_dir": locale.docs_dir}

    def fake_load(kb_config, locale):
        events.append(f"load:{kb_config.knowledge_base_name}:{locale.label}")

    def fake_structural(kb_config, locale, crawl_result):
        events.append(f"structural:{kb_config.knowledge_base_name}:{locale.label}")
        return {"document_count": 2}

    def fake_query(kb_config, locale):
        events.append(f"query:{kb_config.knowledge_base_name}:{locale.label}")
        return {"answer_length": 10, "source_count": 1}

    monkeypatch.setattr(deploy, "_run_crawl", fake_crawl)
    monkeypatch.setattr(deploy, "_run_load", fake_load)
    monkeypatch.setattr(deploy, "_verify_structural", fake_structural)
    monkeypatch.setattr(deploy, "_verify_query", fake_query)

    result = deploy.run_agentic_kb_startup_deploy()

    assert result["status"] == "ok"
    assert set(result["knowledge_bases"]) == {
        "collective-agreements",
        "tbs-policies",
    }
    assert events == [
        "crawl:collective-agreements:English",
        "crawl:collective-agreements:French",
        "load:collective-agreements:English",
        "load:collective-agreements:French",
        "structural:collective-agreements:English",
        "query:collective-agreements:English",
        "structural:collective-agreements:French",
        "query:collective-agreements:French",
        "crawl:tbs-policies:English",
        "crawl:tbs-policies:French",
        "load:tbs-policies:English",
        "load:tbs-policies:French",
        "structural:tbs-policies:English",
        "query:tbs-policies:English",
        "structural:tbs-policies:French",
        "query:tbs-policies:French",
    ]


def test_run_deploy_skips_work_when_state_already_ok(deploy_paths, monkeypatch):
    _, state_path = deploy_paths
    state_path.write_text(
        json.dumps({"status": "ok", "duration_s": 12.3}),
        encoding="utf-8",
    )

    def fail_if_called(*args, **kwargs):
        raise AssertionError("deploy should not run when state is already ok")

    monkeypatch.setattr(deploy, "_run_deploy_locked", fail_if_called)

    result = deploy.run_agentic_kb_startup_deploy()
    assert result["status"] == "ok"
    assert result["duration_s"] == 12.3


def test_run_deploy_raises_for_error_from_current_worker(deploy_paths):
    _, state_path = deploy_paths
    state_path.write_text(
        json.dumps(
            {
                "status": "error",
                "message": "crawl failed",
                "worker_generation": deploy.AGENTIC_KB_DEPLOY_WORKER_GENERATION,
            }
        ),
        encoding="utf-8",
    )

    with pytest.raises(deploy.AgenticKbStartupDeployError, match="crawl failed"):
        deploy.run_agentic_kb_startup_deploy()


def test_run_deploy_retries_error_from_previous_worker(deploy_paths, monkeypatch):
    _, state_path = deploy_paths
    state_path.write_text(
        json.dumps(
            {
                "status": "error",
                "message": "transient crawl failure",
                "worker_generation": "previous-worker",
            }
        ),
        encoding="utf-8",
    )
    expected = {"status": "ok", "duration_s": 1.2, "knowledge_bases": {}}
    monkeypatch.setattr(deploy, "_run_deploy_locked", lambda: expected)

    result = deploy.run_agentic_kb_startup_deploy()

    assert result == expected
    assert json.loads(state_path.read_text(encoding="utf-8")) == expected


def test_run_deploy_retries_legacy_error_without_generation(
    deploy_paths, monkeypatch
):
    _, state_path = deploy_paths
    state_path.write_text(
        json.dumps({"status": "error", "message": "transient crawl failure"}),
        encoding="utf-8",
    )
    expected = {"status": "ok", "duration_s": 1.2, "knowledge_bases": {}}
    monkeypatch.setattr(deploy, "_run_deploy_locked", lambda: expected)

    assert deploy.run_agentic_kb_startup_deploy() == expected


def test_run_deploy_records_worker_generation_on_error(deploy_paths, monkeypatch):
    _, state_path = deploy_paths

    def fail_deploy():
        raise deploy.AgenticKbStartupDeployError("crawl failed")

    monkeypatch.setattr(deploy, "_run_deploy_locked", fail_deploy)

    with pytest.raises(deploy.AgenticKbStartupDeployError, match="crawl failed"):
        deploy.run_agentic_kb_startup_deploy()

    state = json.loads(state_path.read_text(encoding="utf-8"))
    assert state == {
        "status": "error",
        "message": "crawl failed",
        "worker_generation": deploy.AGENTIC_KB_DEPLOY_WORKER_GENERATION,
    }


def test_verify_structural_requires_markdown_and_corpus_summary(tmp_path):
    kb_config = deploy.KB_DEPLOY_CONFIGS[0]
    locale = kb_config.locales[0]
    docs_dir = tmp_path / "docs"
    docs_dir.mkdir()
    (docs_dir / "sample.md").write_text("# Sample\n", encoding="utf-8")

    chroma_dir = deploy._chroma_persist_dir(str(docs_dir), kb_config.knowledge_base_name)
    chroma_dir.mkdir(parents=True)
    (chroma_dir / deploy.RAG_CORPUS_SUMMARY_FILENAME).write_text(
        json.dumps({"document_count": 1, "llm_ok": True}),
        encoding="utf-8",
    )

    locale_config = deploy.KbLocaleConfig(
        label=locale.label,
        docs_dir=str(docs_dir),
        index_url=locale.index_url,
        query_question=locale.query_question,
        query_k=locale.query_k,
    )
    result = deploy._verify_structural(
        kb_config,
        locale_config,
        {"saved_count": 1, "failed_count": 0},
    )
    assert result["document_count"] == 1
    assert result["markdown_file_count"] == 1


def test_verify_query_requires_answer_and_sources(monkeypatch):
    kb_config = deploy.KB_DEPLOY_CONFIGS[1]
    locale = kb_config.locales[0]

    class FakeResult:
        answer = "Official languages policy summary."
        sources = ["policy.md"]
        metadata_query_route = None

    monkeypatch.setattr(
        deploy,
        "run_rag_with_scoped_settings",
        lambda **kwargs: FakeResult(),
    )

    result = deploy._verify_query(kb_config, locale)
    assert result["answer_length"] > 0
    assert result["source_count"] == 1


def test_verify_query_allows_metadata_only_route_without_sources(monkeypatch):
    kb_config = deploy.KB_DEPLOY_CONFIGS[0]
    locale = kb_config.locales[0]

    class FakeResult:
        answer = "Expiry metadata answer."
        sources = []
        metadata_query_route = "expiry_dates"

    monkeypatch.setattr(
        deploy,
        "run_rag_with_scoped_settings",
        lambda **kwargs: FakeResult(),
    )

    result = deploy._verify_query(kb_config, locale)
    assert result["metadata_query_route"] == "expiry_dates"


def test_crawl_fails_when_no_documents_saved(monkeypatch):
    kb_config = deploy.KB_DEPLOY_CONFIGS[0]
    locale = kb_config.locales[0]
    monkeypatch.setattr(deploy, "kb_crawler_run", lambda **kwargs: ([], []))

    with pytest.raises(deploy.AgenticKbStartupDeployError, match="saved no documents"):
        deploy._run_crawl(kb_config, locale)
