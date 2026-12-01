#!/usr/bin/env python3
"""Print structural PDF information using the installed PyPDF2 package."""

import argparse
from pathlib import Path

from PyPDF2 import PdfReader


def resolve(value: object) -> object:
    return value.get_object() if hasattr(value, "get_object") else value


def read_pdf_boolean(value: object) -> bool:
    resolved = resolve(value)
    wrapped_value = getattr(resolved, "value", resolved)
    return wrapped_value if isinstance(wrapped_value, bool) else False


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("path", type=Path)
    args = parser.parse_args()
    reader = PdfReader(str(args.path))
    fields = reader.get_fields() or {}
    root = resolve(reader.trailer["/Root"])
    mark_info = resolve(root.get("/MarkInfo")) if root.get("/MarkInfo") is not None else {}
    acro_form_reference = root.get("/AcroForm")
    acro_form = resolve(acro_form_reference) if acro_form_reference is not None else {}
    tagged = read_pdf_boolean(mark_info.get("/Marked")) if hasattr(mark_info, "get") else False
    has_structure_tree = root.get("/StructTreeRoot") is not None
    need_appearances = (
        read_pdf_boolean(acro_form.get("/NeedAppearances")) if hasattr(acro_form, "get") else False
    )
    has_xfa = acro_form.get("/XFA") is not None if hasattr(acro_form, "get") else False
    metadata = reader.metadata or {}
    title = str(metadata.get("/Title") or "").strip()
    widget_count = 0
    for page in reader.pages:
        annotations = resolve(page.get("/Annots")) or []
        for annotation_ref in annotations:
            annotation = resolve(annotation_ref)
            if annotation.get("/Subtype") == "/Widget":
                widget_count += 1

    print(
        {
            "path": str(args.path),
            "pages": len(reader.pages),
            "encrypted": reader.is_encrypted,
            "title": title,
            "tagged_indicator": tagged,
            "structure_tree": has_structure_tree,
            "form_fields": sorted(fields),
            "widgets": widget_count,
            "form_state": {
                "acroform": acro_form_reference is not None,
                "need_appearances": need_appearances,
                "xfa": has_xfa,
            },
        }
    )
    if not title:
        print("WARNING: PDF metadata title is empty.")
    if not tagged or not has_structure_tree:
        print(
            "WARNING: A complete tagged-PDF structure was not detected; "
            "provide an accessible source or alternative format."
        )
    print(
        "Manual review: render every page, verify form appearances and reading order, "
        "and use an appropriate PDF accessibility checker."
    )


if __name__ == "__main__":
    main()
