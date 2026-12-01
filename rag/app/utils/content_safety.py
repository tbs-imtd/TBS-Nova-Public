"""
Implements Content Safety Protection Layer
Depends on Azure AI Content Safety service

Integration endpoints:
- POST {endpoint}/contentsafety/text:detectProtectedMaterial?api-version=2024-09-01
- POST {endpoint}/contentsafety/text:shieldPrompt?api-version=2024-09-01 (Prompt Shields; user prompt / jailbreak-style attacks)

If the HTTP call is not successful or there is a negative response, callers should fail the upload.
"""

from __future__ import annotations

import os
import ssl
from typing import Any, Dict, Optional

from app.config import logger

_TRUE = ("true", "1", "yes", "y", "t")


def _env_flag(name: str, default: str) -> bool:
    return os.getenv(name, default).lower() in _TRUE


CONTENT_SAFETY_ENABLED = _env_flag("CONTENT_SAFETY_ENABLED", "true")
# When a request originates from the agentic router (/agentic/*), allow bypassing
# Content Safety checks (disabled by default).
AGENTIC_CONTENT_SAFETY_ENABLED = _env_flag("AGENTIC_CONTENT_SAFETY_ENABLED", "false")
CONTENT_SAFETY_ENDPOINT = os.getenv("CONTENT_SAFETY_ENDPOINT", "").rstrip("/")
CONTENT_SAFETY_API_KEY = os.getenv("CONTENT_SAFETY_API_KEY", "")
CONTENT_SAFETY_TIMEOUT_S = float(os.getenv("CONTENT_SAFETY_TIMEOUT_S", "10"))
# Azure AI Content Safety rejects text payloads >= 10000 characters.
CONTENT_SAFETY_SERVICE_MAX_TEXT_CHARS = 9900
# Keep payloads bounded; we only need a representative slice to gate uploads.
CONTENT_SAFETY_MAX_TEXT_CHARS = min(
    int(
        os.getenv(
            "CONTENT_SAFETY_MAX_TEXT_CHARS",
            str(CONTENT_SAFETY_SERVICE_MAX_TEXT_CHARS),
        )
    ),
    CONTENT_SAFETY_SERVICE_MAX_TEXT_CHARS,
)


class ContentSafetyError(RuntimeError):
    """Raised when Content Safety is enabled but could not be evaluated."""


class ContentSafetyViolation(Exception):
    """Raised when Content Safety flags content.

    Must not be a frozen dataclass: the interpreter (and contextlib) assign
    ``__traceback__`` on exceptions as they propagate, which a frozen
    ``__setattr__`` rejects with ``FrozenInstanceError``.
    """

    def __init__(self, *, kind: str, detail: str) -> None:
        super().__init__(detail)
        self.kind = kind  # "protected_material" | "jailbreak"
        self.detail = detail


def _slice_text(text: str) -> str:
    if not text:
        return ""
    if len(text) <= CONTENT_SAFETY_MAX_TEXT_CHARS:
        return text
    return text[:CONTENT_SAFETY_MAX_TEXT_CHARS]


def _coerce_bool(v: Any) -> Optional[bool]:
    if isinstance(v, bool):
        return v
    if isinstance(v, str):
        low = v.strip().lower()
        if low in ("true", "t", "1", "yes", "y"):
            return True
        if low in ("false", "f", "0", "no", "n"):
            return False
    return None


def _looks_like_positive(resp: Dict[str, Any], *, kind: str) -> Optional[bool]:
    """
    Best-effort parsing across API revisions.

    Returns:
      True  -> detected
      False -> not detected
      None  -> unknown schema (treat as error upstream; fail closed)
    """
    # Common patterns: { "<kind>Analysis": { "detected": bool } }
    if kind == "protected_material":
        for key in ("protectedMaterialAnalysis", "protected_material_analysis", "analysis"):
            obj = resp.get(key)
            if isinstance(obj, dict) and "detected" in obj:
                b = _coerce_bool(obj.get("detected"))
                if b is not None:
                    return b
        # Alternative: top-level detected flag
        if "detected" in resp:
            b = _coerce_bool(resp.get("detected"))
            if b is not None:
                return b
        # Alternative: list of matches (non-empty => positive)
        for key in ("matches", "protectedMaterialMatches", "protected_material_matches"):
            val = resp.get(key)
            if isinstance(val, list):
                return len(val) > 0
        return None

    if kind == "jailbreak":
        # Prompt Shields (text:shieldPrompt): documentsAnalysis[].attackDetected
        # (document content is sent in `documents`; see content_safety_detection).
        docs_analysis = resp.get("documentsAnalysis")
        if isinstance(docs_analysis, list) and docs_analysis:
            verdicts = [
                _coerce_bool(item.get("attackDetected"))
                for item in docs_analysis
                if isinstance(item, dict) and "attackDetected" in item
            ]
            if verdicts and all(v is not None for v in verdicts):
                return any(verdicts)
        # Fallback: userPromptAnalysis.attackDetected
        upa = resp.get("userPromptAnalysis")
        if isinstance(upa, dict) and "attackDetected" in upa:
            b = _coerce_bool(upa.get("attackDetected"))
            if b is not None:
                return b
        # Legacy detectJailbreak-style responses
        for key in ("jailbreakAnalysis", "jailbreak_analysis", "analysis"):
            obj = resp.get(key)
            if isinstance(obj, dict) and "detected" in obj:
                b = _coerce_bool(obj.get("detected"))
                if b is not None:
                    return b
        if "detected" in resp:
            b = _coerce_bool(resp.get("detected"))
            if b is not None:
                return b
        return None

    return None


# Named as OpenSSL names it; the NIST P-256 curve.
CONTENT_SAFETY_KEY_EXCHANGE_GROUP = "prime256v1"
# A connection that could not be opened or was dropped is tried again; a timeout or an
# answer never is.
CONTENT_SAFETY_NETWORK_ATTEMPTS = 3


def _tls_context() -> ssl.SSLContext:
    """httpx's default verified context, offering only a classical key exchange group.

    OpenSSL 3.5 offers a hybrid post-quantum key share by default, which makes the TLS
    ClientHello larger than one network packet. Some network paths (for example private
    endpoints) close such handshakes, and every upload opens two connections, so uploads can
    fail intermittently. Certificate and host
    name verification are unchanged.
    """
    import httpx

    context = httpx.create_ssl_context(trust_env=False)
    context.set_ecdh_curve(CONTENT_SAFETY_KEY_EXCHANGE_GROUP)
    return context


async def _post_json(url: str, payload: Dict[str, Any], *, timeout_s: float) -> Dict[str, Any]:
    import httpx

    headers = {
        "Content-Type": "application/json",
        "Ocp-Apim-Subscription-Key": CONTENT_SAFETY_API_KEY,
    }
    try:
        async with httpx.AsyncClient(timeout=timeout_s, verify=_tls_context()) as client:
            for attempt in range(1, CONTENT_SAFETY_NETWORK_ATTEMPTS + 1):
                try:
                    r = await client.post(url, headers=headers, json=payload)
                    break
                except httpx.TransportError as e:
                    if (
                        isinstance(e, httpx.TimeoutException)
                        or attempt == CONTENT_SAFETY_NETWORK_ATTEMPTS
                    ):
                        raise
                    # The exception text can carry the endpoint; log only its kind.
                    logger.warning(
                        "Content Safety network failure, retrying | kind=%s attempt=%d",
                        type(e).__name__,
                        attempt,
                    )
    except httpx.HTTPError as e:
        # A handshake closed by the peer has no message of its own; name the failure.
        raise ContentSafetyError(
            f"Content Safety request failed: {type(e).__name__}: {e}"
        ) from e

    try:
        if r.status_code < 200 or r.status_code >= 300:
            raise ContentSafetyError(
                f"Content Safety call failed ({r.status_code}): {r.text[:500]}"
            )
        data = r.json()
    except ContentSafetyError:
        raise
    except Exception as e:  # pragma: no cover
        raise ContentSafetyError(f"Content Safety returned invalid JSON: {e}") from e
    if not isinstance(data, dict):
        raise ContentSafetyError("Content Safety response was not a JSON object")
    return data


async def content_safety_detection(
    text: str, *, context: str = "", agentic_request: bool = False
) -> None:
    """
    Fail-closed gate for uploads.

    - If disabled, this is a no-op.
    - If enabled and config is missing, raises ContentSafetyError.
    - If enabled and either endpoint indicates detection, raises ContentSafetyViolation.
    - If enabled and calls fail or schema is unknown, raises ContentSafetyError.
    """
    if not CONTENT_SAFETY_ENABLED:
        return
    if agentic_request and not AGENTIC_CONTENT_SAFETY_ENABLED:
        return
    if not CONTENT_SAFETY_ENDPOINT or not CONTENT_SAFETY_API_KEY:
        raise ContentSafetyError(
            "Content Safety is enabled but CONTENT_SAFETY_ENDPOINT / CONTENT_SAFETY_API_KEY are not set"
        )

    sliced = _slice_text(text or "")
    protected_payload = {"text": sliced}
    # Prompt Shields: uploaded content is document text, not a user message, so it
    # goes in `documents` (indirect-attack detection) rather than `userPrompt` —
    # the userPrompt jailbreak detector false-positives on document artifacts
    # such as repeated classification banner lines.
    prompt_shield_payload: Dict[str, Any] = {"userPrompt": "", "documents": [sliced]}

    protected_url = (
        f"{CONTENT_SAFETY_ENDPOINT}/contentsafety/text:detectProtectedMaterial"
        "?api-version=2024-09-01"
    )
    prompt_shield_url = (
        f"{CONTENT_SAFETY_ENDPOINT}/contentsafety/text:shieldPrompt"
        "?api-version=2024-09-01"
    )

    logger.info(
        "Content Safety check starting%s (chars=%d)",
        f" | {context}" if context else "",
        len(sliced),
    )

    protected_resp = await _post_json(
        protected_url, protected_payload, timeout_s=CONTENT_SAFETY_TIMEOUT_S
    )
    protected_positive = _looks_like_positive(protected_resp, kind="protected_material")
    if protected_positive is None:
        raise ContentSafetyError(
            "Content Safety protected material response schema not recognized"
        )
    if protected_positive:
        raise ContentSafetyViolation(
            kind="protected_material",
            detail="Protected material detected by Content Safety",
        )

    shield_resp = await _post_json(
        prompt_shield_url, prompt_shield_payload, timeout_s=CONTENT_SAFETY_TIMEOUT_S
    )
    jailbreak_positive = _looks_like_positive(shield_resp, kind="jailbreak")
    if jailbreak_positive is None:
        raise ContentSafetyError(
            "Content Safety prompt shield response schema not recognized"
        )
    if jailbreak_positive:
        raise ContentSafetyViolation(
            kind="jailbreak",
            detail="Jailbreak content detected by Content Safety",
        )
