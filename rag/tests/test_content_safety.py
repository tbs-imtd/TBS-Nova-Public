import importlib

import pytest


@pytest.mark.asyncio
async def test_content_safety_noop_when_disabled(monkeypatch):
    monkeypatch.setenv("CONTENT_SAFETY_ENABLED", "false")
    import app.utils.content_safety as cs

    importlib.reload(cs)
    await cs.content_safety_detection("hello")


@pytest.mark.asyncio
async def test_content_safety_fails_when_enabled_missing_config(monkeypatch):
    monkeypatch.setenv("CONTENT_SAFETY_ENABLED", "true")
    monkeypatch.setenv("AGENTIC_CONTENT_SAFETY_ENABLED", "true")
    monkeypatch.delenv("CONTENT_SAFETY_ENDPOINT", raising=False)
    monkeypatch.delenv("CONTENT_SAFETY_API_KEY", raising=False)
    import app.utils.content_safety as cs

    importlib.reload(cs)
    with pytest.raises(cs.ContentSafetyError):
        await cs.content_safety_detection("hello")


@pytest.mark.asyncio
async def test_content_safety_bypasses_for_agentic_when_disabled(monkeypatch):
    monkeypatch.setenv("CONTENT_SAFETY_ENABLED", "true")
    monkeypatch.setenv("AGENTIC_CONTENT_SAFETY_ENABLED", "false")
    monkeypatch.delenv("CONTENT_SAFETY_ENDPOINT", raising=False)
    monkeypatch.delenv("CONTENT_SAFETY_API_KEY", raising=False)
    import app.utils.content_safety as cs

    importlib.reload(cs)
    await cs.content_safety_detection("hello", agentic_request=True)


@pytest.mark.asyncio
async def test_content_safety_blocks_on_protected_material(monkeypatch):
    monkeypatch.setenv("CONTENT_SAFETY_ENABLED", "true")
    monkeypatch.setenv("CONTENT_SAFETY_ENDPOINT", "https://example.test")
    monkeypatch.setenv("CONTENT_SAFETY_API_KEY", "k")
    import app.utils.content_safety as cs

    importlib.reload(cs)

    calls = {"n": 0}

    async def fake_post_json(url, payload, *, timeout_s):
        calls["n"] += 1
        if "detectProtectedMaterial" in url:
            return {"protectedMaterialAnalysis": {"detected": True}}
        return {"userPromptAnalysis": {"attackDetected": False}}

    monkeypatch.setattr(cs, "_post_json", fake_post_json)

    with pytest.raises(cs.ContentSafetyViolation) as e:
        await cs.content_safety_detection("hello")

    assert e.value.kind == "protected_material"
    assert calls["n"] == 1  # short-circuit; jailbreak not called


@pytest.mark.asyncio
async def test_content_safety_blocks_on_jailbreak(monkeypatch):
    monkeypatch.setenv("CONTENT_SAFETY_ENABLED", "true")
    monkeypatch.setenv("CONTENT_SAFETY_ENDPOINT", "https://example.test")
    monkeypatch.setenv("CONTENT_SAFETY_API_KEY", "k")
    import app.utils.content_safety as cs

    importlib.reload(cs)

    async def fake_post_json(url, payload, *, timeout_s):
        if "detectProtectedMaterial" in url:
            return {"protectedMaterialAnalysis": {"detected": False}}
        return {"userPromptAnalysis": {"attackDetected": True}}

    monkeypatch.setattr(cs, "_post_json", fake_post_json)

    with pytest.raises(cs.ContentSafetyViolation) as e:
        await cs.content_safety_detection("hello")

    assert e.value.kind == "jailbreak"


@pytest.mark.asyncio
async def test_content_safety_errors_on_unknown_schema(monkeypatch):
    monkeypatch.setenv("CONTENT_SAFETY_ENABLED", "true")
    monkeypatch.setenv("CONTENT_SAFETY_ENDPOINT", "https://example.test")
    monkeypatch.setenv("CONTENT_SAFETY_API_KEY", "k")
    import app.utils.content_safety as cs

    importlib.reload(cs)

    async def fake_post_json(url, payload, *, timeout_s):
        return {"unexpected": {"shape": 1}}

    monkeypatch.setattr(cs, "_post_json", fake_post_json)

    with pytest.raises(cs.ContentSafetyError):
        await cs.content_safety_detection("hello")


@pytest.mark.asyncio
async def test_content_safety_clamps_payload_below_service_limit(monkeypatch):
    monkeypatch.setenv("CONTENT_SAFETY_ENABLED", "true")
    monkeypatch.setenv("CONTENT_SAFETY_ENDPOINT", "https://example.test")
    monkeypatch.setenv("CONTENT_SAFETY_API_KEY", "k")
    monkeypatch.setenv("CONTENT_SAFETY_MAX_TEXT_CHARS", "20000")
    import app.utils.content_safety as cs

    importlib.reload(cs)

    long_text = "a" * 15000
    seen_lengths = []

    async def fake_post_json(url, payload, *, timeout_s):
        if "detectProtectedMaterial" in url:
            seen_lengths.append(len(payload["text"]))
            return {"protectedMaterialAnalysis": {"detected": False}}
        seen_lengths.append(len(payload["documents"][0]))
        return {"documentsAnalysis": [{"attackDetected": False}]}

    monkeypatch.setattr(cs, "_post_json", fake_post_json)

    await cs.content_safety_detection(long_text)

    assert cs.CONTENT_SAFETY_SERVICE_MAX_TEXT_CHARS == 9900
    assert cs.CONTENT_SAFETY_MAX_TEXT_CHARS == 9900
    assert seen_lengths == [9900, 9900]


def _reloaded(monkeypatch):
    monkeypatch.setenv("CONTENT_SAFETY_ENABLED", "true")
    monkeypatch.setenv("CONTENT_SAFETY_ENDPOINT", "https://example.test")
    monkeypatch.setenv("CONTENT_SAFETY_API_KEY", "k")
    import app.utils.content_safety as cs

    importlib.reload(cs)
    return cs


def _transport(monkeypatch, handler):
    """Route the module's own client through a fake transport, keeping its other settings."""
    import httpx

    real = httpx.AsyncClient
    seen = {}

    def client(**kwargs):
        seen.update(kwargs)
        kwargs.pop("verify")
        return real(transport=httpx.MockTransport(handler), **kwargs)

    monkeypatch.setattr(httpx, "AsyncClient", client)
    return seen


def test_content_safety_tls_offers_only_a_classical_group_and_still_verifies(monkeypatch):
    import ssl

    cs = _reloaded(monkeypatch)
    groups = []
    monkeypatch.setattr(
        ssl.SSLContext, "set_ecdh_curve", lambda self, name: groups.append(name)
    )
    context = cs._tls_context()
    assert groups == ["prime256v1"]
    assert context.verify_mode == ssl.CERT_REQUIRED
    assert context.check_hostname is True


@pytest.mark.asyncio
async def test_content_safety_retries_a_dropped_connection(monkeypatch):
    import httpx

    cs = _reloaded(monkeypatch)
    calls = {"n": 0}

    def handler(request):
        calls["n"] += 1
        if calls["n"] < 3:
            raise httpx.ConnectError("handshake closed")
        return httpx.Response(200, json={"detected": False})

    seen = _transport(monkeypatch, handler)
    assert await cs._post_json("https://example.test/x", {}, timeout_s=1) == {
        "detected": False
    }
    assert calls["n"] == 3
    assert isinstance(seen["verify"], __import__("ssl").SSLContext)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "failure, attempts",
    [("ConnectError", 3), ("ReadTimeout", 1)],
)
async def test_content_safety_fails_closed_after_bounded_attempts(
    monkeypatch, failure, attempts
):
    import httpx

    cs = _reloaded(monkeypatch)
    calls = {"n": 0}

    def handler(request):
        calls["n"] += 1
        raise getattr(httpx, failure)("down")

    _transport(monkeypatch, handler)
    with pytest.raises(cs.ContentSafetyError):
        await cs._post_json("https://example.test/x", {}, timeout_s=1)
    assert calls["n"] == attempts


@pytest.mark.asyncio
async def test_content_safety_never_retries_an_answer(monkeypatch):
    import httpx

    cs = _reloaded(monkeypatch)
    calls = {"n": 0}

    def handler(request):
        calls["n"] += 1
        return httpx.Response(503, text="busy")

    _transport(monkeypatch, handler)
    with pytest.raises(cs.ContentSafetyError):
        await cs._post_json("https://example.test/x", {}, timeout_s=1)
    assert calls["n"] == 1
