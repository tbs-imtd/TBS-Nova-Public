#!/usr/bin/env python3
"""Structurally validate a PPTX package and reopen it with python-pptx."""

import argparse
import re
import zipfile
from pathlib import Path
from xml.etree import ElementTree

from pptx import Presentation
from pptx.enum.shapes import MSO_SHAPE_TYPE, PP_PLACEHOLDER


REQUIRED_PARTS = {
    "[Content_Types].xml",
    "_rels/.rels",
    "ppt/presentation.xml",
}
DEFAULT_PICTURE_LABEL = re.compile(r"^(?:image|photo|picture)\s*\d*$", re.IGNORECASE)
IMAGE_FILENAME = re.compile(
    r"^.+\.(?:apng|avif|bmp|emf|gif|heic|jpe?g|png|svg|tiff?|webp|wmf)$",
    re.IGNORECASE,
)


def normalize_picture_text(value: object) -> str:
    return value.strip() if isinstance(value, str) else ""


def is_filename_description(value: str, source_filename: str) -> bool:
    normalized_value = value.replace("\\", "/").rsplit("/", maxsplit=1)[-1].casefold()
    normalized_source = source_filename.replace("\\", "/").rsplit("/", maxsplit=1)[-1].casefold()
    return bool(normalized_value) and (
        normalized_value == normalized_source
        or IMAGE_FILENAME.fullmatch(normalized_value) is not None
    )


def is_meaningful_picture_text(value: object, source_filename: str) -> bool:
    text = normalize_picture_text(value)
    return (
        bool(text)
        and not is_filename_description(text, source_filename)
        and not DEFAULT_PICTURE_LABEL.fullmatch(text)
    )


TITLE_PLACEHOLDER_TYPES = {PP_PLACEHOLDER.TITLE, PP_PLACEHOLDER.CENTER_TITLE}
MISSING_TITLE_FIX = (
    "Fix it in build.js: define a master with "
    "pptx.defineSlideMaster({ title: 'CONTENT', objects: [{ placeholder: { options: "
    "{ name: 'slideTitle', type: 'title', x, y, w, h }, text: '' } }] }), add each slide with "
    "pptx.addSlide({ masterName: 'CONTENT' }) and set its title with "
    "slide.addText('Title', { placeholder: 'slideTitle' }). Do not edit the package XML."
)


def slide_title(slide) -> str:
    """Text of the slide's title placeholder, whatever its index.

    python-pptx `slide.shapes.title` only finds index 0; pptxgenjs writes master placeholders
    at index 100 and up, so match on the placeholder type instead.
    """
    for shape in slide.placeholders:
        if shape.placeholder_format.type in TITLE_PLACEHOLDER_TYPES and shape.has_text_frame:
            text = shape.text_frame.text.strip()
            if text:
                return text
    return ""


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("path", type=Path)
    args = parser.parse_args()
    with zipfile.ZipFile(args.path) as archive:
        names = set(archive.namelist())
        missing = REQUIRED_PARTS - names
        if missing:
            raise ValueError(f"Missing required OOXML parts: {sorted(missing)}")
        for name in names:
            if name.endswith(".xml") or name.endswith(".rels"):
                ElementTree.fromstring(archive.read(name))

    presentation = Presentation(args.path)
    title_counts: dict[str, int] = {}
    missing_title_slides: list[int] = []
    pictures_without_description = 0
    pictures_with_filename_description = 0
    out_of_bounds_shapes = 0
    for slide_number, slide in enumerate(presentation.slides, start=1):
        title = slide_title(slide)
        if title:
            title_counts[title] = title_counts.get(title, 0) + 1
        else:
            missing_title_slides.append(slide_number)
        for shape in slide.shapes:
            # A placeholder with no position of its own or on its layout reports None.
            positioned = None not in (shape.left, shape.top, shape.width, shape.height)
            if positioned and (
                shape.left < 0
                or shape.top < 0
                or shape.left + shape.width > presentation.slide_width
                or shape.top + shape.height > presentation.slide_height
            ):
                out_of_bounds_shapes += 1
            if shape.shape_type != MSO_SHAPE_TYPE.PICTURE:
                continue
            properties = shape._element.nvPicPr.cNvPr
            description = normalize_picture_text(properties.get("descr"))
            title = normalize_picture_text(properties.get("title"))
            source_filename = shape.image.filename
            if not (
                is_meaningful_picture_text(description, source_filename)
                or is_meaningful_picture_text(title, source_filename)
            ):
                pictures_without_description += 1
                if is_filename_description(description, source_filename) or is_filename_description(
                    title, source_filename
                ):
                    pictures_with_filename_description += 1

    duplicate_titles = sorted(title for title, count in title_counts.items() if count > 1)
    print(
        {
            "path": str(args.path),
            "slides": len(presentation.slides),
            "missing_title_slides": missing_title_slides,
            "duplicate_titles": duplicate_titles,
            "pictures_without_description": pictures_without_description,
            "pictures_with_filename_description": pictures_with_filename_description,
            "out_of_bounds_shapes": out_of_bounds_shapes,
        }
    )
    if missing_title_slides:
        print(
            f"WARNING: Slides without a title placeholder with text: {missing_title_slides}. "
            f"{MISSING_TITLE_FIX}"
        )
    if duplicate_titles:
        print(f"WARNING: Duplicate slide titles: {duplicate_titles}")
    if pictures_without_description:
        print(
            f"WARNING: {pictures_without_description} picture(s) have no meaningful description; "
            "source filenames and generic labels do not count as alt text. Confirm alt text or "
            "decorative status in PowerPoint."
        )
    if out_of_bounds_shapes:
        print(f"WARNING: {out_of_bounds_shapes} shape(s) extend outside the slide bounds.")
    print(
        "Manual review: inspect the rendered deck, run Slide Show, verify reading order, "
        "and run PowerPoint Accessibility Checker."
    )
    print(f"Structurally valid PPTX with {len(presentation.slides)} slide(s): {args.path}")


if __name__ == "__main__":
    main()
