#!/usr/bin/env python3
"""Structurally validate an XLSX package and preserve formulas while reopening."""

import argparse
import zipfile
from pathlib import Path
from xml.etree import ElementTree

from openpyxl import load_workbook
from openpyxl.worksheet.cell_range import CellRange


REQUIRED_PARTS = {
    "[Content_Types].xml",
    "_rels/.rels",
    "xl/workbook.xml",
}


def ranges_overlap(first: str, second: str) -> bool:
    first_range = CellRange(first)
    second_range = CellRange(second)
    return not (
        first_range.max_col < second_range.min_col
        or second_range.max_col < first_range.min_col
        or first_range.max_row < second_range.min_row
        or second_range.max_row < first_range.min_row
    )


def find_overlapping_table_filters(workbook) -> list[str]:
    conflicts = []
    for sheet in workbook.worksheets:
        worksheet_filter = sheet.auto_filter.ref
        if not worksheet_filter:
            continue
        for table in sheet.tables.values():
            if ranges_overlap(worksheet_filter, table.ref):
                conflicts.append(
                    f"{sheet.title}: worksheet AutoFilter {worksheet_filter} overlaps "
                    f"table {table.displayName} {table.ref}"
                )
    return conflicts


def analyze_formulas(workbook) -> tuple[int, list[str]]:
    formula_count = 0
    current_row_structured_formulas = []
    for sheet in workbook.worksheets:
        for row in sheet.iter_rows():
            for cell in row:
                if cell.data_type != "f":
                    continue
                formula_count += 1
                if isinstance(cell.value, str) and (
                    "[@" in cell.value or "#this row" in cell.value.casefold()
                ):
                    current_row_structured_formulas.append(
                        f"{sheet.title}!{cell.coordinate}: {cell.value}"
                    )
    return formula_count, current_row_structured_formulas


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

    workbook = load_workbook(args.path, data_only=False, read_only=False)
    filter_conflicts = find_overlapping_table_filters(workbook)
    if filter_conflicts:
        workbook.close()
        raise ValueError(
            "Excel rejects worksheet AutoFilters that overlap table AutoFilters: "
            + "; ".join(filter_conflicts)
        )

    formula_count, current_row_structured_formulas = analyze_formulas(workbook)
    if current_row_structured_formulas:
        workbook.close()
        examples = current_row_structured_formulas[:5]
        remaining_count = len(current_row_structured_formulas) - len(examples)
        remainder = f"; ... and {remaining_count} more" if remaining_count else ""
        raise ValueError(
            "Native Excel may remove exported current-row structured formulas during repair; "
            "use A1-style row references instead: "
            + "; ".join(examples)
            + remainder
        )

    merged_range_count = 0
    chart_count = 0
    large_sheets = []
    hidden_sheets = []
    for sheet in workbook.worksheets:
        merged_range_count += len(sheet.merged_cells.ranges)
        chart_count += len(sheet._charts)
        if sheet.sheet_state != "visible":
            hidden_sheets.append(sheet.title)
        if sheet.max_row * sheet.max_column > 1_000_000:
            large_sheets.append(sheet.title)
    print(
        {
            "path": str(args.path),
            "sheets": len(workbook.sheetnames),
            "formula_cells": formula_count,
            "charts": chart_count,
            "merged_ranges": merged_range_count,
            "hidden_sheets": hidden_sheets,
            "large_sheets": large_sheets,
        }
    )
    if merged_range_count:
        print(
            f"WARNING: {merged_range_count} merged range(s) were detected; "
            "confirm they do not impede navigation or table structure."
        )
    if hidden_sheets:
        print(f"WARNING: Hidden sheets may contain sensitive or essential content: {hidden_sheets}")
    if large_sheets:
        print(f"WARNING: Large sheets need performance and navigation review: {large_sheets}")
    workbook.close()
    print(
        "Manual review: recalculate in Excel-compatible software, verify results and charts, "
        "and run Microsoft Excel Accessibility Checker."
    )
    print(f"Structurally valid XLSX: {args.path}")


if __name__ == "__main__":
    main()
