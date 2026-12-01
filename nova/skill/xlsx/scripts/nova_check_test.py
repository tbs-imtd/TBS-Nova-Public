#!/usr/bin/env python3

import contextlib
import datetime
import io
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import nova_check as nc


class RuleSetEqualityTests(unittest.TestCase):
    def test_rule_sets_compare_executable_and_unparsed_rules(self):
        first = nc.RuleSet(["executable"], [{"rule_id": "unparsed-a"}])
        same = nc.RuleSet(["executable"], [{"rule_id": "unparsed-a"}])
        different = nc.RuleSet(["executable"], [{"rule_id": "unparsed-b"}])
        self.assertEqual(first, same)
        self.assertIs(first != same, False)
        self.assertNotEqual(first, different)
        self.assertIs(first == different, False)
        self.assertNotEqual(first, nc.RuleSet(["different"], first.unparsed))

    def test_plain_list_compatibility_and_unrelated_values(self):
        rules = nc.RuleSet(["executable"], [{"rule_id": "unparsed"}])
        self.assertEqual(rules, ["executable"])
        self.assertEqual(["executable"], rules)
        self.assertNotEqual(rules, ["different"])
        self.assertNotEqual(rules, "executable")


# Modelled on qa/token-efficiency/fixtures/payments.csv + eligibility_rules.csv: one row per
# rule breach (PAY-004 cap, PAY-011 ineligible, PAY-019 missing document, PAY-027 late approval).
PAYMENTS = [
    {"Payment ID": "PAY-001", "Amount": "46700", "Program": "Digital Access", "Approval Date": "2026-07-04", "Eligible Expense": "Yes", "Supporting Document": "Present", "Region": "Atlantic"},
    {"Payment ID": "PAY-004", "Amount": "125000", "Program": "Community Renewal", "Approval Date": "2026-07-13", "Eligible Expense": "Yes", "Supporting Document": "Present", "Region": "Northern"},
    {"Payment ID": "PAY-010", "Amount": "62000", "Program": "Community Renewal", "Approval Date": "2026-07-07", "Eligible Expense": "Yes", "Supporting Document": "Present", "Region": "Northern"},
    {"Payment ID": "PAY-011", "Amount": "63700", "Program": "Digital Access", "Approval Date": "2026-08-10", "Eligible Expense": "No", "Supporting Document": "Present", "Region": "Pacific"},
    {"Payment ID": "PAY-019", "Amount": "77300", "Program": "Digital Access", "Approval Date": "2026-07-10", "Eligible Expense": "Yes", "Supporting Document": "Missing", "Region": "Atlantic"},
    {"Payment ID": "PAY-027", "Amount": "55900", "Program": "Digital Access", "Approval Date": "2026-10-15", "Eligible Expense": "Yes", "Supporting Document": "Present", "Region": "Central"},
]

CUTOFF = datetime.datetime(2026, 9, 30)

SPECS = [
    {"id": "R-01", "description": "Amount must not exceed $100,000.", "treatment": "Exception",
     "test": lambda row: (nc.to_number(row["Amount"], 0) or 0) <= 100000},
    {"id": "R-02", "description": "Eligible Expense must be Yes.", "treatment": "Exception",
     "test": lambda row: row["Eligible Expense"] == "Yes"},
    {"id": "R-03", "description": "Supporting Document must be Present.", "treatment": "Requires review",
     "test": lambda row: row["Supporting Document"] == "Present"},
    {"id": "R-04", "description": "Approval Date must be on or before 2026-09-30.", "treatment": "Exception",
     "test": lambda row: datetime.datetime.strptime(row["Approval Date"], "%Y-%m-%d") <= CUTOFF},
    {"id": "R-05", "description": "Program must be Community Renewal or Digital Access.", "treatment": "Exception",
     "test": lambda row: row["Program"] in {"Community Renewal", "Digital Access"}},
]


class NovaCheckTests(unittest.TestCase):
    def test_rules_flags_exactly_the_four_breaching_payments(self) -> None:
        exceptions = nc.rules(PAYMENTS, SPECS, key="Payment ID")

        self.assertEqual(
            sorted((e["rule_id"], e["row_key"]) for e in exceptions),
            [("R-01", "PAY-004"), ("R-02", "PAY-011"), ("R-03", "PAY-019"), ("R-04", "PAY-027")],
        )

    def test_rules_carries_the_reviewer_treatment_through(self) -> None:
        exceptions = nc.rules(PAYMENTS, SPECS, key="Payment ID")
        treatments = {e["row_key"]: e["treatment"] for e in exceptions}

        self.assertEqual(treatments["PAY-019"], "Requires review")
        self.assertEqual(treatments["PAY-004"], "Exception")

    def test_rules_defaults_the_row_key_to_the_first_column(self) -> None:
        exceptions = nc.rules(PAYMENTS, [SPECS[0]])

        self.assertEqual([e["row_key"] for e in exceptions], ["PAY-004"])

    def test_a_raising_rule_becomes_an_exception_rather_than_a_crash(self) -> None:
        spec = {"id": "R-99", "description": "Bad rule.", "test": lambda row: row["Missing"] == 1}

        exceptions = nc.rules(PAYMENTS[:1], [spec], key="Payment ID")

        self.assertEqual(len(exceptions), 1)
        self.assertIn("rule error", exceptions[0]["detail"])

    def test_summary_rolls_up_issue_and_row_counts_by_rule(self) -> None:
        exceptions = nc.rules(PAYMENTS, SPECS, key="Payment ID")

        self.assertEqual(
            nc.summary(exceptions),
            "4 issues across 4 rows by rule: R-01: 1, R-02: 1, R-03: 1, R-04: 1.",
        )
        self.assertEqual(nc.summary([]), "0 issues across 0 rows.")

    def test_recon_finds_the_seven_thousand_five_hundred_dollar_difference(self) -> None:
        detail = [
            {"Branch": "Digital", "Amount": "40000"},
            {"Branch": "Digital", "Amount": "17500"},
            {"Branch": "Policy", "Amount": "25000"},
        ]
        control = [
            {"Branch": "Digital", "Amount": "50000"},
            {"Branch": "Policy", "Amount": "25000"},
        ]

        self.assertEqual(
            nc.recon(detail, control, "Branch", "Amount"),
            [{"Branch": "Digital", "detail_total": 57500.0, "control_total": 50000.0, "difference": 7500.0}],
        )

    def test_recon_reports_a_key_missing_from_the_control_side(self) -> None:
        differences = nc.recon(
            [{"Branch": "Regional", "Amount": "$1,000.00"}], [], "Branch", "Amount"
        )

        self.assertEqual(differences[0]["control_total"], 0.0)
        self.assertEqual(differences[0]["difference"], 1000.0)

    def test_dupes_reports_repeated_keys_only(self) -> None:
        rows = [{"id": "A"}, {"id": "B"}, {"id": "A"}, {"id": "A"}]

        self.assertEqual(nc.dupes(rows, "id"), [{"key": "A", "count": 3}])
        self.assertEqual(nc.dupes([{"id": "A"}], "id"), [])

    def test_nonnull_reports_blank_and_missing_cells(self) -> None:
        rows = [{"Payment ID": "PAY-001", "Region": ""}, {"Payment ID": "PAY-002", "Region": "Pacific"}]

        findings = nc.nonnull(rows, ["Region"])

        self.assertEqual(findings, [{"row_key": "PAY-001", "row": 2, "column": "Region"}])

    def test_parse_dates_returns_only_the_unparsable_values(self) -> None:
        rows = [
            {"Payment ID": "PAY-001", "Approval Date": "2026-07-04"},
            {"Payment ID": "PAY-002", "Approval Date": "04 juillet 2026"},
            {"Payment ID": "PAY-003", "Approval Date": ""},
        ]

        invalid = nc.parse_dates(rows, "Approval Date", formats=["%Y-%m-%d"])

        self.assertEqual(invalid, [{"row_key": "PAY-002", "row": 3, "value": "04 juillet 2026"}])

    def test_to_number_handles_currency_percent_and_bracketed_negatives(self) -> None:
        self.assertEqual(nc.to_number("$1,234.50"), 1234.5)
        self.assertEqual(nc.to_number("12.5%"), 12.5)
        self.assertEqual(nc.to_number("(500)"), -500.0)
        self.assertIsNone(nc.to_number("n/a"))

    def test_load_reads_a_csv_and_summarizes_its_shape(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "payments.csv"
            path.write_text(
                "Payment ID,Amount,Approval Date\nPAY-001,46700,2026-07-04\nPAY-002,48400,2026-08-07\n",
                encoding="utf-8",
            )

            rows, shape = nc.load(path)

        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["Payment ID"], "PAY-001")
        self.assertEqual(shape, "2 rows x 3 columns [Payment ID:text, Amount:number, Approval Date:date]")


FIXTURES = Path(__file__).resolve().parents[3] / "qa" / "token-efficiency" / "fixtures"
HAVE_FIXTURES = (FIXTURES / "eligibility_rules.csv").exists() and (FIXTURES / "payments.csv").exists()


@unittest.skipUnless(HAVE_FIXTURES, f"repo fixtures not present at {FIXTURES}")
class RulesFromFileFixtureTests(unittest.TestCase):
    """The regression these guard: a supplied rules file must be applied in full, not partly."""

    def test_the_real_eligibility_rules_file_parses_every_rule(self) -> None:
        ruleset = nc.rules_from_file(FIXTURES / "eligibility_rules.csv")

        self.assertEqual([spec["id"] for spec in ruleset], ["R-01", "R-02", "R-03", "R-04", "R-05"])
        self.assertEqual(ruleset.unparsed, [])
        self.assertEqual(
            [spec["column"] for spec in ruleset],
            ["Amount", "Eligible Expense", "Supporting Document", "Approval Date", "Program"],
        )
        self.assertEqual(ruleset[2]["treatment"], "Requires review")

    def test_applying_them_to_payments_flags_exactly_the_four_breaches(self) -> None:
        rows, _ = nc.load(FIXTURES / "payments.csv")
        ruleset = nc.rules_from_file(FIXTURES / "eligibility_rules.csv", columns=list(rows[0]))

        exceptions = nc.apply_rules(rows, ruleset, key="Payment ID")

        self.assertEqual(
            sorted((item["rule_id"], item["row_key"]) for item in exceptions),
            [("R-01", "PAY-004"), ("R-02", "PAY-011"), ("R-03", "PAY-019"), ("R-04", "PAY-027")],
        )

    def test_requested_checks_covers_the_four_commonly_named_checks(self) -> None:
        rows, _ = nc.load(FIXTURES / "payments.csv")

        findings = nc.requested_checks(
            rows,
            "Payment ID",
            date_cols="Approval Date",
            amount_col="Amount",
            threshold=100000,
            cutoff="2026-09-30",
        )

        self.assertEqual(
            sorted((item["rule_id"], item["row_key"]) for item in findings),
            [("AFTER-CUTOFF", "PAY-027"), ("OVER-THRESHOLD", "PAY-004")],
        )


class RulesFromFileTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.addCleanup(self._tmp.cleanup)

    def write(self, name: str, text: str) -> Path:
        path = self.tmp / name
        path.write_text(text, encoding="utf-8")
        return path

    def test_an_unparseable_rule_is_reported_not_dropped(self) -> None:
        path = self.write(
            "rules.csv",
            "Rule ID,Rule,Test,Reviewer treatment\n"
            'R-01,Cap,"Amount must not exceed $100,000.",Exception\n'
            'R-09,Judgement,"Among eligible options, choose the lowest cost.",Requires review\n',
        )

        ruleset = nc.rules_from_file(path)

        self.assertEqual([spec["id"] for spec in ruleset], ["R-01"])
        self.assertEqual([entry["rule_id"] for entry in ruleset.unparsed], ["R-09"])
        self.assertIn("must", ruleset.unparsed[0]["reason"])
        self.assertIn("1 rules could not be evaluated automatically", nc.summary([], ruleset))

    def test_french_headers_parse(self) -> None:
        path = self.write(
            "regles.csv",
            "ID de la r\u00e8gle,R\u00e8gle,Test,Traitement\n"
            'R-01,Plafond,"Amount must not exceed $100,000.",Exception\n'
            "R-02,D\u00e9pense admissible,Eligible Expense must be Yes.,Exception\n",
        )

        ruleset = nc.rules_from_file(path)

        self.assertEqual([spec["id"] for spec in ruleset], ["R-01", "R-02"])
        self.assertEqual([spec["column"] for spec in ruleset], ["Amount", "Eligible Expense"])
        self.assertEqual([spec["description"] for spec in ruleset], ["Plafond", "D\u00e9pense admissible"])
        self.assertEqual(ruleset.unparsed, [])

    def test_the_pattern_library_covers_the_documented_comparisons(self) -> None:
        path = self.write(
            "patterns.csv",
            "Rule ID,Test\n"
            'P-01,"Amount must not exceed 100."\n'
            'P-02,"Status must be Open."\n'
            'P-03,"Region must be one of East, West or North."\n'
            'P-04,"Owner must not be blank."\n'
            'P-05,"Due must be on or before 2026-09-30."\n'
            'P-06,"Due must be after 2026-01-01."\n'
            'P-07,"Score must be between 1 and 5."\n'
            'P-08,"Confidence must be at least 0.8."\n',
        )
        good = {"Amount": "100", "Status": "Open", "Region": "West", "Owner": "A. Tremblay",
                "Due": "2026-06-01", "Score": "3", "Confidence": "0.80"}
        bad = {"Amount": "101", "Status": "Closed", "Region": "South", "Owner": "",
               "Due": "2026-10-15", "Score": "9", "Confidence": "0.5"}

        ruleset = nc.rules_from_file(path)

        self.assertEqual(len(ruleset), 8)
        self.assertEqual(ruleset.unparsed, [])
        self.assertEqual(nc.apply_rules([good], ruleset), [])
        breached = {item["rule_id"] for item in nc.apply_rules([bad], ruleset)}
        self.assertEqual(breached, {f"P-0{n}" for n in range(1, 9)} - {"P-06"})

    def test_a_rule_whose_column_is_missing_reports_once_instead_of_per_row(self) -> None:
        path = self.write("rules.csv", "Rule ID,Test\nR-01,Milestone must be preserved.\n")
        ruleset = nc.rules_from_file(path)

        exceptions = nc.apply_rules([{"Payment ID": "PAY-001"}, {"Payment ID": "PAY-002"}], ruleset)

        self.assertEqual(len(exceptions), 1)
        self.assertEqual(exceptions[0]["row_key"], "(all rows)")
        self.assertEqual(exceptions[0]["treatment"], "Requires review")
        self.assertIn("not evaluated automatically", exceptions[0]["detail"])

    def test_a_rules_file_without_a_test_column_says_so(self) -> None:
        path = self.write("rules.csv", "Owner,Comment\nA,Something\n")

        with self.assertRaises(ValueError) as raised:
            nc.rules_from_file(path)

        self.assertIn("no test column", str(raised.exception))


class HelpTests(unittest.TestCase):
    def test_help_returns_the_api_index_without_the_module_source(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()) as captured:
            text = nc.help()

        self.assertIn("nc.rules_from_file(path, columns=None)", text)
        self.assertIn("nx.finish(", text)
        self.assertNotIn("def rules_from_file", text)
        self.assertEqual(captured.getvalue().strip(), text.strip())

    def test_help_with_a_name_prints_only_that_helpers_entry(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()) as captured:
            text = nc.help("rules_from_file")

        self.assertTrue(text.startswith("rules_from_file("), text[:60])
        self.assertNotIn("nc.recon(", text)
        self.assertEqual(captured.getvalue().strip(), text.strip())

    def test_help_with_an_unknown_name_lists_the_available_helpers(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()):
            text = nc.help("no_such_helper")

        self.assertIn("Unknown helper 'no_such_helper'", text)
        self.assertIn("rules_from_file", text)

    def test_help_tolerates_an_alias_qualified_name(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()):
            self.assertEqual(nc.help("nc.rules_from_file()"), nc.help("rules_from_file"))


if __name__ == "__main__":
    unittest.main()
