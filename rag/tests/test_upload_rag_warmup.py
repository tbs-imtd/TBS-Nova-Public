def test_warm_standard_upload_rag_document_pipeline(monkeypatch):
    import app.utils.upload_rag_warmup as warmup_mod

    monkeypatch.setattr(warmup_mod, "warm_langid", lambda: "en")
    monkeypatch.setattr(warmup_mod, "warm_presidio", lambda: True)

    metrics = warmup_mod.warm_standard_upload_rag_document_pipeline()

    assert metrics["langid_language"] == "en"
    assert metrics["presidio_warmed"] is True
    assert metrics["langid_ms"] >= 0
    assert metrics["presidio_ms"] >= 0
    assert metrics["total_ms"] >= metrics["langid_ms"]
