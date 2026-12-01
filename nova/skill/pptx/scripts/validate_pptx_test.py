#!/usr/bin/env python3

import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path

from pptx import Presentation
from pptx.util import Inches

sys.path.insert(0, str(Path(__file__).resolve().parent))

import validate_pptx

TITLE_ONLY_LAYOUT = 5
BLANK_LAYOUT = 6


class SlideTitleTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.addCleanup(self._tmp.cleanup)

    def run_validator(self, presentation: Presentation) -> str:
        path = self.tmp / "deck.pptx"
        presentation.save(path)
        output = io.StringIO()
        argv = sys.argv
        sys.argv = ["validate_pptx.py", str(path)]
        try:
            with contextlib.redirect_stdout(output):
                validate_pptx.main()
        finally:
            sys.argv = argv
        return output.getvalue()

    def test_title_placeholder_with_pptxgenjs_index_counts_as_title(self) -> None:
        presentation = Presentation()
        slide = presentation.slides.add_slide(presentation.slide_layouts[TITLE_ONLY_LAYOUT])
        slide.shapes.title.text = "Quarterly results"
        # pptxgenjs writes master placeholders as <p:ph idx="100" type="title"/>.
        slide.shapes.title._element.ph.set("idx", "100")
        self.assertIsNone(slide.shapes.title)

        self.assertEqual(validate_pptx.slide_title(slide), "Quarterly results")
        output = self.run_validator(presentation)
        self.assertIn("'missing_title_slides': []", output)
        self.assertNotIn("WARNING: Slides without", output)

    def test_slide_without_title_placeholder_warns_with_build_script_fix(self) -> None:
        presentation = Presentation()
        slide = presentation.slides.add_slide(presentation.slide_layouts[BLANK_LAYOUT])
        box = slide.shapes.add_textbox(Inches(1), Inches(1), Inches(4), Inches(1))
        box.text_frame.text = "Looks like a title but is a text box"

        self.assertEqual(validate_pptx.slide_title(slide), "")
        output = self.run_validator(presentation)
        self.assertIn("WARNING: Slides without a title placeholder with text: [1]", output)
        self.assertIn("defineSlideMaster", output)
        self.assertIn("{ placeholder: 'slideTitle' }", output)

    def test_empty_title_placeholder_is_missing(self) -> None:
        presentation = Presentation()
        presentation.slides.add_slide(presentation.slide_layouts[TITLE_ONLY_LAYOUT])

        self.assertIn("'missing_title_slides': [1]", self.run_validator(presentation))


if __name__ == "__main__":
    unittest.main()
