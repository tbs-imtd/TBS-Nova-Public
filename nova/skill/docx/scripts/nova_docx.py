#!/usr/bin/env python3
"""Thin python-docx wrappers for accessible Word deliverables, with the OOXML plumbing built in.

Everything returned is a plain python-docx object, so dropping to the library for anything the
helpers do not cover is safe. The helpers guarantee the SKILL.md accessibility rules: a descriptive
core title, built-in heading styles, table header rows that repeat across pages, real cell margins,
non-colour-only emphasis, and a reopen-and-validate step on save.

Usage:
    import sys; sys.path.insert(0, '/mnt/data/docx/scripts')
    import nova_docx as nd
"""

from __future__ import annotations

import contextlib
import inspect
import io
import sys
from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Pt, RGBColor, Twips

__all__ = [
    "doc",
    "heading",
    "para",
    "bullets",
    "table",
    "page_numbers",
    "alt_text",
    "bilingual_section",
    "set_repeat_table_header",
    "set_cell_margins",
    "shade",
    "finish",
    "help",
]

HEADER_FILL = "1F3B57"
HEADER_TEXT = "FFFFFF"
BODY_FONT = "Calibri"


def _set_element(parent, tag: str):
    """Return the child element named tag under parent, creating and appending it when absent."""
    existing = parent.find(qn(tag))
    if existing is not None:
        return existing
    element = OxmlElement(tag)
    parent.append(element)
    return element


def doc(title: str, lang: str = "en-CA"):
    """Create a Document with the core title set and Normal styled Calibri in lang; returns the Document."""
    document = Document()
    document.core_properties.title = title
    document.core_properties.language = lang
    normal = document.styles["Normal"]
    normal.font.name = BODY_FONT
    normal.font.size = Pt(11)
    rpr = normal.element.get_or_add_rPr()
    fonts = _set_element(rpr, "w:rFonts")
    for attribute in ("w:ascii", "w:hAnsi", "w:cs"):
        fonts.set(qn(attribute), BODY_FONT)
    language = _set_element(rpr, "w:lang")
    language.set(qn("w:val"), lang)
    return document


def heading(document, text: str, level: int = 1):
    """Add a built-in Heading {level} paragraph (level 0 is Title); returns the paragraph."""
    return document.add_heading(str(text), level=level)


def para(document, text: str, style: str | None = None):
    """Add one body paragraph, optionally in a named style; returns the paragraph."""
    return document.add_paragraph(str(text), style=style)


def bullets(document, items, style: str = "List Bullet") -> list:
    """Add one list paragraph per item using a real list style, never a typed dash; returns them."""
    return [document.add_paragraph(str(item), style=style) for item in items]


def set_repeat_table_header(row) -> None:
    """Mark a table row as a header row that repeats on every page (w:tblHeader)."""
    tr_pr = row._tr.get_or_add_trPr()
    header = _set_element(tr_pr, "w:tblHeader")
    header.set(qn("w:val"), "true")


def set_cell_margins(cell, top: int = 60, start: int = 90, bottom: int = 60, end: int = 90) -> None:
    """Set a cell's internal margins in twentieths of a point (dxa) so text is not flush to the rule."""
    tc_pr = cell._tc.get_or_add_tcPr()
    margins = _set_element(tc_pr, "w:tcMar")
    for tag, value in (("w:top", top), ("w:start", start), ("w:bottom", bottom), ("w:end", end)):
        element = _set_element(margins, tag)
        element.set(qn("w:w"), str(value))
        element.set(qn("w:type"), "dxa")


def shade(cell, fill: str) -> None:
    """Apply a solid background fill (six hex digits, no '#') to a table cell."""
    tc_pr = cell._tc.get_or_add_tcPr()
    shading = _set_element(tc_pr, "w:shd")
    shading.set(qn("w:val"), "clear")
    shading.set(qn("w:color"), "auto")
    shading.set(qn("w:fill"), fill.lstrip("#"))


def table(document, rows, header: bool = True, widths=None, style: str = "Table Grid"):
    """Add a simple table with a repeating shaded header row, cell margins and no merges; returns it."""
    data = [list(row) for row in rows]
    if not data:
        raise ValueError("table() needs at least one row")
    columns = max(len(row) for row in data)
    word_table = document.add_table(rows=len(data), cols=columns)
    word_table.style = style
    word_table.alignment = WD_TABLE_ALIGNMENT.LEFT
    for row_index, values in enumerate(data):
        for column_index in range(columns):
            cell = word_table.cell(row_index, column_index)
            value = values[column_index] if column_index < len(values) else ""
            cell.text = "" if value is None else str(value)
            set_cell_margins(cell)
            if header and row_index == 0:
                shade(cell, HEADER_FILL)
                for paragraph in cell.paragraphs:
                    for run in paragraph.runs:
                        run.bold = True
                        run.font.name = BODY_FONT
                        run.font.color.rgb = RGBColor.from_string(HEADER_TEXT)
    if header:
        set_repeat_table_header(word_table.rows[0])
    if widths:
        for column_index, width in enumerate(widths[:columns]):
            for cell in word_table.columns[column_index].cells:
                cell.width = Twips(int(width))
    return word_table


def page_numbers(section, prefix: str = "Page ") -> None:
    """Add a centred 'Page X of Y' PAGE/NUMPAGES field to a section's primary footer."""
    paragraph = section.footer.paragraphs[0] if section.footer.paragraphs else section.footer.add_paragraph()
    paragraph.alignment = WD_ALIGN_PARAGRAPH.CENTER
    for child in list(paragraph.runs):
        child.text = ""
    run = paragraph.add_run(prefix)
    for instruction, tail in (("PAGE", " of "), ("NUMPAGES", "")):
        field = paragraph.add_run()
        begin = OxmlElement("w:fldChar")
        begin.set(qn("w:fldCharType"), "begin")
        instr = OxmlElement("w:instrText")
        instr.set(qn("xml:space"), "preserve")
        instr.text = f" {instruction} "
        end = OxmlElement("w:fldChar")
        end.set(qn("w:fldCharType"), "end")
        field._r.append(begin)
        field._r.append(instr)
        field._r.append(end)
        if tail:
            paragraph.add_run(tail)
    return run


def alt_text(picture, desc: str) -> None:
    """Set the alt-text description (and title) on an inline picture so screen readers announce it."""
    doc_pr = picture._inline.docPr
    doc_pr.set("descr", str(desc))
    if not doc_pr.get("title"):
        doc_pr.set("title", str(desc)[:255])


def bilingual_section(document, en_paragraphs, fr_paragraphs, en_heading: str = "English", fr_heading: str = "Français", level: int = 1) -> None:
    """Write equal-prominence English then French blocks, each under its own built-in heading."""
    for title, paragraphs in ((en_heading, en_paragraphs), (fr_heading, fr_paragraphs)):
        heading(document, title, level=level)
        for text in paragraphs:
            para(document, text)


def _run_validator(path: Path) -> list[str]:
    """Run the bundled validate_docx.py logic on a saved file and return its warnings/errors as findings."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import validate_docx  # noqa: PLC0415  (same directory; imported lazily so import order is free)

    findings: list[str] = []
    buffer = io.StringIO()
    try:
        with contextlib.redirect_stdout(buffer):
            validate_docx.validate(path)
    except Exception as error:  # validate_docx raises on structural rejections
        findings.append(f"validate_docx: {error}")
    for line in buffer.getvalue().splitlines():
        if line.startswith("WARNING:"):
            findings.append(line[len("WARNING:") :].strip())
    return findings


def finish(document, path, quiet: bool = False) -> list[str]:
    """Save, reopen to prove the file loads, run validate_docx.py, print and return the findings list."""
    target = Path(path)
    if not (document.core_properties.title or "").strip():
        document.core_properties.title = target.stem
    document.save(target)
    Document(target)  # reopen: proves the package parses before anything is reported
    findings = _run_validator(target)
    if not quiet:
        if findings:
            print(f"{len(findings)} finding(s) for {target}:")
            for finding in findings:
                print(f"  - {finding}")
        else:
            print(f"No findings: {target} reopened and validated cleanly.")
        print("Run Microsoft Word Accessibility Checker and review the rendered layout before release.")
    return findings


def _fallback_index() -> str:
    """Return a signature index built from this module's own docstrings when API.md is missing."""
    lines = [f"# {Path(__file__).stem} API"]
    for name in __all__:
        obj = globals().get(name)
        if not callable(obj):
            continue
        doc = (obj.__doc__ or "").strip().splitlines()
        lines.append(f"- `{name}{inspect.signature(obj)}` - {doc[0] if doc else ''}")
    return "\n".join(lines)


def _entry(name: str) -> str:
    """Return one helper's signature and full docstring, or the available names when it is unknown."""
    key = str(name).strip().rstrip("()").split(".")[-1]
    obj = globals().get(key)
    if key not in __all__ or obj is None:
        return f"Unknown helper {key!r}. Available: {', '.join(__all__)}"
    if not callable(obj):
        keys = ", ".join(sorted(obj)) if isinstance(obj, dict) else ""
        return f"{key}: {type(obj).__name__}" + (f"; keys: {keys}" if keys else "")
    return f"{key}{inspect.signature(obj)}\n{inspect.getdoc(obj) or ''}".rstrip()


def help(name: str | None = None) -> str:  # noqa: A001  (the module-level name is the point: nd.help())
    """Print and return the skill's helper API index (scripts/API.md); pass a name for one entry only.

    nd.help() prints every signature; nd.help('table') prints that helper's signature and
    full docstring, and an unknown name prints the available ones. Never read the module source.
    """
    if name is not None:
        text = _entry(name)
        print(text)
        return text
    index = Path(__file__).resolve().parent / "API.md"
    text = index.read_text(encoding="utf-8").rstrip() if index.exists() else _fallback_index()
    print(text)
    return text
