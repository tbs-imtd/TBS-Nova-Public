#!/usr/bin/env python3

import sys
import unittest
from pathlib import Path

from openpyxl import Workbook
from openpyxl.worksheet.table import Table

sys.path.insert(0, str(Path(__file__).resolve().parent))

from validate_xlsx import analyze_formulas, find_overlapping_table_filters


class XlsxCompatibilityValidationTests(unittest.TestCase):
    def create_workbook(self) -> Workbook:
        workbook = Workbook()
        sheet = workbook.active
        sheet.title = "Tracker"
        sheet.append(["Task", "Owner"])
        sheet.append(["Prepare brief", "Alex"])
        sheet.add_table(Table(displayName="TaskTable", ref="A1:B2"))
        return workbook

    def test_rejects_worksheet_filter_overlapping_table(self) -> None:
        workbook = self.create_workbook()
        workbook.active.auto_filter.ref = "A1:B2"

        self.assertEqual(
            find_overlapping_table_filters(workbook),
            ["Tracker: worksheet AutoFilter A1:B2 overlaps table TaskTable A1:B2"],
        )

    def test_accepts_table_filter_without_worksheet_filter(self) -> None:
        workbook = self.create_workbook()

        self.assertEqual(find_overlapping_table_filters(workbook), [])

    def test_accepts_non_overlapping_worksheet_filter(self) -> None:
        workbook = self.create_workbook()
        workbook.active.auto_filter.ref = "D1:E2"

        self.assertEqual(find_overlapping_table_filters(workbook), [])

    def test_rejects_current_row_structured_formula(self) -> None:
        workbook = self.create_workbook()
        workbook.active["C2"] = '=IF([@Owner]="Alex",1,0)'

        self.assertEqual(
            analyze_formulas(workbook),
            (1, ['Tracker!C2: =IF([@Owner]="Alex",1,0)']),
        )

    def test_accepts_whole_column_structured_formula(self) -> None:
        workbook = self.create_workbook()
        workbook.active["C2"] = '=COUNTIF(TaskTable[Owner],"Alex")'

        self.assertEqual(analyze_formulas(workbook), (1, []))

    def test_rejects_explicit_this_row_structured_formula(self) -> None:
        workbook = self.create_workbook()
        workbook.active["C2"] = '=IF(TaskTable[[#This Row],[Owner]]="Alex",1,0)'

        self.assertEqual(
            analyze_formulas(workbook),
            (1, ['Tracker!C2: =IF(TaskTable[[#This Row],[Owner]]="Alex",1,0)']),
        )


if __name__ == "__main__":
    unittest.main()
