"""Tests for GPT-5.x agentic LM configuration (5.1, 5.2, 5.4)."""

import os

import pytest

from app.agentic.lm_config import (
    default_supported_agentic_models,
    is_supported_agentic_lm_model,
    normalize_agentic_lm_model,
    resolve_agentic_lm_model,
)


@pytest.mark.parametrize(
    "model",
    [
        "azure/gpt-5.1",
        "azure/gpt-5.2",
        "azure/gpt-5.4",
        "gpt-5.1",
        "gpt-5.2",
        "gpt-5.4",
        "azure/gpt-5.1-mini",
        "azure/gpt-5.2-pro",
        "azure/gpt-5.4-nano",
    ],
)
def test_supported_gpt5_models(model: str):
    normalized = normalize_agentic_lm_model(model)
    assert is_supported_agentic_lm_model(normalized)
    assert resolve_agentic_lm_model(model).startswith("azure/gpt-5.")


@pytest.mark.parametrize(
    "model",
    ["azure/gpt-4o", "gpt-4o", "azure/gpt-5.3", "azure/gpt-5.0"],
)
def test_unsupported_models_raise(model: str):
    with pytest.raises(ValueError, match="Unsupported agentic RAG model"):
        resolve_agentic_lm_model(model)


def test_default_model_is_supported_gpt5_azure():
    from app.config import AGT_RAG_MODEL_NAME_DEFAULT

    assert AGT_RAG_MODEL_NAME_DEFAULT.startswith("azure/")
    assert is_supported_agentic_lm_model(AGT_RAG_MODEL_NAME_DEFAULT)


def test_default_supported_agentic_models_lists_all_families():
    models = default_supported_agentic_models()
    assert models == ["azure/gpt-5.1", "azure/gpt-5.2", "azure/gpt-5.4"]


def test_resolve_agentic_lm_model_uses_explicit_value():
    assert resolve_agentic_lm_model("azure/gpt-5.2-mini") == "azure/gpt-5.2-mini"


def test_resolve_agentic_lm_model_translates_azure_default_for_foundry_v1(monkeypatch):
    from app.agentic import lm_config

    monkeypatch.setattr(lm_config, "RAG_AZURE_OPENAI_USE_V1", True)
    monkeypatch.setattr(lm_config, "AGT_RAG_MODEL_NAME_DEFAULT", "azure/gpt-5.1")
    monkeypatch.setattr(lm_config, "AGT_RAG_MODEL_ALIASES", {})

    assert lm_config.resolve_agentic_lm_model() == "openai/gpt-5.1"


def test_resolve_agentic_lm_model_translates_azure_alias_for_foundry_v1(monkeypatch):
    from app.agentic import lm_config

    monkeypatch.setattr(lm_config, "RAG_AZURE_OPENAI_USE_V1", True)
    monkeypatch.setattr(lm_config, "AGT_RAG_MODEL_ALIASES", {"gpt-5.1": "azure/gpt-5.1"})

    assert lm_config.resolve_agentic_lm_model("gpt-5.1") == "openai/gpt-5.1"


def test_resolve_agentic_lm_model_uses_foundry_v1_alias(monkeypatch):
    from app.agentic import lm_config

    monkeypatch.setattr(
        lm_config,
        "AGT_RAG_MODEL_ALIASES",
        {"gpt-5.1": "openai/gpt-5-1-deployment"},
    )

    assert lm_config.resolve_agentic_lm_model("gpt-5.1") == "openai/gpt-5-1-deployment"


def test_resolve_agentic_lm_model_rejects_unsupported_alias_key(monkeypatch):
    from app.agentic import lm_config

    monkeypatch.setattr(
        lm_config,
        "AGT_RAG_MODEL_ALIASES",
        {"gpt-4o": "openai/gpt-4o-deployment"},
    )

    with pytest.raises(ValueError, match="Unsupported agentic RAG model alias"):
        lm_config.resolve_agentic_lm_model("gpt-4o")


def test_sync_litellm_azure_env_from_rag_vars(monkeypatch):
    from app.agentic import lm_config

    monkeypatch.delenv("AZURE_API_KEY", raising=False)
    monkeypatch.delenv("AZURE_API_BASE", raising=False)
    monkeypatch.delenv("AZURE_API_VERSION", raising=False)
    monkeypatch.setattr(lm_config, "RAG_AZURE_OPENAI_USE_V1", False)
    monkeypatch.setattr(lm_config, "RAG_AZURE_OPENAI_API_KEY", "test-key")
    monkeypatch.setattr(lm_config, "RAG_AZURE_OPENAI_ENDPOINT", "https://example.openai.azure.com")
    monkeypatch.setattr(lm_config, "RAG_AZURE_OPENAI_API_VERSION", "2024-10-21")

    lm_config._sync_litellm_azure_env()

    assert os.environ["AZURE_API_KEY"] == "test-key"
    assert os.environ["AZURE_API_BASE"] == "https://example.openai.azure.com"
    assert os.environ["AZURE_API_VERSION"] == "2024-10-21"


def test_sync_litellm_azure_env_from_foundry_v1(monkeypatch):
    from app.agentic import lm_config

    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_BASE_URL", raising=False)
    monkeypatch.delenv("AZURE_API_KEY", raising=False)
    monkeypatch.delenv("AZURE_API_BASE", raising=False)
    monkeypatch.setattr(lm_config, "RAG_AZURE_OPENAI_USE_V1", True)
    monkeypatch.setattr(
        lm_config,
        "RAG_AZURE_OPENAI_V1_BASE_URL",
        "https://example.services.ai.azure.com/openai/v1/",
    )
    monkeypatch.setattr(lm_config, "RAG_AZURE_OPENAI_API_KEY", "test-key")

    lm_config._sync_litellm_azure_env()

    assert os.environ["OPENAI_API_KEY"] == "test-key"
    assert (
        os.environ["OPENAI_BASE_URL"]
        == "https://example.services.ai.azure.com/openai/v1/"
    )
    assert "AZURE_API_KEY" not in os.environ
    assert "AZURE_API_BASE" not in os.environ


@pytest.mark.parametrize("model", ["azure/gpt-5.1", "azure/gpt-5.2", "azure/gpt-5.4"])
def test_build_agentic_lm_uses_dspy_lm(monkeypatch, model: str):
    from app.agentic import lm_config

    created: list[str] = []

    class FakeLM:
        def __init__(self, created_model):
            created.append(created_model)

    import dspy

    monkeypatch.setattr(dspy, "LM", FakeLM)
    lm_config.build_agentic_lm(model)
    assert created == [model]


@pytest.mark.integration
def test_live_configured_gpt5_litellm_completion():
    """Optional live check; run with: pytest -m integration tests/agentic/validate_gpt5/test_gpt5_model_config.py"""
    if not os.getenv("AZURE_API_KEY") and not os.getenv("RAG_AZURE_OPENAI_API_KEY"):
        pytest.skip("Azure credentials not configured")

    import litellm

    model = resolve_agentic_lm_model()
    response = litellm.completion(
        model=model,
        messages=[{"role": "user", "content": "Reply with exactly: OK"}],
        max_tokens=10,
        timeout=60,
    )
    assert "OK" in (response.choices[0].message.content or "")
