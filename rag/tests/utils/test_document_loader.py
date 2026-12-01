import os
import sys
import types
import pytest
from PIL import Image, ImageDraw
from pptx import Presentation
from pptx.util import Inches

from app.utils.document_loader import (
    get_loader,
    clean_text,
    process_documents,
    SafeMsgLoader,
    SafePyPDFLoader,
    SafePptxLoader,
)
from langchain_core.documents import Document


def _write_text_pdf(path, text: str) -> None:
    fitz = pytest.importorskip("fitz")
    pdf = fitz.open()
    page = pdf.new_page()
    page.insert_text((72, 72), text)
    pdf.save(path)
    pdf.close()


def test_clean_text():
    text = "Hello\x00World"
    cleaned = clean_text(text)
    assert "\x00" not in cleaned
    assert cleaned == "HelloWorld"

def test_get_loader_text(tmp_path):
    # Create a temporary text file.
    file_path = tmp_path / "test.txt"
    file_path.write_text("Sample text")
    loader, known_type, file_ext = get_loader("test.txt", "text/plain", str(file_path))
    assert known_type is True
    assert file_ext == "txt"
    data = loader.load()
    # Check that data is loaded.
    assert data is not None

def test_process_documents():
    docs = [
        Document(page_content="Page 1 content", metadata={"source": "dummy.txt", "page": 1}),
        Document(page_content="Page 2 content", metadata={"source": "dummy.txt", "page": 2}),
    ]
    processed = process_documents(docs)
    assert "dummy.txt" in processed
    assert "# PAGE 1" in processed
    assert "# PAGE 2" in processed

def test_safe_pdf_loader_class():
    """Test that SafePyPDFLoader class can be instantiated"""
    from app.utils.document_loader import SafePyPDFLoader

    # Test instantiation
    loader = SafePyPDFLoader("dummy.pdf", extract_images=True)
    assert loader.filepath == "dummy.pdf"
    assert loader.extract_images == True
    assert loader._temp_filepath is None


def test_safe_pdf_loader_extracts_text_with_pymupdf(tmp_path):
    file_path = tmp_path / "text.pdf"
    _write_text_pdf(file_path, "PyMuPDF fast path text")

    loader = SafePyPDFLoader(str(file_path), extract_images=False)
    documents = loader.load()

    assert len(documents) == 1
    assert "PyMuPDF fast path text" in documents[0].page_content
    assert documents[0].metadata["source"] == str(file_path)
    assert documents[0].metadata["page"] == 0


def test_safe_pdf_loader_falls_back_to_pypdf_when_pymupdf_fails(monkeypatch):
    fallback_documents = [
        Document(
            page_content="Recovered by PyPDFLoader",
            metadata={"source": "fallback.pdf", "page": 0},
        )
    ]
    loader = SafePyPDFLoader("fallback.pdf", extract_images=False)

    def fail_pymupdf():
        raise RuntimeError("cannot open")

    monkeypatch.setattr(loader, "_load_with_pymupdf", fail_pymupdf)
    monkeypatch.setattr(loader, "_load_with_pypdf", lambda: fallback_documents)
    monkeypatch.setattr("app.utils.document_loader.OCR_FALLBACK_ENABLED", False)

    assert loader.load() == fallback_documents


def test_azure_document_intelligence_result_parses_pages():
    from app.utils import document_loader

    result = types.SimpleNamespace(
        pages=[
            types.SimpleNamespace(
                page_number=1,
                lines=[types.SimpleNamespace(content="First page text")],
            ),
            types.SimpleNamespace(
                page_number=2,
                lines=[types.SimpleNamespace(content="Second page text")],
            ),
        ],
    )

    documents = document_loader._azure_result_to_documents(result, "sample.pdf")

    assert [doc.page_content for doc in documents] == [
        "First page text",
        "Second page text",
    ]
    assert documents[0].metadata == {
        "source": "sample.pdf",
        "page": 0,
        "ocr_provider": "azure_document_intelligence",
    }
    assert documents[1].metadata["page"] == 1


def test_azure_document_intelligence_page_ranges():
    from app.utils import document_loader

    assert document_loader._page_ranges(0, 10) == []
    assert document_loader._page_ranges(1, 10) == ["1"]
    assert document_loader._page_ranges(23, 10) == ["1-10", "11-20", "21-23"]
    assert document_loader._page_ranges(3, 0) == ["1-3"]
    assert document_loader._page_ranges_from_indices({0, 1, 2, 5}) == ["1-3", "6"]


def test_azure_document_intelligence_page_batching(monkeypatch):
    from app.utils import document_loader

    calls = []

    def fake_analyze_subset(client, filepath, page_range):
        calls.append(page_range)
        page_number = int(page_range.split("-")[0])
        return [
            Document(
                page_content=f"text {page_range}",
                metadata={
                    "source": filepath,
                    "page": page_number - 1,
                    "ocr_provider": "azure_document_intelligence",
                },
            )
        ]

    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_PAGE_BATCH_SIZE", 10)
    monkeypatch.setattr(
        document_loader,
        "_analyze_pdf_page_subset_with_azure_document_intelligence",
        fake_analyze_subset,
    )

    documents = document_loader._load_pdf_with_azure_page_batches(
        object(), "sample.pdf", 23, reason="test"
    )

    assert calls == ["1-10", "11-20", "21-23"]
    assert [doc.page_content for doc in documents] == [
        "text 1-10",
        "text 11-20",
        "text 21-23",
    ]


def test_azure_document_intelligence_page_batching_raises_on_partial_failure(
    monkeypatch,
):
    from app.utils import document_loader

    def fake_analyze_subset(client, filepath, page_range):
        if page_range == "11-20":
            raise RuntimeError("service unavailable")
        page_number = int(page_range.split("-")[0])
        return [
            Document(
                page_content=f"text {page_range}",
                metadata={
                    "source": filepath,
                    "page": page_number - 1,
                    "ocr_provider": "azure_document_intelligence",
                },
            )
        ]

    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_PAGE_BATCH_SIZE", 10)
    monkeypatch.setattr(
        document_loader,
        "_analyze_pdf_page_subset_with_azure_document_intelligence",
        fake_analyze_subset,
    )

    with pytest.raises(
        document_loader.AzureDocumentIntelligencePageBatchError,
        match="11-20",
    ):
        document_loader._load_pdf_with_azure_page_batches(
            object(), "sample.pdf", 23, reason="test"
        )


def test_azure_document_intelligence_ocr_returns_empty_when_batch_fails(
    monkeypatch,
):
    from app.utils import document_loader

    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_ENABLED", True)
    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_MAX_FULL_DOC_PAGES", 20)
    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_PAGE_BATCH_SIZE", 10)
    monkeypatch.setattr(document_loader, "_get_pdf_page_count", lambda filepath: 23)
    monkeypatch.setattr(
        document_loader,
        "_get_azure_document_intelligence_client",
        lambda: object(),
    )
    monkeypatch.setattr(
        document_loader,
        "_load_pdf_with_azure_page_batches",
        lambda *args, **kwargs: (_ for _ in ()).throw(
            document_loader.AzureDocumentIntelligencePageBatchError("11-20")
        ),
    )

    assert document_loader._load_pdf_with_azure_document_intelligence_ocr("sample.pdf") == []


def test_azure_document_intelligence_uses_batches_for_large_pdf(monkeypatch):
    from app.utils import document_loader

    expected_documents = [
        Document(
            page_content="batched text",
            metadata={
                "source": "large.pdf",
                "page": 0,
                "ocr_provider": "azure_document_intelligence",
            },
        )
    ]

    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_ENABLED", True)
    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_MAX_FULL_DOC_PAGES", 20)
    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_PAGE_BATCH_SIZE", 10)
    monkeypatch.setattr(document_loader, "_get_pdf_page_count", lambda filepath: 58)
    monkeypatch.setattr(
        document_loader,
        "_get_azure_document_intelligence_client",
        lambda: object(),
    )
    monkeypatch.setattr(
        document_loader,
        "_load_pdf_with_azure_page_batches",
        lambda client, filepath, page_count, *, reason, page_ranges=None: expected_documents,
    )
    monkeypatch.setattr(
        document_loader,
        "_analyze_pdf_with_azure_document_intelligence",
        lambda client, filepath: (_ for _ in ()).throw(
            AssertionError("Full document OCR should not run for large PDFs")
        ),
    )

    assert (
        document_loader._load_pdf_with_azure_document_intelligence_ocr("large.pdf")
        == expected_documents
    )


def test_safe_pdf_loader_uses_azure_ocr_before_local_ocr(monkeypatch):
    from app.utils import document_loader

    loader = SafePyPDFLoader("scanned.pdf", extract_images=False)
    original_documents = [
        Document(page_content="", metadata={"source": "scanned.pdf", "page": 0})
    ]
    azure_documents = [
        Document(
            page_content="Recovered by Azure OCR",
            metadata={
                "source": "scanned.pdf",
                "page": 0,
                "ocr_provider": "azure_document_intelligence",
            },
        )
    ]

    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_ENABLED", True)
    monkeypatch.setattr(loader, "_load_with_pymupdf", lambda: original_documents)
    monkeypatch.setattr(
        document_loader,
        "_load_pdf_with_azure_document_intelligence_ocr",
        lambda filepath, page_indices=None: azure_documents,
    )
    monkeypatch.setattr(
        document_loader,
        "_load_pdf_with_ocr",
        lambda filepath, page_indices=None: (_ for _ in ()).throw(
            AssertionError("Local OCR should not run when Azure OCR succeeds")
        ),
    )

    assert loader.load() == azure_documents


def test_safe_pdf_loader_falls_back_to_local_ocr_when_azure_empty(monkeypatch):
    from app.utils import document_loader

    loader = SafePyPDFLoader("scanned.pdf", extract_images=False)
    original_documents = [
        Document(page_content="", metadata={"source": "scanned.pdf", "page": 0})
    ]
    local_ocr_documents = [
        Document(
            page_content="Local OCR text",
            metadata={"source": "scanned.pdf", "page": 0},
        )
    ]

    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_ENABLED", True)
    monkeypatch.setattr(loader, "_load_with_pymupdf", lambda: original_documents)
    monkeypatch.setattr(
        document_loader,
        "_load_pdf_with_azure_document_intelligence_ocr",
        lambda filepath, page_indices=None: [],
    )
    monkeypatch.setattr(
        document_loader,
        "_load_pdf_with_ocr",
        lambda filepath, page_indices=None: local_ocr_documents,
    )
    monkeypatch.setattr(
        document_loader,
        "_load_pdf_page_renders_with_ocr",
        lambda filepath, page_indices=None: [],
    )

    assert loader.load() == local_ocr_documents


def test_azure_document_intelligence_ocr_failure_returns_empty(monkeypatch):
    from app.utils import document_loader

    class FailingClient:
        def begin_analyze_document(self, model_id, body):
            raise RuntimeError("service unavailable")

    document_loader._get_azure_document_intelligence_client.cache_clear()
    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_ENABLED", True)
    monkeypatch.setattr(document_loader, "_get_pdf_page_count", lambda filepath: None)
    monkeypatch.setattr(
        document_loader,
        "_get_azure_document_intelligence_client",
        lambda: FailingClient(),
    )

    assert (
        document_loader._load_pdf_with_azure_document_intelligence_ocr("missing.pdf")
        == []
    )


def test_azure_document_intelligence_client_uses_api_key(monkeypatch):
    from app.utils import document_loader

    captured = {}

    class FakeAzureKeyCredential:
        def __init__(self, key):
            self.key = key

    class FakeDocumentIntelligenceClient:
        def __init__(self, *, endpoint, credential, **kwargs):
            captured["endpoint"] = endpoint
            captured["credential"] = credential
            captured["kwargs"] = kwargs

    monkeypatch.setitem(
        sys.modules,
        "azure.ai.documentintelligence",
        types.SimpleNamespace(
            DocumentIntelligenceClient=FakeDocumentIntelligenceClient
        ),
    )
    monkeypatch.setitem(
        sys.modules,
        "azure.core.credentials",
        types.SimpleNamespace(AzureKeyCredential=FakeAzureKeyCredential),
    )
    document_loader._get_azure_document_intelligence_client.cache_clear()
    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_ENABLED", True)
    monkeypatch.setattr(
        document_loader,
        "AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT",
        "https://example.cognitiveservices.azure.com",
    )
    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_API_KEY", "key")
    monkeypatch.setattr(
        document_loader, "AZURE_DOCUMENT_INTELLIGENCE_API_VERSION", "2024-11-30"
    )

    client = document_loader._get_azure_document_intelligence_client()

    assert isinstance(client, FakeDocumentIntelligenceClient)
    assert captured["endpoint"] == "https://example.cognitiveservices.azure.com"
    assert isinstance(captured["credential"], FakeAzureKeyCredential)
    assert captured["credential"].key == "key"
    assert captured["kwargs"] == {"api_version": "2024-11-30"}


def test_azure_document_intelligence_client_uses_default_credential(monkeypatch):
    from app.utils import document_loader

    captured = {}

    class FakeDefaultAzureCredential:
        pass

    class FakeDocumentIntelligenceClient:
        def __init__(self, *, endpoint, credential, **kwargs):
            captured["credential"] = credential

    monkeypatch.setitem(
        sys.modules,
        "azure.ai.documentintelligence",
        types.SimpleNamespace(
            DocumentIntelligenceClient=FakeDocumentIntelligenceClient
        ),
    )
    monkeypatch.setitem(
        sys.modules,
        "azure.identity",
        types.SimpleNamespace(DefaultAzureCredential=FakeDefaultAzureCredential),
    )
    document_loader._get_azure_document_intelligence_client.cache_clear()
    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_ENABLED", True)
    monkeypatch.setattr(
        document_loader,
        "AZURE_DOCUMENT_INTELLIGENCE_ENDPOINT",
        "https://example.cognitiveservices.azure.com",
    )
    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_API_KEY", "")
    monkeypatch.setattr(document_loader, "AZURE_DOCUMENT_INTELLIGENCE_API_VERSION", None)

    document_loader._get_azure_document_intelligence_client()

    assert isinstance(captured["credential"], FakeDefaultAzureCredential)


def test_pdf_embedded_image_ocr_skips_duplicate_xrefs(tmp_path, monkeypatch):
    fitz = pytest.importorskip("fitz")
    from app.utils import document_loader

    image_path = tmp_path / "image.png"
    image = Image.new("RGB", (100, 40), "white")
    draw = ImageDraw.Draw(image)
    draw.text((10, 10), "DUP", fill="black")
    image.save(image_path)

    file_path = tmp_path / "duplicate_images.pdf"
    pdf = fitz.open()
    page = pdf.new_page()
    rect_1 = fitz.Rect(10, 10, 110, 50)
    rect_2 = fitz.Rect(10, 70, 110, 110)
    page.insert_image(rect_1, filename=str(image_path))
    page.insert_image(rect_2, filename=str(image_path))
    pdf.save(file_path)
    pdf.close()

    calls = {"count": 0}

    def fake_ocr(image_bytes, *, context):
        calls["count"] += 1
        return "duplicate text", False

    monkeypatch.setattr(document_loader, "PDF_EMBEDDED_OCR_MIN_IMAGE_BYTES", 0)
    monkeypatch.setattr(document_loader, "_ocr_image_bytes_with_status", fake_ocr)

    documents = document_loader._load_pdf_with_ocr(str(file_path))

    assert calls["count"] == 1
    assert documents[0].page_content == "duplicate text"


def test_get_loader_pdf(tmp_path):
    """Test get_loader returns SafePyPDFLoader for PDF files"""
    # Create a dummy PDF file path (doesn't need to be real for this test)
    file_path = tmp_path / "test.pdf"
    file_path.write_text("dummy content")  # Not a real PDF, but that's OK for this test

    loader, known_type, file_ext = get_loader("test.pdf", "application/pdf", str(file_path))

    # Check that we get our SafePyPDFLoader
    from app.utils.document_loader import SafePyPDFLoader
    assert isinstance(loader, SafePyPDFLoader)
    assert known_type is True
    assert file_ext == "pdf"


def test_get_loader_pptx(tmp_path):
    file_path = tmp_path / "test.pptx"
    presentation = Presentation()
    presentation.save(file_path)

    loader, known_type, file_ext = get_loader(
        "test.pptx",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        str(file_path),
    )

    assert isinstance(loader, SafePptxLoader)
    assert known_type is True
    assert file_ext == "pptx"


def test_safe_pptx_loader_extracts_text(tmp_path):
    file_path = tmp_path / "slides.pptx"
    presentation = Presentation()
    slide = presentation.slides.add_slide(presentation.slide_layouts[6])
    textbox = slide.shapes.add_textbox(Inches(1), Inches(1), Inches(6), Inches(1.5))
    textbox.text_frame.text = "PowerPoint loader text"
    presentation.save(file_path)

    loader = SafePptxLoader(str(file_path))
    documents = loader.load()

    assert any("PowerPoint loader text" in doc.page_content for doc in documents)


def test_safe_pdf_loader_ocr_fallback(tmp_path):
    file_path = tmp_path / "image_only.pdf"
    image = Image.new("RGB", (1200, 300), "white")
    draw = ImageDraw.Draw(image)
    draw.text((50, 120), "HELLO PDF OCR FALLBACK", fill="black")
    image.save(file_path, "PDF", resolution=200.0)

    loader = SafePyPDFLoader(str(file_path), extract_images=False)
    documents = loader.load()
    extracted_text = " ".join(doc.page_content for doc in documents).upper().replace(" ", "")

    assert "HELLOPDFOCRFALLBACK" in extracted_text


def test_safe_pdf_loader_page_render_ocr_fallback(monkeypatch):
    loader = SafePyPDFLoader("outline_only.pdf", extract_images=False)
    original_documents = [
        Document(
            page_content="",
            metadata={"source": "outline_only.pdf", "page": 0, "page_image_count": 0},
        )
    ]
    embedded_image_ocr_documents = [
        Document(
            page_content="",
            metadata={"source": "outline_only.pdf", "page": 0, "ocr_image_error_count": 0},
        )
    ]
    page_render_ocr_documents = [
        Document(
            page_content="Recovered text from page render OCR",
            metadata={"source": "outline_only.pdf", "page": 0},
        )
    ]

    monkeypatch.setattr(loader, "_load_with_pymupdf", lambda: original_documents)
    monkeypatch.setattr(
        "app.utils.document_loader._load_pdf_with_ocr",
        lambda filepath, page_indices=None: embedded_image_ocr_documents,
    )
    monkeypatch.setattr(
        "app.utils.document_loader._load_pdf_page_renders_with_ocr",
        lambda filepath, page_indices=None: page_render_ocr_documents,
    )

    documents = loader.load()

    assert len(documents) == 1
    assert documents[0].page_content == "Recovered text from page render OCR"


def test_safe_pdf_loader_page_render_ocr_when_embedded_ocr_is_sparse(monkeypatch):
    loader = SafePyPDFLoader("mostly_scanned.pdf", extract_images=False)
    original_documents = [
        Document(
            page_content="",
            metadata={
                "source": "mostly_scanned.pdf",
                "page": i,
                "page_image_count": 1 if i == 0 else 0,
            },
        )
        for i in range(10)
    ]
    embedded_image_ocr_documents = [
        Document(
            page_content="small logo text" if i == 0 else "",
            metadata={
                "source": "mostly_scanned.pdf",
                "page": i,
                "ocr_image_error_count": 0,
            },
        )
        for i in range(10)
    ]
    page_render_ocr_documents = [
        Document(
            page_content="Recovered full page text",
            metadata={"source": "mostly_scanned.pdf", "page": i},
        )
        for i in range(10)
    ]

    monkeypatch.setattr(loader, "_load_with_pymupdf", lambda: original_documents)
    monkeypatch.setattr(
        "app.utils.document_loader._load_pdf_with_ocr",
        lambda filepath, page_indices=None: embedded_image_ocr_documents,
    )
    monkeypatch.setattr(
        "app.utils.document_loader._load_pdf_page_renders_with_ocr",
        lambda filepath, page_indices=None: page_render_ocr_documents,
    )

    documents = loader.load()

    assert len(documents) == 10
    assert "small logo text" in documents[0].page_content
    assert "Recovered full page text" in documents[0].page_content
    assert all(
        "Recovered full page text" in doc.page_content for doc in documents[1:]
    )


def test_safe_pdf_loader_merges_native_text_with_embedded_image_ocr(monkeypatch):
    from app.utils import document_loader

    loader = SafePyPDFLoader("mixed.pdf", extract_images=False)
    original_documents = [
        Document(
            page_content="Native PDF text with enough selectable content to avoid sparse-page fallback.",
            metadata={"source": "mixed.pdf", "page": 0, "page_image_count": 1},
        )
    ]
    embedded_image_ocr_documents = [
        Document(
            page_content="Text recovered from image content that was not present in the text layer.",
            metadata={"source": "mixed.pdf", "page": 0, "ocr_image_error_count": 0},
        )
    ]

    render_calls = {"count": 0}

    def fake_render(filepath, page_indices=None):
        render_calls["count"] += 1
        return [
            Document(
                page_content="",
                metadata={"source": "mixed.pdf", "page": 0},
            )
        ]

    monkeypatch.setattr(document_loader, "PDF_EMBEDDED_OCR_SUPPLEMENT_TEXT_PAGES", True)
    monkeypatch.setattr(loader, "_load_with_pymupdf", lambda: original_documents)
    monkeypatch.setattr(
        "app.utils.document_loader._load_pdf_with_ocr",
        lambda filepath, page_indices=None: embedded_image_ocr_documents,
    )
    monkeypatch.setattr(
        "app.utils.document_loader._load_pdf_page_renders_with_ocr",
        fake_render,
    )

    documents = loader.load()

    assert len(documents) == 1
    assert "Native PDF text" in documents[0].page_content
    assert "Text recovered from image" in documents[0].page_content
    assert render_calls["count"] == 0


def test_safe_pdf_loader_skips_embedded_image_ocr_for_text_rich_pages(monkeypatch):
    from app.utils import document_loader

    loader = SafePyPDFLoader("text_rich.pdf", extract_images=False)
    original_documents = [
        Document(
            page_content="Native PDF text with enough selectable content to avoid embedded image OCR.",
            metadata={"source": "text_rich.pdf", "page": 0, "page_image_count": 1},
        )
    ]
    embedded_calls = {"count": 0}

    def fake_embedded_ocr(filepath, page_indices=None):
        embedded_calls["count"] += 1
        return [
            Document(
                page_content="Text recovered from image",
                metadata={"source": "text_rich.pdf", "page": 0, "ocr_image_error_count": 0},
            )
        ]

    monkeypatch.setattr(document_loader, "PDF_EMBEDDED_OCR_SUPPLEMENT_TEXT_PAGES", False)
    monkeypatch.setattr(loader, "_load_with_pymupdf", lambda: original_documents)
    monkeypatch.setattr("app.utils.document_loader._load_pdf_with_ocr", fake_embedded_ocr)
    monkeypatch.setattr(
        "app.utils.document_loader._load_pdf_page_renders_with_ocr",
        lambda filepath, page_indices=None: [],
    )

    documents = loader.load()

    assert embedded_calls["count"] == 0
    assert documents[0].page_content == original_documents[0].page_content


def test_safe_pdf_loader_page_render_ocr_when_embedded_image_ocr_errors(monkeypatch):
    from app.utils import document_loader

    loader = SafePyPDFLoader("image_error.pdf", extract_images=False)
    original_documents = [
        Document(
            page_content="Native text on the page",
            metadata={"source": "image_error.pdf", "page": 0, "page_image_count": 1},
        )
    ]
    embedded_image_ocr_documents = [
        Document(
            page_content="",
            metadata={
                "source": "image_error.pdf",
                "page": 0,
                "ocr_image_error_count": 1,
            },
        )
    ]
    page_render_ocr_documents = [
        Document(
            page_content="Native text on the page and image text from render OCR",
            metadata={"source": "image_error.pdf", "page": 0},
        )
    ]
    render_args = {"page_indices": None}

    def fake_render(filepath, page_indices=None):
        render_args["page_indices"] = page_indices
        return page_render_ocr_documents

    monkeypatch.setattr(document_loader, "PDF_EMBEDDED_OCR_SUPPLEMENT_TEXT_PAGES", True)
    monkeypatch.setattr(loader, "_load_with_pymupdf", lambda: original_documents)
    monkeypatch.setattr(
        "app.utils.document_loader._load_pdf_with_ocr",
        lambda filepath, page_indices=None: embedded_image_ocr_documents,
    )
    monkeypatch.setattr(
        "app.utils.document_loader._load_pdf_page_renders_with_ocr",
        fake_render,
    )

    documents = loader.load()

    assert render_args["page_indices"] == {0}
    assert "image text from render OCR" in documents[0].page_content


class _FakeMsgRecipient:
    """Minimal stand-in for an oxmsg Recipient used by SafeMsgLoader tests."""

    def __init__(self, name: str, email_address: str):
        self.name = name
        self.email_address = email_address


class _FakeMsgAttachment:
    """Minimal stand-in for an oxmsg Attachment used by SafeMsgLoader tests."""

    def __init__(self, file_name: str):
        self.file_name = file_name


class _FakeOutlookMessage:
    """Minimal oxmsg Message stand-in to exercise SafeMsgLoader without a real .msg fixture."""

    def __init__(
        self,
        *,
        subject="",
        sender="",
        recipients=None,
        body="",
        sent_date=None,
        attachments=None,
        message_headers=None,
    ):
        self.subject = subject
        self.sender = sender
        self.recipients = recipients or []
        self.body = body
        self.sent_date = sent_date
        self.attachments = attachments or []
        self.message_headers = message_headers or {}


def test_get_loader_msg_returns_safe_msg_loader(tmp_path):
    """get_loader dispatches Outlook .msg uploads to SafeMsgLoader."""
    file_path = tmp_path / "email.msg"
    # SafeMsgLoader defers parsing to load(), so an empty placeholder is fine here.
    file_path.write_bytes(b"")

    loader, known_type, file_ext = get_loader(
        "email.msg", "application/vnd.ms-outlook", str(file_path)
    )

    assert isinstance(loader, SafeMsgLoader)
    assert known_type is True
    assert file_ext == "msg"


def test_get_loader_msg_by_extension_when_content_type_missing(tmp_path):
    """Even with an unknown MIME, a .msg extension routes to SafeMsgLoader."""
    file_path = tmp_path / "email.msg"
    file_path.write_bytes(b"")

    loader, known_type, file_ext = get_loader(
        "email.msg", "application/octet-stream", str(file_path)
    )

    assert isinstance(loader, SafeMsgLoader)
    assert known_type is True
    assert file_ext == "msg"


def test_build_msg_header_block_includes_headers_recipients_and_attachments():
    """Header block surfaces subject, participants, date, and attachment names."""
    from datetime import datetime, timezone

    from app.utils.document_loader import _build_msg_header_block

    sent_date = datetime(2025, 1, 15, 10, 30, 0, tzinfo=timezone.utc)
    fake_msg = _FakeOutlookMessage(
        subject="Quarterly review",
        sender="alice@example.com",
        recipients=[
            _FakeMsgRecipient("Bob", "bob@example.com"),
            _FakeMsgRecipient("", "carol@example.com"),
        ],
        sent_date=sent_date,
        attachments=[_FakeMsgAttachment("agenda.pdf")],
        message_headers={"Cc": "dave@example.com", "Bcc": "eve@example.com"},
    )

    header_block, metadata = _build_msg_header_block(fake_msg)

    assert "Subject: Quarterly review" in header_block
    assert "From: alice@example.com" in header_block
    assert "To: Bob <bob@example.com>, carol@example.com" in header_block
    assert "Cc: dave@example.com" in header_block
    assert "Bcc: eve@example.com" in header_block
    assert "Date: 2025-01-15T10:30:00+00:00" in header_block
    assert "Attachments: agenda.pdf" in header_block

    assert metadata["subject"] == "Quarterly review"
    assert metadata["sender"] == "alice@example.com"
    assert metadata["recipients"] == "Bob <bob@example.com>, carol@example.com"
    assert metadata["cc"] == "dave@example.com"
    assert metadata["bcc"] == "eve@example.com"
    assert metadata["sent_date"] == "2025-01-15T10:30:00+00:00"
    assert metadata["attachment_count"] == 1
    assert metadata["attachment_filenames"] == ["agenda.pdf"]


def test_safe_msg_loader_uses_extract_msg_primary_path(monkeypatch):
    """SafeMsgLoader returns documents produced by the extract-msg primary path."""
    from app.utils import document_loader

    primary_documents = [
        Document(
            page_content="Subject: Hello\n\nHi team",
            metadata={
                "source": "/tmp/email.msg",
                "content_type": "outlook_msg",
                "msg_depth": 0,
            },
        )
    ]

    monkeypatch.setattr(
        document_loader,
        "_load_msg_with_extract_msg",
        lambda filepath, max_depth=document_loader.MSG_MAX_RECURSION_DEPTH: primary_documents,
    )

    loader = SafeMsgLoader("/tmp/email.msg")
    documents = loader.load()

    assert documents == primary_documents


def test_safe_msg_loader_falls_back_to_oxmsg_when_extract_msg_fails(monkeypatch):
    """If extract-msg raises, SafeMsgLoader retries with the oxmsg path."""
    from app.utils import document_loader

    oxmsg_documents = [
        Document(
            page_content="Subject: Hi\n\nBody",
            metadata={"source": "/tmp/email.msg", "content_type": "outlook_msg"},
        )
    ]

    def fail_extract_msg(filepath, max_depth=document_loader.MSG_MAX_RECURSION_DEPTH):
        raise RuntimeError("extract-msg cannot parse this file")

    monkeypatch.setattr(
        document_loader, "_load_msg_with_extract_msg", fail_extract_msg
    )
    monkeypatch.setattr(
        document_loader, "_load_msg_with_oxmsg", lambda filepath: oxmsg_documents
    )

    loader = SafeMsgLoader("/tmp/email.msg")
    documents = loader.load()

    assert documents == oxmsg_documents


def test_safe_msg_loader_falls_back_to_unstructured_when_both_primary_and_oxmsg_fail(
    monkeypatch,
):
    """When both extract-msg and oxmsg fail, the loader falls back to UnstructuredEmailLoader."""
    from app.utils import document_loader

    fallback_documents = [
        Document(
            page_content="Recovered via UnstructuredEmailLoader",
            metadata={"source": "broken.msg"},
        )
    ]

    def fail_extract_msg(filepath, max_depth=document_loader.MSG_MAX_RECURSION_DEPTH):
        raise RuntimeError("extract-msg failure")

    def fail_oxmsg(filepath):
        raise RuntimeError("oxmsg failure")

    class _FakeUnstructuredEmailLoader:
        def __init__(self, filepath, mode="single"):
            self.filepath = filepath
            self.mode = mode

        def load(self):
            return fallback_documents

    monkeypatch.setattr(
        document_loader, "_load_msg_with_extract_msg", fail_extract_msg
    )
    monkeypatch.setattr(document_loader, "_load_msg_with_oxmsg", fail_oxmsg)
    monkeypatch.setattr(
        document_loader, "UnstructuredEmailLoader", _FakeUnstructuredEmailLoader
    )

    loader = SafeMsgLoader("/tmp/broken.msg")
    documents = loader.load()

    assert documents == fallback_documents


def test_safe_msg_loader_falls_through_when_primary_paths_return_empty_text(monkeypatch):
    """Empty bodies from extract-msg AND oxmsg trigger the Unstructured fallback."""
    from app.utils import document_loader

    fallback_documents = [
        Document(
            page_content="HTML body recovered by UnstructuredEmailLoader",
            metadata={"source": "html_only.msg"},
        )
    ]

    monkeypatch.setattr(
        document_loader,
        "_load_msg_with_extract_msg",
        lambda filepath, max_depth=document_loader.MSG_MAX_RECURSION_DEPTH: [
            Document(page_content="   ", metadata={"source": filepath})
        ],
    )
    monkeypatch.setattr(
        document_loader,
        "_load_msg_with_oxmsg",
        lambda filepath: [Document(page_content="", metadata={"source": filepath})],
    )

    class _FakeUnstructuredEmailLoader:
        def __init__(self, filepath, mode="single"):
            self.filepath = filepath
            self.mode = mode

        def load(self):
            return fallback_documents

    monkeypatch.setattr(
        document_loader, "UnstructuredEmailLoader", _FakeUnstructuredEmailLoader
    )

    loader = SafeMsgLoader("/tmp/html_only.msg")
    documents = loader.load()

    assert documents == fallback_documents


class _FakeExtractMsgAttachment:
    """Minimal stand-in for an extract-msg ``Attachment`` (binary file)."""

    def __init__(self, *, long_filename, data, mimetype=None, short_filename=None):
        self.longFilename = long_filename
        self.shortFilename = short_filename or long_filename
        self.mimetype = mimetype
        self.data = data
        # Mirror extract-msg's enum-ish ``type`` attribute. Anything that does
        # not end in "MSG" routes through the binary-attachment path.
        self.type = type("AttachmentType", (), {"name": "DATA"})()


class _FakeEmbeddedMsgAttachment:
    """Minimal stand-in for an extract-msg ``EmbeddedMsgAttachment``.

    The recursive walker recognises embedded messages either via isinstance()
    (when the real class is importable) or by inspecting ``type.name`` and the
    shape of ``data``. The fake covers the latter so we can exercise the
    recursion without spinning up a real .msg fixture.
    """

    def __init__(self, *, name, inner_msg):
        self.longFilename = None
        self.shortFilename = name
        self.mimetype = None
        self.data = inner_msg
        self.type = type("AttachmentType", (), {"name": "MSG"})()


class _FakeExtractMsgMessage:
    """Minimal extract-msg ``Message`` stand-in for SafeMsgLoader recursion tests."""

    def __init__(
        self,
        *,
        subject="",
        sender="",
        to=None,
        cc=None,
        bcc=None,
        body="",
        date=None,
        attachments=None,
        html_body=None,
    ):
        self.subject = subject
        self.sender = sender
        self.to = to
        self.cc = cc
        self.bcc = bcc
        self.body = body
        self.date = date
        self.attachments = attachments or []
        self.htmlBody = html_body

    def close(self):
        pass


def test_walk_extract_msg_message_extracts_top_level_body_and_metadata():
    """Top-level message produces a document with header block and message metadata."""
    from datetime import datetime, timezone

    from app.utils.document_loader import _walk_extract_msg_message

    msg = _FakeExtractMsgMessage(
        subject="Status update",
        sender="alice@example.com",
        to="bob@example.com",
        body="All good on my end.",
        date=datetime(2026, 6, 3, 14, 57, 0, tzinfo=timezone.utc),
    )

    documents: list[Document] = []
    _walk_extract_msg_message(
        msg,
        documents=documents,
        source="/tmp/email.msg",
        breadcrumbs=[],
        depth=0,
        max_depth=5,
    )

    assert len(documents) == 1
    doc = documents[0]
    assert "Subject: Status update" in doc.page_content
    assert "From: alice@example.com" in doc.page_content
    assert "All good on my end." in doc.page_content
    assert doc.metadata["content_type"] == "outlook_msg"
    assert doc.metadata["msg_depth"] == 0
    assert doc.metadata["source"] == "/tmp/email.msg"
    assert doc.metadata["subject"] == "Status update"
    assert doc.metadata["sent_date"] == "2026-06-03T14:57:00+00:00"
    assert doc.metadata["msg_breadcrumbs"] == "Status update"


def test_walk_extract_msg_message_recurses_into_embedded_messages_and_attachments(
    monkeypatch,
):
    """A message with an embedded msg + binary attachment yields one Document per leaf."""
    from app.utils import document_loader
    from app.utils.document_loader import _walk_extract_msg_message

    # Inner embedded message contains a single PDF binary attachment.
    inner_pdf_bytes = b"%PDF-1.4 fake bytes"
    inner_pdf_attachment = _FakeExtractMsgAttachment(
        long_filename="report.pdf",
        data=inner_pdf_bytes,
        mimetype="application/pdf",
    )
    inner_msg = _FakeExtractMsgMessage(
        subject="Inner subject",
        sender="carol@example.com",
        to="dave@example.com",
        body="Inner body text.",
        attachments=[inner_pdf_attachment],
    )

    embedded_attachment = _FakeEmbeddedMsgAttachment(
        name="Inner email.msg",
        inner_msg=inner_msg,
    )

    parent_msg = _FakeExtractMsgMessage(
        subject="Parent subject",
        sender="alice@example.com",
        to="bob@example.com",
        body="Parent body text.",
        attachments=[embedded_attachment],
    )

    # Stub the attachment loader so we don't actually need a working PDF parser.
    captured_calls: list[dict] = []

    class _FakeAttachmentLoader:
        def __init__(self, filename, content_type, filepath):
            self.filename = filename
            self.content_type = content_type
            self.filepath = filepath

        def load(self):
            captured_calls.append(
                {
                    "filename": self.filename,
                    "content_type": self.content_type,
                    "filepath": self.filepath,
                }
            )
            with open(self.filepath, "rb") as fh:
                payload = fh.read()
            return [
                Document(
                    page_content=f"PDF[{payload.decode('latin-1')[:5]}] extracted text",
                    metadata={"source": self.filepath, "page": 1},
                )
            ]

    def fake_get_loader(filename, content_type, filepath):
        return _FakeAttachmentLoader(filename, content_type, filepath), True, "pdf"

    monkeypatch.setattr(document_loader, "get_loader", fake_get_loader)

    documents: list[Document] = []
    _walk_extract_msg_message(
        parent_msg,
        documents=documents,
        source="/tmp/parent.msg",
        breadcrumbs=[],
        depth=0,
        max_depth=5,
    )

    # 1 parent + 1 embedded message body + 1 attachment text = 3 documents.
    assert len(documents) == 3
    parent_doc, embedded_doc, attachment_doc = documents

    assert parent_doc.metadata["content_type"] == "outlook_msg"
    assert parent_doc.metadata["msg_depth"] == 0
    assert "Parent body text." in parent_doc.page_content

    assert embedded_doc.metadata["content_type"] == "outlook_msg_embedded"
    assert embedded_doc.metadata["msg_depth"] == 1
    assert embedded_doc.metadata["msg_breadcrumbs"] == "Parent subject > Inner subject"
    assert "Inner body text." in embedded_doc.page_content
    assert embedded_doc.metadata["subject"] == "Inner subject"

    assert attachment_doc.metadata["content_type"] == "outlook_msg_attachment"
    assert attachment_doc.metadata["attachment_filename"] == "report.pdf"
    assert attachment_doc.metadata["msg_depth"] == 2
    assert attachment_doc.metadata["msg_breadcrumbs"] == (
        "Parent subject > Inner subject > report.pdf"
    )
    assert attachment_doc.metadata["source"] == "/tmp/parent.msg"
    assert "PDF[%PDF-" in attachment_doc.page_content

    # The attachment loader should have been handed a real on-disk temp file
    # whose suffix matches the attachment extension so dispatch by extension works.
    assert len(captured_calls) == 1
    assert captured_calls[0]["filename"] == "report.pdf"
    assert captured_calls[0]["content_type"] == "application/pdf"
    assert captured_calls[0]["filepath"].endswith(".pdf")


def test_walk_extract_msg_message_respects_max_depth(monkeypatch):
    """Messages deeper than ``max_depth`` are skipped instead of recursed forever."""
    from app.utils.document_loader import _walk_extract_msg_message

    # Build a message that embeds itself to simulate runaway recursion.
    self_referential_msg = _FakeExtractMsgMessage(
        subject="Loop", sender="x@example.com", body="Body", attachments=[]
    )
    embedded = _FakeEmbeddedMsgAttachment(
        name="loop.msg", inner_msg=self_referential_msg
    )
    self_referential_msg.attachments = [embedded]

    documents: list[Document] = []
    _walk_extract_msg_message(
        self_referential_msg,
        documents=documents,
        source="/tmp/loop.msg",
        breadcrumbs=[],
        depth=0,
        max_depth=2,
    )

    # depth 0 (root) + depth 1 (first nested) + depth 2 (second nested) = 3
    # The fourth would exceed max_depth and be skipped.
    assert len(documents) == 3
    assert [doc.metadata["msg_depth"] for doc in documents] == [0, 1, 2]


def test_walk_extract_msg_attachment_skips_non_binary_attachments():
    """Signed/broken/unsupported attachments without bytes are skipped, not parsed."""
    from app.utils.document_loader import _walk_extract_msg_attachment

    attachment = _FakeExtractMsgAttachment(
        long_filename="signature.p7s",
        data=None,
        mimetype="application/pkcs7-signature",
    )

    documents: list[Document] = []
    _walk_extract_msg_attachment(
        attachment,
        index=0,
        documents=documents,
        source="/tmp/email.msg",
        breadcrumbs=["Parent"],
        depth=1,
        max_depth=5,
    )

    assert documents == []
