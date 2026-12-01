import pytest

from app import config
from app.config import (
    RAG_HOST,
    RAG_PORT,
    CHUNK_SIZE,
    CHUNK_OVERLAP,
    PDF_EXTRACT_IMAGES,
    VECTOR_DB_TYPE,
)

def test_config_defaults():
    assert RAG_HOST is not None
    assert isinstance(RAG_PORT, int)
    assert isinstance(CHUNK_SIZE, int)
    assert isinstance(CHUNK_OVERLAP, int)
    assert isinstance(PDF_EXTRACT_IMAGES, bool)
    assert VECTOR_DB_TYPE is not None


def test_ocr_provider_defaults_to_local():
    assert config._resolve_ocr_provider(None, None) == "local"


def test_ocr_provider_uses_explicit_azure_provider():
    assert (
        config._resolve_ocr_provider("azure_document_intelligence", None)
        == "azure_document_intelligence"
    )


def test_ocr_provider_legacy_azure_boolean_alias():
    assert (
        config._resolve_ocr_provider(None, "true")
        == "azure_document_intelligence"
    )


def test_ocr_provider_rejects_unknown_value():
    with pytest.raises(ValueError, match="OCR_PROVIDER"):
        config._resolve_ocr_provider("remote", None)


def test_azure_document_intelligence_endpoint_required_when_enabled():
    with pytest.raises(ValueError, match="AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT"):
        config._validate_azure_document_intelligence_config(True, "")


def test_azure_v1_base_url_is_derived_from_foundry_endpoint():
    assert (
        config._azure_v1_base_url(
            "https://example.services.ai.azure.com/"
        )
        == "https://example.services.ai.azure.com/openai/v1/"
    )


def test_azure_v1_base_url_preserves_existing_v1_path():
    assert (
        config._azure_v1_base_url("https://example.openai.azure.com/openai/v1/")
        == "https://example.openai.azure.com/openai/v1/"
    )


def test_first_env_value_uses_first_configured_alias(monkeypatch):
    monkeypatch.setenv("PRIMARY_VALUE", "primary")
    monkeypatch.setenv("FALLBACK_VALUE", "fallback")

    assert config._first_env_value("PRIMARY_VALUE", "FALLBACK_VALUE") == "primary"


def test_first_env_value_falls_back_to_alias(monkeypatch):
    monkeypatch.delenv("PRIMARY_VALUE", raising=False)
    monkeypatch.setenv("FALLBACK_VALUE", "fallback")

    assert config._first_env_value("PRIMARY_VALUE", "FALLBACK_VALUE") == "fallback"


@pytest.mark.parametrize(
    ("api_version", "endpoint"),
    [
        ("v1", "https://example.openai.azure.com"),
        ("latest", "https://example.openai.azure.com"),
        (None, "https://example.services.ai.azure.com"),
        (None, "https://example.openai.azure.com/openai/v1/"),
    ],
)
def test_is_modern_azure_v1(api_version, endpoint):
    assert config._is_modern_azure_v1(api_version, endpoint) is True


def test_parse_model_aliases_requires_json_object():
    with pytest.raises(ValueError):
        config._parse_model_aliases("[1, 2, 3]")
