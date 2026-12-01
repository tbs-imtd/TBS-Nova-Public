"""
Agentic RAG language-model configuration for DSPy / LiteLLM.

Ensures Azure credentials and API version are available to LiteLLM before
creating ``dspy.LM`` instances used by the knowledge-base RAG pipeline.
"""

from __future__ import annotations

import os
import re

from app.config import (
    AGT_RAG_MODEL_ALIASES,
    AGT_RAG_MODEL_NAME_DEFAULT,
    RAG_AZURE_OPENAI_API_KEY,
    RAG_AZURE_OPENAI_API_VERSION,
    RAG_AZURE_OPENAI_ENDPOINT,
    RAG_AZURE_OPENAI_USE_V1,
    RAG_AZURE_OPENAI_V1_BASE_URL,
    logger,
)

# Supported ChatGPT / Azure OpenAI GPT-5.x families for agentic and KB RAG.
AGT_RAG_SUPPORTED_MODEL_FAMILIES: tuple[str, ...] = ("gpt-5.1", "gpt-5.2", "gpt-5.4")
AGT_RAG_SUPPORTED_MODEL_FAMILY_PATTERN = re.compile(
    r"^gpt-5\.(?:1|2|4)(?:-|$)"
)


def _sync_litellm_azure_env() -> None:
    """Mirror RAG Azure OpenAI env vars into LiteLLM/OpenAI-compatible names."""
    if RAG_AZURE_OPENAI_USE_V1 and RAG_AZURE_OPENAI_V1_BASE_URL:
        if not os.getenv("OPENAI_API_KEY") and RAG_AZURE_OPENAI_API_KEY:
            os.environ["OPENAI_API_KEY"] = RAG_AZURE_OPENAI_API_KEY
        if not os.getenv("OPENAI_BASE_URL"):
            os.environ["OPENAI_BASE_URL"] = RAG_AZURE_OPENAI_V1_BASE_URL
        return

    if not os.getenv("AZURE_API_KEY") and RAG_AZURE_OPENAI_API_KEY:
        os.environ["AZURE_API_KEY"] = RAG_AZURE_OPENAI_API_KEY
    if not os.getenv("AZURE_API_BASE") and RAG_AZURE_OPENAI_ENDPOINT:
        os.environ["AZURE_API_BASE"] = RAG_AZURE_OPENAI_ENDPOINT
    if not os.getenv("AZURE_API_VERSION") and RAG_AZURE_OPENAI_API_VERSION:
        os.environ["AZURE_API_VERSION"] = RAG_AZURE_OPENAI_API_VERSION


def model_slug(lm_model: str) -> str:
    """Return the deployment/model name without provider prefix (``azure/gpt-5.4`` -> ``gpt-5.4``)."""
    model = lm_model.strip()
    if "/" in model:
        return model.split("/", 1)[1].strip()
    return model


def is_supported_agentic_lm_model(lm_model: str) -> bool:
    """True when ``lm_model`` is a supported GPT-5.1 / 5.2 / 5.4 family deployment."""
    slug = model_slug(lm_model)
    if slug in AGT_RAG_SUPPORTED_MODEL_FAMILIES:
        return True
    return bool(AGT_RAG_SUPPORTED_MODEL_FAMILY_PATTERN.match(slug))


def normalize_agentic_lm_model(lm_model: str) -> str:
    """
    Normalize LiteLLM model ids for Azure GPT-5.x deployments.

    Bare names such as ``gpt-5.1`` are prefixed with ``azure/``.
    """
    model = lm_model.strip()
    if not model:
        return model
    if "/" in model:
        provider, slug = model.split("/", 1)
        if (
            RAG_AZURE_OPENAI_USE_V1
            and provider.strip().lower() == "azure"
            and is_supported_agentic_lm_model(slug)
        ):
            return f"openai/{slug.strip()}"
        return model
    slug = model_slug(model)
    if is_supported_agentic_lm_model(slug):
        if RAG_AZURE_OPENAI_USE_V1:
            return f"openai/{slug}"
        return f"azure/{slug}"
    return model


def default_supported_agentic_models() -> list[str]:
    """Canonical Azure LiteLLM ids for each supported GPT-5.x family."""
    return [f"azure/{family}" for family in AGT_RAG_SUPPORTED_MODEL_FAMILIES]


def resolve_agentic_lm_model(lm_model: str | None = None) -> str:
    """Return the LiteLLM model id for agentic RAG (e.g. ``azure/gpt-5.4``)."""
    requested = (lm_model or AGT_RAG_MODEL_NAME_DEFAULT or "").strip()
    if not requested:
        raise ValueError("Agentic RAG lm_model is empty; set AGT_RAG_MODEL_NAME_DEFAULT")

    alias_value = AGT_RAG_MODEL_ALIASES.get(requested)
    if alias_value is not None:
        if not is_supported_agentic_lm_model(requested):
            supported = ", ".join(default_supported_agentic_models())
            raise ValueError(
                f"Unsupported agentic RAG model alias '{requested}'. "
                f"Alias keys must be supported Azure GPT-5.x families: {supported} "
                f"(and variants such as gpt-5.4-mini)."
            )
        model = alias_value.strip()
        if not model:
            raise ValueError(f"Agentic RAG model alias for '{requested}' is empty.")
        return normalize_agentic_lm_model(model)

    model = normalize_agentic_lm_model(requested)
    if not is_supported_agentic_lm_model(model):
        supported = ", ".join(default_supported_agentic_models())
        raise ValueError(
            f"Unsupported agentic RAG model '{model}'. "
            f"Supported Azure GPT-5.x families: {supported} "
            f"(and variants such as gpt-5.4-mini)."
        )
    return model


def build_agentic_lm(lm_model: str | None = None):
    """
    Create a DSPy LM configured for the agentic / knowledge-base RAG pipeline.

    Uses LiteLLM under the hood. For Azure deployments, set either:
    - ``AZURE_API_KEY``, ``AZURE_API_BASE``, ``AZURE_API_VERSION``, or
    - ``RAG_AZURE_OPENAI_API_KEY``, ``RAG_AZURE_OPENAI_ENDPOINT``,
      ``RAG_AZURE_OPENAI_API_VERSION`` (synced automatically).
    """
    import dspy

    _sync_litellm_azure_env()
    model = resolve_agentic_lm_model(lm_model)
    logger.debug("agentic_lm: using model=%s", model)
    return dspy.LM(model)
