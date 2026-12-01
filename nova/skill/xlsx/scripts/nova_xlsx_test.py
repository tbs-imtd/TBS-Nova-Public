#!/usr/bin/env python3

import contextlib
import datetime
import io
import sys
import tempfile
import unittest
from pathlib import Path

from openpyxl import load_workbook

sys.path.insert(0, str(Path(__file__).resolve().parent))

import nova_xlsx as nx


ROWS = [
    {"Payment ID": "PAY-001", "Amount": 46700, "Program": "Digital Access"},
    {"Payment ID": "PAY-002", "Amount": 48400, "Program": "Community Renewal"},
]


class NovaXlsxTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.addCleanup(self._tmp.cleanup)

    def build(self):
        workbook = nx.workbook()
        sheet = nx.sheet(workbook, "Payments")
        nx.title_block(sheet, "Payment detail", "Détail des paiements", "Source: payments.csv")
        nx.write_table(sheet, ROWS, "Payments", formats={"Amount": "currency"})
        nx.set_props(workbook, "Payment detail", subject="QA fixture")
        return workbook

    def test_registers_table_with_frozen_header_and_no_worksheet_filter(self) -> None:
        workbook = self.build()
        path = self.tmp / "payments.xlsx"
        nx.finish(workbook, path, quiet=True)

        reopened = load_workbook(path)
        sheet = reopened["Payments"]
        self.assertEqual(len(sheet.tables), 1)
        table = next(iter(sheet.tables.values()))
        self.assertEqual(table.displayName, "Payments")
        self.assertIsNone(sheet.auto_filter.ref, "the table owns its filter; no worksheet AutoFilter")
        header_row = int(table.ref.split(":")[0][1:])
        self.assertEqual(sheet.freeze_panes, f"A{header_row + 1}")
        self.assertEqual(len(sheet.merged_cells.ranges), 0)
        reopened.close()

    def test_duplicate_requested_names_are_made_unique_and_sanitized(self) -> None:
        workbook = nx.workbook()
        first = nx.sheet(workbook, "One")
        second = nx.sheet(workbook, "Two")
        nx.write_table(first, ROWS, "Payment Detail 2026")
        nx.write_table(second, ROWS, "Payment Detail 2026")
        path = self.tmp / "unique.xlsx"
        findings = nx.finish(workbook, path, quiet=True)

        reopened = load_workbook(path)
        names = [t.displayName for ws in reopened.worksheets for t in ws.tables.values()]
        reopened.close()
        self.assertEqual(names, ["Payment_Detail_2026", "Payment_Detail_2026_2"])
        self.assertEqual(len(set(names)), 2)
        self.assertEqual(findings, [])

    def test_finish_reports_no_findings_for_a_helper_built_workbook(self) -> None:
        path = self.tmp / "clean.xlsx"
        self.assertEqual(nx.finish(self.build(), path, quiet=True), [])
        self.assertTrue(path.exists())

    def test_finish_reports_an_overlapping_worksheet_autofilter(self) -> None:
        workbook = self.build()
        workbook["Payments"].auto_filter.ref = next(
            iter(workbook["Payments"].tables.values())
        ).ref
        findings = nx.finish(workbook, self.tmp / "overlap.xlsx", quiet=True)

        self.assertTrue(any("overlaps table" in finding for finding in findings), findings)

    def test_finish_reports_an_internal_hash_hyperlink(self) -> None:
        workbook = self.build()
        workbook["Payments"]["E1"] = "Back to index"
        workbook["Payments"]["E1"].hyperlink = "#'Payments'!A1"
        findings = nx.finish(workbook, self.tmp / "hyperlink.xlsx", quiet=True)

        self.assertTrue(any("internal '#' hyperlink" in finding for finding in findings), findings)

    def test_accepts_a_pandas_dataframe_without_importing_pandas_at_module_import(self) -> None:
        source = Path(nx.__file__).read_text(encoding="utf-8")
        self.assertNotIn("import pandas", source, "nova_xlsx must not import pandas")
        self.assertNotIn("pandas", nx.__dict__)

        import pandas

        frame = pandas.DataFrame(ROWS)
        workbook = nx.workbook()
        sheet = nx.sheet(workbook, "Frame")
        table = nx.write_table(sheet, frame, "FrameTable")

        self.assertEqual(table.ref, "A1:C3")
        self.assertEqual([c.value for c in sheet[1]], ["Payment ID", "Amount", "Program"])
        self.assertEqual(nx.finish(workbook, self.tmp / "frame.xlsx", quiet=True), [])

    def test_accepts_list_of_lists_with_a_header_row(self) -> None:
        workbook = nx.workbook()
        sheet = nx.sheet(workbook, "Lists")
        table = nx.write_table(sheet, [["A", "B"], [1, 2], [3, 4]], "ListTable")

        self.assertEqual(table.ref, "A1:B3")
        self.assertEqual([c.value for c in sheet[3]], [3, 4])

    def test_widths_are_capped_and_document_properties_are_set(self) -> None:
        workbook = nx.workbook()
        sheet = nx.sheet(workbook, "Wide")
        nx.write_table(sheet, [{"Note": "x" * 400}], "WideTable")
        nx.set_props(workbook, "Wide report", subject="QA", lang="en-CA")

        self.assertLessEqual(sheet.column_dimensions["A"].width, 60)
        self.assertEqual(workbook.properties.title, "Wide report")
        self.assertEqual(workbook.properties.language, "en-CA")
        self.assertEqual(workbook.properties.creator, "TBS Nova")

    def test_full_recalc_is_applied_by_finish(self) -> None:
        workbook = self.build()
        path = self.tmp / "recalc.xlsx"
        nx.finish(workbook, path, quiet=True)

        reopened = load_workbook(path)
        self.assertTrue(reopened.calculation.fullCalcOnLoad)
        reopened.close()

    def test_exception_sheet_wraps_and_widens_the_issue_column(self) -> None:
        workbook = nx.workbook()
        sheet = nx.sheet(workbook, "Exceptions")
        rows = [{"row_key": "PAY-004", "detail": "Amount must not exceed $100,000."}]
        nx.exception_sheet(sheet, rows, "detail")

        self.assertEqual(sheet.column_dimensions["B"].width, 60)
        self.assertTrue(sheet["B2"].alignment.wrap_text)

    def test_empty_rows_produce_a_note_instead_of_an_invalid_table(self) -> None:
        workbook = nx.workbook()
        sheet = nx.sheet(workbook, "Empty")
        table = nx.write_table(sheet, [], "EmptyTable", header=["A", "B"])

        self.assertIsNone(table)
        self.assertEqual(len(sheet.tables), 0)
        self.assertEqual(sheet["A2"].value, "No records.")


class ChartAndFormatTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.addCleanup(self._tmp.cleanup)
        self.workbook = nx.workbook()
        self.sheet = nx.sheet(self.workbook, "Budget")
        nx.write_table(
            self.sheet,
            [{"Branch": f"Branch {n}", "Actual": 1000 * n} for n in range(1, 5)],
            "Budget",
        )

    def test_bar_chart_is_two_dimensional_titled_and_anchored(self) -> None:
        chart = nx.bar_chart(
            self.sheet, "Actual by branch", "B1:B5", "A2:A5", "E2", y_title="CAD", x_title="Branch"
        )

        self.assertEqual(type(chart).__name__, "BarChart")
        self.assertEqual(chart.type, "col")
        self.assertEqual(chart.grouping, "clustered")
        self.assertIsNotNone(chart.title)
        self.assertIsNotNone(chart.legend)
        self.assertFalse(chart.y_axis.delete)
        self.assertFalse(chart.x_axis.delete)
        self.assertEqual(len(self.sheet._charts), 1)

    def test_line_chart_is_two_dimensional(self) -> None:
        chart = nx.line_chart(self.sheet, "Trend", "B1:B5", "A2:A5", "E20")

        self.assertEqual(type(chart).__name__, "LineChart")
        self.assertFalse(chart.y_axis.delete)

    def test_highlight_quotes_text_and_keeps_numbers_bare(self) -> None:
        numeric = nx.highlight(self.sheet, "B2:B5", ">", 2500)
        text = nx.highlight(self.sheet, "A2:A5", "=", "Branch 2")
        span = nx.highlight(self.sheet, "B2:B5", "between", (1000, 2000))

        self.assertEqual((numeric.operator, numeric.formula), ("greaterThan", ["2500"]))
        self.assertEqual((text.operator, text.formula), ("equal", ['"Branch 2"']))
        self.assertEqual((span.operator, span.formula), ("between", ["1000", "2000"]))
        self.assertEqual(
            sorted(str(rule.sqref) for rule in self.sheet.conditional_formatting), ["A2:A5", "B2:B5"]
        )

    def test_between_needs_two_values(self) -> None:
        with self.assertRaises(ValueError):
            nx.highlight(self.sheet, "B2:B5", "between", 1000)

    def test_data_bar_scales_to_the_range(self) -> None:
        rule = nx.data_bar(self.sheet, "B2:B5")

        self.assertEqual(rule.dataBar.cfvo[0].type, "min")
        self.assertEqual(rule.dataBar.cfvo[1].type, "max")

    def test_a_workbook_with_charts_and_formats_still_validates(self) -> None:
        nx.bar_chart(self.sheet, "Actual by branch", "B1:B5", "A2:A5", "E2", y_title="CAD")
        nx.note_row(self.sheet, "Chart description: actual spend by branch, highest is Branch 4.")
        nx.highlight(self.sheet, "B2:B5", ">", 2500)
        nx.data_bar(self.sheet, "B2:B5")
        path = self.tmp / "charts.xlsx"

        findings = nx.finish(self.workbook, path, quiet=True)

        self.assertEqual(findings, [])
        reopened = load_workbook(path)
        self.assertEqual(len(reopened["Budget"]._charts), 1)

    def test_styles_exposes_ready_made_openpyxl_objects(self) -> None:
        registry = nx.styles()

        self.assertEqual(registry["header_font"].name, "Calibri")
        self.assertTrue(registry["header_font"].bold)
        self.assertEqual(registry["header_fill"].fill_type, "solid")
        self.assertTrue(registry["wrap"].wrap_text)
        self.assertIsNotNone(registry["thin_border"].bottom)


class HelpIndexTests(unittest.TestCase):
    def test_help_prints_the_api_index(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()) as captured:
            text = nx.help()

        self.assertIn("nx.bar_chart(", text)
        self.assertIn("do not read the module source", text.casefold())
        self.assertEqual(captured.getvalue().strip(), text.strip())


class FormatsTests(unittest.TestCase):
    """formats= must accept both theme keys and raw Excel number format codes."""

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.addCleanup(self._tmp.cleanup)

    def reopen(self, workbook, name="formats.xlsx"):
        path = self.tmp / name
        nx.finish(workbook, path, quiet=True)
        return load_workbook(path)["Budget"]

    def test_raw_number_format_codes_survive_save_and_reopen(self) -> None:
        workbook = nx.workbook()
        sheet = nx.sheet(workbook, "Budget")
        nx.write_table(
            sheet,
            [{"Program": "Digital Access", "Spend": 46700, "Variance": 0.125}],
            "Budget",
            formats={"Spend": '$#,##0.00', "Variance": "0.0%"},
        )
        reopened = self.reopen(workbook)

        self.assertEqual(reopened["B2"].number_format, '$#,##0.00')
        self.assertEqual(reopened["C2"].number_format, "0.0%")
        # The body font and alignment still come from the text style.
        self.assertEqual(reopened["B2"].font.name, nx.FONT_NAME)

    def test_theme_key_still_maps_to_the_named_style(self) -> None:
        workbook = nx.workbook()
        sheet = nx.sheet(workbook, "Budget")
        nx.write_table(
            sheet,
            [{"Program": "Digital Access", "Spend": 46700}],
            "Budget",
            formats={"Spend": "currency"},
        )
        reopened = self.reopen(workbook, "theme.xlsx")

        self.assertEqual(reopened["B2"].style, "nova_currency")
        self.assertEqual(reopened["B2"].number_format, nx.theme()["currency"]["number_format"])

    def test_formats_may_be_a_list_aligned_to_the_columns(self) -> None:
        workbook = nx.workbook()
        sheet = nx.sheet(workbook, "Budget")
        nx.write_table(
            sheet,
            [{"Program": "Digital Access", "Spend": 46700, "Variance": 0.125}],
            "Budget",
            formats=[None, "currency", "0.0%"],
        )
        reopened = self.reopen(workbook, "list.xlsx")

        self.assertEqual(reopened["A2"].style, "nova_text")
        self.assertEqual(reopened["B2"].style, "nova_currency")
        self.assertEqual(reopened["C2"].number_format, "0.0%")

    def test_exception_sheet_passes_formats_through(self) -> None:
        workbook = nx.workbook()
        sheet = nx.sheet(workbook, "Budget")
        nx.exception_sheet(
            sheet,
            [{"Payment ID": "PAY-001", "Amount": 46700, "Issue": "Over threshold"}],
            "Issue",
            formats={"Amount": '$#,##0.00'},
        )
        reopened = self.reopen(workbook, "exceptions.xlsx")

        self.assertEqual(reopened["B2"].number_format, '$#,##0.00')


class InferredFormatsTests(unittest.TestCase):
    """Columns formats= omits get the default their own values earn."""

    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.tmp = Path(self._tmp.name)
        self.addCleanup(self._tmp.cleanup)

    def reopen(self, workbook, name="inferred.xlsx", title="Budget"):
        path = self.tmp / name
        nx.finish(workbook, path, quiet=True)
        return load_workbook(path)[title]

    def write(self, rows, name="inferred.xlsx", **kwargs):
        workbook = nx.workbook()
        sheet = nx.sheet(workbook, "Budget")
        nx.write_table(sheet, rows, "Budget", **kwargs)
        return self.reopen(workbook, name)

    def test_an_integer_column_infers_the_thousands_format(self) -> None:
        sheet = self.write([{"Units": 1200}, {"Units": 340}], "int.xlsx")

        self.assertEqual(sheet["A2"].number_format, "#,##0")
        self.assertEqual(sheet["A2"].style, "nova_int")

    def test_a_fractional_column_infers_two_decimals(self) -> None:
        sheet = self.write([{"Hours": 7.5}, {"Hours": 12}], "float.xlsx")

        self.assertEqual(sheet["A2"].number_format, "#,##0.00")

    def test_a_money_named_column_infers_the_theme_currency_style(self) -> None:
        sheet = self.write([{"Amount": 46700}, {"Amount": 48400}], "amount.xlsx")

        self.assertEqual(sheet["A2"].style, "nova_currency")
        self.assertEqual(sheet["A2"].number_format, nx.theme()["currency"]["number_format"])

    def test_a_french_money_named_column_also_infers_currency(self) -> None:
        sheet = self.write([{"Montant": 1200}, {"Montant": 340}], "montant.xlsx")

        self.assertEqual(sheet["A2"].style, "nova_currency")

    def test_a_rate_named_column_infers_percent_only_inside_the_unit_range(self) -> None:
        inside = self.write([{"Taux": 0.125}, {"Taux": 0.4}], "pct.xlsx")
        outside = self.write([{"Taux": 12.5}, {"Taux": 40.0}], "pct-out.xlsx")

        self.assertEqual(inside["A2"].style, "nova_percent")
        self.assertEqual(outside["A2"].number_format, "#,##0.00")

    def test_iso_date_strings_become_real_dates_with_the_date_format(self) -> None:
        sheet = self.write([{"Paid on": "2026-01-31"}, {"Paid on": "2026-02-28"}], "dates.xlsx")

        self.assertEqual(sheet["A2"].value, datetime.datetime(2026, 1, 31))
        self.assertEqual(sheet["A2"].number_format, "yyyy-mm-dd")

    def test_a_text_column_is_left_untouched(self) -> None:
        sheet = self.write(
            [{"Program": "Digital Access", "Note": "2026-01-31 revised"}], "text.xlsx"
        )

        self.assertEqual(sheet["A2"].number_format, "General")
        self.assertEqual(sheet["B2"].value, "2026-01-31 revised")
        self.assertEqual(sheet["B2"].number_format, "General")

    def test_a_mixed_column_is_left_untouched(self) -> None:
        sheet = self.write([{"Amount": 46700}, {"Amount": "n/a"}], "mixed.xlsx")

        self.assertEqual(sheet["A2"].number_format, "General")

    def test_explicit_formats_win_over_inference(self) -> None:
        rows = [{"Amount": 46700, "Units": 1200, "Paid on": "2026-01-31"}]
        sheet = self.write(rows, "explicit.xlsx", formats={"Amount": "0.0%", "Units": None})

        self.assertEqual(sheet["A2"].number_format, "0.0%")
        self.assertEqual(sheet["B2"].number_format, "General")
        self.assertEqual(sheet["C2"].number_format, "yyyy-mm-dd")

    def test_a_text_opt_out_keeps_iso_dates_as_strings(self) -> None:
        sheet = self.write([{"Paid on": "2026-01-31"}], "optout.xlsx", formats={"Paid on": "text"})

        self.assertEqual(sheet["A2"].value, "2026-01-31")
        self.assertEqual(sheet["A2"].number_format, "General")

    def test_exception_sheet_inherits_the_same_inference(self) -> None:
        workbook = nx.workbook()
        sheet = nx.sheet(workbook, "Budget")
        nx.exception_sheet(
            sheet,
            [{"Amount": 46700, "Units": 1200, "Issue": "Over threshold"}],
            "Issue",
        )
        reopened = self.reopen(workbook, "exc-inferred.xlsx")

        self.assertEqual(reopened["A2"].style, "nova_currency")
        self.assertEqual(reopened["B2"].number_format, "#,##0")
        self.assertEqual(reopened["C2"].number_format, "General")

    def test_infer_formats_reports_the_defaults_without_writing_anything(self) -> None:
        inferred = nx.infer_formats(
            [
                {"Amount": 46700, "Units": 1200, "Paid on": "2026-01-31", "Program": "Access"},
                {"Amount": None, "Units": 340, "Paid on": "2026-02-28", "Program": ""},
            ]
        )

        self.assertEqual(
            inferred, {"Amount": "currency", "Units": "int", "Paid on": "date"}
        )
        self.assertNotIn("Program", inferred)

    def test_infer_formats_skips_the_header_row_of_a_sequence_table(self) -> None:
        inferred = nx.infer_formats([["Units", "Hours"], [1200, 7.5], [340, 12]])

        self.assertEqual(inferred, {"Units": "int", "Hours": "#,##0.00"})


class AutofitTolerantCapTest(unittest.TestCase):
    def test_non_integer_cap_is_ignored(self):
        import openpyxl
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.append(["Payment ID", "Amount"])
        ws.append(["PAY-001", 1000])
        nx.autofit(ws, [{"Payment ID": "PAY-001"}])  # rows passed where cap belongs
        self.assertGreaterEqual(ws.column_dimensions["A"].width, 9)


class ToleranceTests(unittest.TestCase):
    """Paths that used to raise mid-build now degrade with a clear message instead."""

    def setUp(self) -> None:
        self.wb = nx.workbook()

    def capture(self, call):
        with contextlib.redirect_stdout(io.StringIO()) as captured:
            result = call()
        return result, captured.getvalue()

    def test_title_block_stringifies_values_openpyxl_would_reject(self) -> None:
        sheet = nx.sheet(self.wb, "Title")
        nx.title_block(sheet, {"en": "Budget"}, fr=["Budget"], note=("draft",))

        self.assertEqual(sheet["A1"].value, "{'en': 'Budget'}")
        self.assertEqual(sheet["A2"].value, "['Budget']")
        self.assertEqual(sheet["A3"].value, "('draft',)")

    def test_an_empty_result_set_writes_a_no_records_note_instead_of_raising(self) -> None:
        sheet = nx.sheet(self.wb, "Empty")

        self.assertIsNone(nx.write_table(sheet, [], "Exceptions"))
        self.assertIsNone(nx.write_table(nx.sheet(self.wb, "None"), None, "Exceptions"))
        self.assertEqual(sheet["A1"].value, "No records.")

    def test_rows_longer_than_the_header_widen_it_instead_of_losing_values(self) -> None:
        sheet = nx.sheet(self.wb, "Ragged")
        _, printed = self.capture(
            lambda: nx.write_table(sheet, [["Payment ID", "Amount"], ["PAY-001", 1, "extra"]], "R")
        )

        self.assertEqual([cell.value for cell in sheet[1]], ["Payment ID", "Amount", "Column 3"])
        self.assertEqual(sheet["C2"].value, "extra")
        self.assertIn("more values than headers", printed)

    def test_short_rows_still_pad_with_blanks(self) -> None:
        sheet = nx.sheet(self.wb, "Short")
        nx.write_table(sheet, [["Payment ID", "Amount"], ["PAY-001"]], "S")

        self.assertIsNone(sheet["B2"].value)

    def test_blank_and_none_headers_become_numbered_columns(self) -> None:
        sheet = nx.sheet(self.wb, "Blank")
        nx.write_table(sheet, [[None, "Amount", "  "], ["PAY-001", 1, 2]], "B")

        self.assertEqual([cell.value for cell in sheet[1]], ["Column 1", "Amount", "Column 3"])

    def test_a_column_to_values_mapping_is_transposed_rather_than_iterated(self) -> None:
        sheet = nx.sheet(self.wb, "Mapping")
        nx.write_table(sheet, {"Payment ID": ["PAY-001", "PAY-002"], "Amount": [1, 2]}, "M")

        self.assertEqual([cell.value for cell in sheet[1]], ["Payment ID", "Amount"])
        self.assertEqual([cell.value for cell in sheet[3]], ["PAY-002", 2])

    def test_duplicate_titles_get_unique_sanitized_sheet_names(self) -> None:
        first = nx.sheet(self.wb, "Budget/Q1")
        second = nx.sheet(self.wb, "Budget/Q1")

        self.assertEqual(first.title, "Budget Q1")
        self.assertNotEqual(second.title, first.title)
        self.assertLessEqual(len(second.title), 31)

    def test_duplicate_table_names_are_made_unique_across_the_workbook(self) -> None:
        first = nx.write_table(nx.sheet(self.wb, "One"), ROWS, "Payments")
        second = nx.write_table(nx.sheet(self.wb, "Two"), ROWS, "Payments")

        self.assertNotEqual(first.displayName.casefold(), second.displayName.casefold())

    def test_colours_accept_a_leading_hash_and_short_hex(self) -> None:
        sheet = nx.sheet(self.wb, "Colour")
        nx.write_table(sheet, ROWS, "Colour")
        rule = nx.highlight(sheet, "B2:B3", ">", 1, fill="#FFF2CC")
        short = nx.highlight(sheet, "B2:B3", ">", 1, fill="FC0")
        bar = nx.data_bar(sheet, "B2:B3", colour="#638EC6")

        self.assertEqual(rule.dxf.fill.start_color.rgb, "FFFFF2CC")
        self.assertEqual(short.dxf.fill.start_color.rgb, "FFFFCC00")
        self.assertEqual(bar.dataBar.color.rgb, "FF638EC6")

    def test_an_unusable_colour_falls_back_with_a_note_instead_of_raising(self) -> None:
        sheet = nx.sheet(self.wb, "BadColour")
        nx.write_table(sheet, ROWS, "BadColour")
        rule, printed = self.capture(
            lambda: nx.highlight(sheet, "B2:B3", ">", 1, fill="not a colour")
        )

        self.assertEqual(rule.dxf.fill.start_color.rgb, "FFFFF2CC")
        self.assertIn("not an RGB/ARGB hex value", printed)

    def test_named_operators_work_and_an_unknown_one_says_what_is_accepted(self) -> None:
        sheet = nx.sheet(self.wb, "Ops")
        nx.write_table(sheet, ROWS, "Ops")

        self.assertEqual(nx.highlight(sheet, "B2:B3", "gt", 1).operator, "greaterThan")
        self.assertEqual(nx.highlight(sheet, "B2:B3", "not between", (1, 2)).operator, "notBetween")
        with self.assertRaises(ValueError) as raised:
            nx.highlight(sheet, "B2:B3", "bogus", 1)

        self.assertIn("unknown operator", str(raised.exception))

    def test_charts_accept_a_sheet_qualified_range(self) -> None:
        sheet = nx.sheet(self.wb, "Data")
        nx.write_table(sheet, ROWS, "Data")
        other = nx.sheet(self.wb, "Chart")

        self.assertIsNotNone(nx.bar_chart(other, "Spend", "'Data'!B1:B3", cats="Data!A2:A3"))
        self.assertIsNotNone(nx.line_chart(other, "Trend", "Data!B1:B3"))

    def test_a_chart_range_that_is_not_a_range_says_what_to_pass(self) -> None:
        sheet = nx.sheet(self.wb, "BadRange")
        nx.write_table(sheet, ROWS, "BadRange")
        with self.assertRaises(ValueError) as raised:
            nx.bar_chart(sheet, "Spend", "the amount column")

        self.assertIn("is not a cell range", str(raised.exception))

    def test_autofit_ignores_widths_that_are_not_numbers(self) -> None:
        sheet = nx.sheet(self.wb, "Widths")
        nx.write_table(sheet, ROWS, "Widths")
        _, printed = self.capture(lambda: nx.autofit(sheet, widths=["wide", 14]))

        self.assertEqual(sheet.column_dimensions["B"].width, 14)
        self.assertIn("ignoring non-numeric width", printed)

    def test_a_workbook_built_through_the_tolerant_paths_still_validates(self) -> None:
        sheet = nx.sheet(self.wb, "Report")
        with contextlib.redirect_stdout(io.StringIO()):
            nx.title_block(sheet, {"en": "Budget"}, note=("draft",))
            nx.write_table(sheet, [["Payment ID", "Amount"], ["PAY-001", 1, "extra"]], "Report")
            nx.write_table(nx.sheet(self.wb, "Empty"), [], "Empty")
            with tempfile.TemporaryDirectory() as tmp:
                findings = nx.finish(self.wb, Path(tmp) / "tolerant.xlsx", quiet=True)

        self.assertEqual(findings, [])


class HelpTests(unittest.TestCase):
    def test_help_with_a_name_prints_one_entry_with_its_full_docstring(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()) as captured:
            text = nx.help("write_table")

        self.assertTrue(text.startswith("write_table(ws"), text[:60])
        self.assertIn("formats accepts {column: format}", text)
        self.assertNotIn("nx.bar_chart(", text)
        self.assertEqual(captured.getvalue().strip(), text.strip())

    def test_help_with_an_unknown_name_lists_the_available_helpers(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()):
            text = nx.help("rules")

        self.assertIn("Unknown helper 'rules'", text)
        self.assertIn("write_table", text)

    def test_help_without_a_name_still_prints_the_whole_index(self) -> None:
        with contextlib.redirect_stdout(io.StringIO()):
            text = nx.help()

        self.assertIn("nx.write_table(", text)
        self.assertIn("nx.finish(", text)


if __name__ == "__main__":
    unittest.main()
