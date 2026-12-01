#!/usr/bin/env python3

import contextlib
import io
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import nova_bilingual as nb

REFERENCES = Path(__file__).resolve().parent.parent / "references"


class NovaBilingualTests(unittest.TestCase):
    def test_pair_joins_both_languages_and_falls_back_to_english(self) -> None:
        self.assertEqual(nb.pair("Amount", "Montant"), "Amount / Montant")
        self.assertEqual(nb.pair("Amount", None), "Amount")
        self.assertEqual(nb.pair("Amount", ""), "Amount")
        self.assertEqual(nb.pair("Amount", "Montant", sep=" | "), "Amount | Montant")

    def test_headers_accepts_tuples_dicts_and_plain_strings(self) -> None:
        labels = nb.headers(
            [("Payment ID", "No de paiement"), {"en": "Amount", "fr": "Montant"}, "Region"]
        )

        self.assertEqual(labels, ["Payment ID / No de paiement", "Amount / Montant", "Region"])

    def test_sheet_name_keeps_both_languages_when_they_fit(self) -> None:
        self.assertEqual(nb.sheet_name("Payments", "Paiements"), "Payments - Paiements")

    def test_sheet_name_drops_french_and_truncates_when_over_the_limit(self) -> None:
        name = nb.sheet_name("Payment exceptions by region", "Exceptions de paiement par région")

        self.assertEqual(name, "Payment exceptions by region")
        self.assertLessEqual(len(name), 31)

    def test_sheet_name_strips_characters_excel_rejects(self) -> None:
        name = nb.sheet_name("Q3/Q4: summary[draft]", "Résumé")

        self.assertFalse(set(name) & set("[]:*?/\\"))
        self.assertLessEqual(len(name), 31)

    def test_issue_returns_a_bilingual_row_and_keeps_the_parts(self) -> None:
        row = nb.issue("Amount cap", "Plafond du montant", "PAY-004 exceeds the cap", "PAY-004 dépasse le plafond")

        self.assertEqual(row["Issue"], "Amount cap / Plafond du montant")
        self.assertEqual(row["observation_en"], "PAY-004 exceeds the cap")
        self.assertEqual(row["observation_fr"], "PAY-004 dépasse le plafond")

    def test_caveat_english_text_is_quoted_verbatim_from_the_bundled_references(self) -> None:
        policy = (REFERENCES / "policy-and-content.md").read_text(encoding="utf-8")
        unwrapped = re.sub(r"\s+", " ", policy)

        for kind in ("translation", "accessibility", "generated_content", "escalation"):
            with self.subTest(kind=kind):
                self.assertIn(re.sub(r"\s+", " ", nb.CAVEATS[kind]), unwrapped)

    def test_caveat_returns_a_french_placeholder_rather_than_invented_wording(self) -> None:
        result = nb.caveat("translation")

        self.assertTrue(result["fr"].startswith("[PLACEHOLDER:"))
        self.assertIn("professional translation", result["fr"])
        self.assertEqual(result["text"], f"{result['en']} / {result['fr']}")

    def test_caveat_covers_the_recalculation_and_fidelity_boundaries(self) -> None:
        self.assertIn("recalculate in Excel-compatible software", nb.caveat("recalculation")["en"])
        self.assertIn("Microsoft Word Accessibility Checker", nb.caveat("fidelity")["en"])

    def test_caveat_lookup_is_case_insensitive_and_accepts_separators(self) -> None:
        for name in ("Translation", "TRANSLATION", " translation "):
            with self.subTest(name=name):
                self.assertEqual(nb.caveat_kind(name), "translation")

    def test_caveat_accepts_the_names_callers_actually_reach_for(self) -> None:
        expected = {
            "draft": "translation",
            "ai-draft": "translation",
            "AI draft": "translation",
            "unverified": "placeholders",
            "accessibility": "accessibility",
            "a11y": "accessibility",
            "calculation": "recalculation",
            "recalc": "recalculation",
            "review": "generated_content",
        }
        for name, kind in expected.items():
            with self.subTest(name=name):
                self.assertEqual(nb.caveat_kind(name), kind)
                self.assertEqual(nb.caveat(name)["en"], nb.CAVEATS[kind])

    def test_an_unknown_kind_falls_back_to_the_closest_match_with_a_note(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()) as captured:
            result = nb.caveat("accessibilty")  # codespell:ignore - a caller's typo, on purpose

        self.assertEqual(result["en"], nb.CAVEATS["accessibility"])
        self.assertIn("closest match", captured.getvalue())
        self.assertIn("translation", captured.getvalue())

    def test_a_wholly_unrelated_kind_still_returns_a_caveat_instead_of_raising(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()):
            result = nb.caveat("zzzz")

        self.assertIn(result["en"], nb.CAVEATS.values())

    def test_every_alias_points_at_a_real_caveat_and_the_docstring_lists_the_kinds(self) -> None:
        for alias, kind in nb.CAVEAT_ALIASES.items():
            with self.subTest(alias=alias):
                self.assertIn(kind, nb.CAVEATS)
                self.assertNotIn(alias, nb.CAVEATS)
        for kind in nb.CAVEATS:
            self.assertIn(kind, nb.caveat.__doc__)

    def test_placeholder_uses_the_skill_marker_format(self) -> None:
        self.assertEqual(nb.placeholder("approval date"), "[PLACEHOLDER: approval date]")


class HelpTests(unittest.TestCase):
    def test_help_prints_the_api_index_instead_of_the_module_source(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()) as captured:
            text = nb.help()

        self.assertIn("nb.caveat(", text)
        self.assertIn("do not read the module source", text.casefold())
        self.assertEqual(captured.getvalue().strip(), text.strip())

    def test_help_with_a_name_prints_only_that_entry(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()) as captured:
            text = nb.help("caveat")

        self.assertTrue(text.startswith("caveat(kind"))
        self.assertIn("French is a translation placeholder", text)
        self.assertNotIn("nb.sheet_name(", text)
        self.assertEqual(captured.getvalue().strip(), text.strip())

    def test_help_accepts_an_alias_qualified_name_and_trailing_parentheses(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(nb.help("nb.caveat()"), nb.help("caveat"))

    def test_help_with_an_unknown_name_lists_the_available_helpers(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()):
            text = nb.help("rules")

        self.assertIn("Unknown helper 'rules'", text)
        self.assertIn("caveat", text)

    def test_help_describes_an_exported_constant_rather_than_failing(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()):
            text = nb.help("CAVEATS")

        self.assertIn("dict", text)
        self.assertIn("translation", text)


if __name__ == "__main__":
    unittest.main()
