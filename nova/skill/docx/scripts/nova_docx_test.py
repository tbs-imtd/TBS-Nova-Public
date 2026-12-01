#!/usr/bin/env python3

import contextlib
import io
import sys
import tempfile
import unittest
from pathlib import Path

from docx import Document
from docx.oxml.ns import qn

sys.path.insert(0, str(Path(__file__).resolve().parent))

import nova_docx as nd


class NovaDocxTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.addCleanup(self._tmp.cleanup)

    def build(self):
        document = nd.doc("Quarterly payment review")
        nd.heading(document, "Findings", level=1)
        nd.para(document, "Four payments require reviewer attention.")
        nd.bullets(document, ["PAY-004 exceeds the cap.", "PAY-011 is ineligible."])
        nd.table(document, [["Payment ID", "Rule"], ["PAY-004", "R-01"], ["PAY-011", "R-02"]])
        return document

    def test_table_header_row_repeats_across_pages(self) -> None:
        document = self.build()
        path = self.tmp / "review.docx"
        nd.finish(document, path, quiet=True)

        reopened = Document(path)
        first_row = reopened.tables[0].rows[0]
        tr_pr = first_row._tr.find(qn("w:trPr"))
        self.assertIsNotNone(tr_pr, "header row has no trPr")
        self.assertIsNotNone(tr_pr.find(qn("w:tblHeader")), "header row does not repeat")

    def test_header_cells_are_shaded_and_have_margins(self) -> None:
        table = self.build().tables[0]
        tc_pr = table.cell(0, 0)._tc.find(qn("w:tcPr"))

        shading = tc_pr.find(qn("w:shd"))
        self.assertEqual(shading.get(qn("w:fill")), nd.HEADER_FILL)
        margins = tc_pr.find(qn("w:tcMar"))
        self.assertEqual(margins.find(qn("w:top")).get(qn("w:type")), "dxa")

    def test_body_cells_get_margins_but_no_shading(self) -> None:
        table = self.build().tables[0]
        tc_pr = table.cell(1, 0)._tc.find(qn("w:tcPr"))

        self.assertIsNotNone(tc_pr.find(qn("w:tcMar")))
        self.assertIsNone(tc_pr.find(qn("w:shd")))

    def test_document_carries_a_core_title_and_language(self) -> None:
        document = nd.doc("Bilingual notice", lang="en-CA")

        self.assertEqual(document.core_properties.title, "Bilingual notice")
        rpr = document.styles["Normal"].element.get_or_add_rPr()
        self.assertEqual(rpr.find(qn("w:lang")).get(qn("w:val")), "en-CA")

    def test_headings_use_built_in_styles_in_order(self) -> None:
        document = nd.doc("Structured report")
        nd.heading(document, "One", level=1)
        nd.heading(document, "One point one", level=2)

        names = [p.style.name for p in document.paragraphs if p.style.name.startswith("Heading")]
        self.assertEqual(names, ["Heading 1", "Heading 2"])

    def test_bullets_use_a_real_list_style(self) -> None:
        document = nd.doc("List report")
        paragraphs = nd.bullets(document, ["a", "b"])

        self.assertEqual([p.style.name for p in paragraphs], ["List Bullet", "List Bullet"])

    def test_page_numbers_add_page_and_numpages_fields_to_the_footer(self) -> None:
        document = self.build()
        nd.page_numbers(document.sections[0])
        path = self.tmp / "numbered.docx"
        nd.finish(document, path, quiet=True)

        reopened = Document(path)
        footer_xml = reopened.sections[0].footer.paragraphs[0]._p.xml
        self.assertIn("PAGE", footer_xml)
        self.assertIn("NUMPAGES", footer_xml)

    def test_bilingual_section_writes_both_languages_under_headings(self) -> None:
        document = nd.doc("Bilingual notice")
        nd.bilingual_section(document, ["English body."], ["Corps en français."])

        texts = [p.text for p in document.paragraphs if p.text]
        self.assertEqual(texts[-4:], ["English", "English body.", "Français", "Corps en français."])

    def test_finish_reports_no_findings_for_a_helper_built_document(self) -> None:
        path = self.tmp / "clean.docx"

        self.assertEqual(nd.finish(self.build(), path, quiet=True), [])
        self.assertTrue(path.exists())

    def test_finish_reports_a_missing_title_after_it_is_cleared(self) -> None:
        document = self.build()
        document.core_properties.title = ""
        path = self.tmp / "untitled.docx"
        nd.finish(document, path, quiet=True)

        self.assertEqual(Document(path).core_properties.title, "untitled")

    def test_finish_reports_a_document_with_no_headings(self) -> None:
        document = nd.doc("Flat document")
        nd.para(document, "Body only.")

        findings = nd.finish(document, self.tmp / "flat.docx", quiet=True)

        self.assertTrue(any("Heading styles" in finding for finding in findings), findings)

    def test_table_requires_at_least_one_row(self) -> None:
        with self.assertRaises(ValueError):
            nd.table(nd.doc("Empty"), [])


class HelpTests(unittest.TestCase):
    def test_help_prints_the_api_index_instead_of_the_module_source(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()) as captured:
            text = nd.help()

        self.assertIn("nd.bilingual_section(", text)
        self.assertIn("do not read the module source", text.casefold())
        self.assertEqual(captured.getvalue().strip(), text.strip())

    def test_help_with_a_name_prints_only_that_helpers_entry(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()) as captured:
            text = nd.help("bilingual_section")

        self.assertTrue(text.startswith("bilingual_section("), text[:60])
        self.assertNotIn("nd.table(", text)
        self.assertEqual(captured.getvalue().strip(), text.strip())

    def test_help_with_an_unknown_name_lists_the_available_helpers(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()):
            text = nd.help("no_such_helper")

        self.assertIn("Unknown helper 'no_such_helper'", text)
        self.assertIn("bilingual_section", text)

    def test_help_tolerates_an_alias_qualified_name(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(nd.help("nd.bilingual_section()"), nd.help("bilingual_section"))


if __name__ == "__main__":
    unittest.main()
