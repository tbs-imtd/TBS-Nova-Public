import importlib
import sys
import types


def test_resolve_analyzer_language_hints():
    from app.utils.pii_presidio import resolve_analyzer_language

    assert resolve_analyzer_language("fra") == "fr"
    assert resolve_analyzer_language("eng") == "en"
    assert resolve_analyzer_language("FR") == "fr"
    assert resolve_analyzer_language("french") == "fr"


def test_presidio_noop_when_disabled(monkeypatch):
    monkeypatch.setenv("PRESIDIO_ANONYMIZE_ENABLED", "false")
    import app.utils.pii_presidio as presidio_mod

    importlib.reload(presidio_mod)
    try:
        text = "Email me at jane.doe@company.com"
        assert presidio_mod.anonymize_text_if_enabled(text) == text
    finally:
        monkeypatch.delenv("PRESIDIO_ANONYMIZE_ENABLED", raising=False)
        importlib.reload(presidio_mod)


def test_agentic_presidio_noop_when_disabled(monkeypatch):
    monkeypatch.setenv("AGENTIC_PRESIDIO_ANONYMIZE_ENABLED", "false")
    import app.utils.pii_presidio as presidio_mod

    importlib.reload(presidio_mod)
    try:
        text = "Email me at jane.doe@company.com"
        assert presidio_mod.anonymize_text_for_agentic_ingest(text) == text
    finally:
        monkeypatch.delenv("AGENTIC_PRESIDIO_ANONYMIZE_ENABLED", raising=False)
        importlib.reload(presidio_mod)


def test_warm_presidio_skips_when_disabled(monkeypatch):
    monkeypatch.setenv("PRESIDIO_ANONYMIZE_ENABLED", "false")
    monkeypatch.setenv("AGENTIC_PRESIDIO_ANONYMIZE_ENABLED", "false")
    import app.utils.pii_presidio as presidio_mod

    importlib.reload(presidio_mod)
    try:
        assert presidio_mod.warm_presidio() is False
    finally:
        monkeypatch.delenv("PRESIDIO_ANONYMIZE_ENABLED", raising=False)
        monkeypatch.delenv("AGENTIC_PRESIDIO_ANONYMIZE_ENABLED", raising=False)
        importlib.reload(presidio_mod)


def test_presidio_spacy_ner_configuration_ignores_unmapped_labels(monkeypatch):
    captured = {}

    class FakeNlpEngineProvider:
        def __init__(self, nlp_configuration):
            captured["nlp_configuration"] = nlp_configuration

        def create_engine(self):
            return object()

    class FakeAnalyzerEngine:
        def __init__(self, nlp_engine, supported_languages):
            self.nlp_engine = nlp_engine
            self.supported_languages = supported_languages

    class FakeAnonymizerEngine:
        pass

    monkeypatch.setitem(
        sys.modules,
        "presidio_analyzer",
        types.SimpleNamespace(AnalyzerEngine=FakeAnalyzerEngine),
    )
    monkeypatch.setitem(
        sys.modules,
        "presidio_analyzer.nlp_engine",
        types.SimpleNamespace(NlpEngineProvider=FakeNlpEngineProvider),
    )
    monkeypatch.setitem(
        sys.modules,
        "presidio_anonymizer",
        types.SimpleNamespace(AnonymizerEngine=FakeAnonymizerEngine),
    )

    import app.utils.pii_presidio as presidio_mod

    monkeypatch.setattr(presidio_mod, "PRESIDIO_ANONYMIZE_ENABLED", True)
    monkeypatch.setattr(presidio_mod, "AGENTIC_PRESIDIO_ANONYMIZE_ENABLED", False)
    monkeypatch.setattr(presidio_mod, "_engine_pool", None)
    monkeypatch.setattr(presidio_mod, "_init_error", None)

    presidio_mod._ensure_engine_pool()

    ner_config = captured["nlp_configuration"]["ner_model_configuration"]
    assert "ORG" not in ner_config["model_to_presidio_entity_mapping"]
    assert ner_config["model_to_presidio_entity_mapping"]["FAC"] == "LOCATION"
    assert ner_config["model_to_presidio_entity_mapping"]["GPE"] == "LOCATION"
    assert ner_config["model_to_presidio_entity_mapping"]["DATE"] == "DATE_TIME"
    assert "CARDINAL" in ner_config["labels_to_ignore"]
    assert "MISC" in ner_config["labels_to_ignore"]
    assert "ORG" in ner_config["labels_to_ignore"]
    assert "PERCENT" in ner_config["labels_to_ignore"]
    assert "PRODUCT" in ner_config["labels_to_ignore"]


def test_default_presidio_entities_focus_on_personal_identifiers():
    import app.utils.pii_presidio as presidio_mod

    assert "PERSON" in presidio_mod.PRESIDIO_ENTITIES
    assert "EMAIL_ADDRESS" in presidio_mod.PRESIDIO_ENTITIES
    assert "PHONE_NUMBER" in presidio_mod.PRESIDIO_ENTITIES
    assert "US_SSN" in presidio_mod.PRESIDIO_ENTITIES
    assert "CA_SIN" in presidio_mod.PRESIDIO_ENTITIES
    assert "CREDIT_CARD" in presidio_mod.PRESIDIO_ENTITIES
    assert "IBAN_CODE" in presidio_mod.PRESIDIO_ENTITIES
    assert "MEDICAL_LICENSE" in presidio_mod.PRESIDIO_ENTITIES
    for entity in (
        "ORGANIZATION",
        "IP_ADDRESS",
        "LOCATION",
        "DATE_TIME",
        "URL",
        "CRYPTO",
    ):
        assert entity not in presidio_mod.PRESIDIO_ENTITIES


def test_anonymize_segment_passes_configured_entities(monkeypatch):
    import app.utils.pii_presidio as presidio_mod

    captured = {}

    class FakeAnalyzer:
        def analyze(self, text, entities, language, score_threshold):
            captured["text"] = text
            captured["entities"] = entities
            captured["language"] = language
            captured["score_threshold"] = score_threshold
            return ["result"]

    class FakeAnonymizer:
        def anonymize(self, text, analyzer_results):
            captured["analyzer_results"] = analyzer_results
            return types.SimpleNamespace(text="redacted")

    monkeypatch.setattr(presidio_mod, "PRESIDIO_ENTITIES", ["PERSON", "EMAIL_ADDRESS"])

    redacted = presidio_mod._anonymize_segment(
        "Jane jane@example.com ACME",
        FakeAnalyzer(),
        FakeAnonymizer(),
        "en",
    )

    assert redacted == "redacted"
    assert captured["entities"] == ["PERSON", "EMAIL_ADDRESS"]
    assert captured["language"] == "en"
    assert captured["analyzer_results"] == ["result"]


def test_entities_are_filtered_by_presidio_language_support(monkeypatch):
    import app.utils.pii_presidio as presidio_mod

    class FakeRegistry:
        def get_supported_entities(self, languages):
            assert languages == ["fr"]
            return ["PERSON", "EMAIL_ADDRESS", "CA_SIN"]

    class FakeAnalyzer:
        registry = FakeRegistry()

    monkeypatch.setattr(
        presidio_mod,
        "PRESIDIO_ENTITIES",
        ["PERSON", "EMAIL_ADDRESS", "US_SSN", "CA_SIN", "CREDIT_CARD"],
    )

    assert presidio_mod._presidio_entities_for_language(FakeAnalyzer(), "fr") == [
        "PERSON",
        "EMAIL_ADDRESS",
        "CA_SIN",
    ]



def test_phone_leniency_avoids_ipv4_false_positive():
    import phonenumbers

    from app.utils.pii_presidio import PRESIDIO_PHONE_LENIENCY

    text = "IPADDR: 192.168.1.254"
    regions = ("US", "UK", "DE", "FE", "IL", "IN", "CA", "BR")
    matches = [
        text[match.start : match.end]
        for region in regions
        for match in phonenumbers.PhoneNumberMatcher(
            text, region, leniency=PRESIDIO_PHONE_LENIENCY
        )
    ]
    assert matches == []


def test_phone_leniency_still_matches_canadian_numbers():
    import phonenumbers

    from app.utils.pii_presidio import PRESIDIO_PHONE_LENIENCY

    text = "Call 613-555-0199"
    regions = ("US", "UK", "DE", "FE", "IL", "IN", "CA", "BR")
    matches = {
        text[match.start : match.end]
        for region in regions
        for match in phonenumbers.PhoneNumberMatcher(
            text, region, leniency=PRESIDIO_PHONE_LENIENCY
        )
    }
    assert "613-555-0199" in matches


def test_presidio_engine_pool_size(monkeypatch):
    import app.utils.pii_presidio as presidio_mod

    monkeypatch.setattr(presidio_mod, "PRESIDIO_ENGINE_POOL_SIZE", 3)
    monkeypatch.setattr(presidio_mod, "PRESIDIO_ANONYMIZE_ENABLED", True)
    monkeypatch.setattr(presidio_mod, "_engine_pool", None)
    monkeypatch.setattr(presidio_mod, "_init_error", None)

    create_calls = {"count": 0}
    fake_engines = (object(), object())

    def fake_create():
        create_calls["count"] += 1
        return fake_engines

    monkeypatch.setattr(presidio_mod, "_create_engines", fake_create)

    presidio_mod._ensure_engine_pool()
    assert create_calls["count"] == 3
    assert presidio_mod._engine_pool.qsize() == 3
