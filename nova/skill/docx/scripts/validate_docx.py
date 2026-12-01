#!/usr/bin/env python3
"""Structurally validate a DOCX file without claiming rendered fidelity."""

import argparse
import zipfile
from pathlib import Path
from xml.etree import ElementTree

from docx import Document


REQUIRED_PARTS = {
    "[Content_Types].xml",
    "_rels/.rels",
    "word/document.xml",
}
WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
DRAWING_NS = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"


def validate(path: Path) -> None:
    if path.suffix.lower() != ".docx":
        raise ValueError("Expected a .docx file")
    with zipfile.ZipFile(path) as archive:
        names = set(archive.namelist())
        missing = REQUIRED_PARTS - names
        if missing:
            raise ValueError(f"Missing required OOXML parts: {sorted(missing)}")
        for name in names:
            if name.endswith(".xml") or name.endswith(".rels"):
                ElementTree.fromstring(archive.read(name))
        document_xml = ElementTree.fromstring(archive.read("word/document.xml"))

    document = Document(path)
    document_title = (document.core_properties.title or "").strip()
    headings = [
        paragraph.style.name
        for paragraph in document.paragraphs
        if paragraph.style is not None and paragraph.style.name.startswith("Heading")
    ]
    drawings = document_xml.findall(f".//{{{DRAWING_NS}}}docPr")
    drawings_without_description = sum(
        1
        for drawing in drawings
        if not (drawing.get("descr", "").strip() or drawing.get("title", "").strip())
    )
    merged_markers = len(document_xml.findall(f".//{{{WORD_NS}}}gridSpan")) + len(
        document_xml.findall(f".//{{{WORD_NS}}}vMerge")
    )
    warnings = []
    if not document_title:
        warnings.append("Document core title is empty.")
    if document.paragraphs and not headings:
        warnings.append("No built-in Heading styles were detected; confirm the document structure.")
    if drawings_without_description:
        warnings.append(
            f"{drawings_without_description} drawing(s) have no detectable description; "
            "confirm alt text or decorative status in Word."
        )
    if merged_markers:
        warnings.append(
            f"{merged_markers} table merge marker(s) were detected; "
            "confirm table headers and reading order."
        )

    print(
        {
            "path": str(path),
            "title": document_title,
            "paragraphs": len(document.paragraphs),
            "heading_structure": headings,
            "tables": len(document.tables),
            "drawings": len(drawings),
            "drawings_without_description": drawings_without_description,
            "merged_table_markers": merged_markers,
        }
    )
    for warning in warnings:
        print(f"WARNING: {warning}")
    print(
        "Manual review: run Microsoft Word Accessibility Checker and inspect the rendered layout."
    )


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("path", type=Path)
    args = parser.parse_args()
    validate(args.path)
    print(f"Structurally valid DOCX: {args.path}")


if __name__ == "__main__":
    main()
