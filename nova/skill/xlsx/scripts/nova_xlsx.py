#!/usr/bin/env python3
"""Thin openpyxl wrappers that build accessible TBS workbooks and verify them on save.

Every helper is a convenience over openpyxl, never a replacement: the objects returned are
plain openpyxl objects, so dropping to the library for anything not covered here is safe.
The helpers guarantee the accessibility rules in SKILL.md - one rectangular table per region,
a unique sanitized table displayName, a frozen header row, table-owned AutoFilter only,
no merged cells, readable widths, and document properties - so callers do not re-implement them.

Usage:
    import sys; sys.path.insert(0, '/mnt/data/xlsx/scripts')
    import nova_xlsx as nx
"""

from __future__ import annotations

import contextlib
import datetime as _dt
import inspect
import io
import re
import sys
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, NamedStyle, PatternFill, Side
from openpyxl.utils import get_column_letter, range_boundaries
from openpyxl.worksheet.table import Table, TableStyleInfo
from openpyxl.worksheet.worksheet import Worksheet

__all__ = [
    "theme",
    "sheet",
    "write_table",
    "infer_formats",
    "title_block",
    "kv_block",
    "note_row",
    "exception_sheet",
    "autofit",
    "styles",
    "bar_chart",
    "line_chart",
    "highlight",
    "data_bar",
    "set_props",
    "full_recalc",
    "finish",
    "workbook",
    "help",
]

FONT_NAME = "Calibri"
FONT_SIZE = 11
HEADER_FILL = "FF1F3B57"
BANNER_FILL = "FFEDF1F5"
INVALID_SHEET_CHARS = re.compile(r"[\[\]\:\*\?\/\\]")
MAX_SHEET_NAME = 31
ISO_DATE = re.compile(r"^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?Z?)?$")
CURRENCY_WORDS = re.compile(
    r"amount|cost|budget|forecast|actual|variance|total|price|\$|\b(?:cad|usd)\b|montant|"
    r"co[uû]ts?|[ée]cart|prix",
    re.IGNORECASE,
)
PERCENT_WORDS = re.compile(r"percent|pct|ratio|share|%|taux|pourcentage", re.IGNORECASE)


def theme() -> dict[str, dict]:
    """Return the named-style registry (Calibri; currency/percent/int/date/header/note/title/label)."""
    return {
        "text": {"number_format": "General"},
        "currency": {"number_format": '"$"#,##0.00', "horizontal": "right"},
        "percent": {"number_format": "0.0%", "horizontal": "right"},
        "int": {"number_format": "#,##0", "horizontal": "right"},
        "date": {"number_format": "yyyy-mm-dd", "horizontal": "left"},
        "header": {"bold": True, "color": "FFFFFFFF", "fill": HEADER_FILL, "wrap": True},
        "note": {"italic": True, "color": "FF44546A", "wrap": True},
        "title": {"bold": True, "size": 14},
        "label": {"bold": True},
        "wrap": {"wrap": True, "vertical": "top"},
    }


def _style_name(key: str) -> str:
    """Return the workbook-scoped NamedStyle name for a theme key."""
    return f"nova_{key}"


def _ensure_styles(wb: Workbook) -> None:
    """Register every theme style on the workbook exactly once (idempotent)."""
    existing = set(wb.named_styles)
    thin = Side(style="thin", color="FFBFC7D1")
    for key, spec in theme().items():
        name = _style_name(key)
        if name in existing:
            continue
        style = NamedStyle(name=name)
        style.font = Font(
            name=FONT_NAME,
            size=spec.get("size", FONT_SIZE),
            bold=spec.get("bold", False),
            italic=spec.get("italic", False),
            color=spec.get("color", "FF000000"),
        )
        style.number_format = spec.get("number_format", "General")
        style.alignment = Alignment(
            horizontal=spec.get("horizontal"),
            vertical=spec.get("vertical", "center"),
            wrap_text=spec.get("wrap", False),
        )
        if spec.get("fill"):
            style.fill = PatternFill("solid", fgColor=spec["fill"])
        if key == "header":
            style.border = Border(bottom=thin)
        wb.add_named_style(style)


def _state(ws: Worksheet) -> dict:
    """Return (creating if needed) the helper's private bookkeeping dict for a worksheet."""
    if not hasattr(ws, "_nova"):
        ws._nova = {"next_row": 1, "freeze": True, "widths": None, "tables": 0}
    return ws._nova


def _wb_state(wb: Workbook) -> dict:
    """Return (creating if needed) the helper's private bookkeeping dict for a workbook."""
    if not hasattr(wb, "_nova"):
        wb._nova = {"table_names": set(), "claimed": False}
    return wb._nova


def _apply(cell, key: str) -> None:
    """Apply a theme key's named style, or set any other string as a raw Excel number format code."""
    if key in theme():
        cell.style = _style_name(key)
        return
    # Not a theme key: keep the body font and alignment from the text style and treat the value as
    # an Excel number format code ('$#,##0.00', '0.0%', 'yyyy-mm-dd'), so codes are never dropped.
    cell.style = _style_name("text")
    code = str(key).strip()
    if code:
        cell.number_format = code


def sanitize_sheet_name(title: str, maxlen: int = MAX_SHEET_NAME) -> str:
    """Return a legal Excel sheet name: invalid characters stripped, trimmed to maxlen."""
    cleaned = INVALID_SHEET_CHARS.sub(" ", str(title)).strip() or "Sheet"
    return cleaned[:maxlen].strip()


def sheet(wb: Workbook, title: str, widths=None, freeze: bool = True) -> Worksheet:
    """Create (or claim the pristine default) worksheet named title; widths may be a list or {header: width}."""
    _ensure_styles(wb)
    name = sanitize_sheet_name(title)
    suffix = 2
    while name in wb.sheetnames:
        tail = f" ({suffix})"
        name = sanitize_sheet_name(title, MAX_SHEET_NAME - len(tail)) + tail
        suffix += 1
    wb_state = _wb_state(wb)
    default = wb.active
    if (
        not wb_state["claimed"]
        and len(wb.sheetnames) == 1
        and default is not None
        and default.max_row == 1
        and default.max_column == 1
        and default["A1"].value is None
    ):
        # Claim the pristine default sheet once; a second call must not rename the same sheet again.
        wb_state["claimed"] = True
        default.title = name
        ws = default
    else:
        ws = wb.create_sheet(title=name)
    state = _state(ws)
    state.update({"next_row": 1, "freeze": freeze, "widths": widths, "tables": 0})
    ws.sheet_view.showGridLines = True
    return ws


def _sanitize_table_name(wb: Workbook, name: str) -> str:
    """Return a unique, Excel-legal table displayName (letters/digits/underscore, never a duplicate)."""
    cleaned = re.sub(r"[^0-9A-Za-z_]", "_", str(name)).strip("_") or "Table"
    if not cleaned[0].isalpha() and cleaned[0] != "_":
        cleaned = f"T_{cleaned}"
    cleaned = cleaned[:200]
    used = _wb_state(wb)["table_names"]
    candidate = cleaned
    suffix = 2
    while candidate.casefold() in used:
        candidate = f"{cleaned}_{suffix}"
        suffix += 1
    used.add(candidate.casefold())
    return candidate


def _normalize(rows_or_df, header=None):
    """Return (header list, list of row lists) from a DataFrame, list of dicts, or list of sequences."""
    if rows_or_df is None:
        return list(header or []), []
    if hasattr(rows_or_df, "columns") and hasattr(rows_or_df, "itertuples"):
        # pandas DataFrame; pandas is imported lazily by the caller, never by this module.
        cols = [str(c) for c in rows_or_df.columns]
        data = [list(row) for row in rows_or_df.itertuples(index=False, name=None)]
        return (list(header) if header else cols), data
    if isinstance(rows_or_df, dict):
        # A {column: values} mapping, not a row: transpose it rather than iterating the keys.
        cols = list(header) if header else [str(c) for c in rows_or_df]
        columns_data = [list(rows_or_df.get(c, [])) for c in cols]
        depth = max((len(values) for values in columns_data), default=0)
        return cols, [
            [values[i] if i < len(values) else None for values in columns_data] for i in range(depth)
        ]
    rows = list(rows_or_df)
    if not rows:
        return list(header or []), []
    if isinstance(rows[0], dict):
        cols = list(header) if header else list(rows[0].keys())
        return cols, [[row.get(c) for c in cols] for row in rows]
    if header:
        return list(header), [list(r) for r in rows]
    return list(rows[0]), [list(r) for r in rows[1:]]


def _coerce(value):
    """Return a value openpyxl can write, stringifying anything it would reject."""
    if value is None or isinstance(value, (str, int, float, bool, _dt.datetime, _dt.date, _dt.time)):
        return value
    return str(value)


def _argb(colour, default: str) -> str:
    """Return an 8-digit ARGB string from '#RGB', '#RRGGBB', 'RRGGBB' or 'AARRGGBB'; never raises."""
    text = str(colour).strip().lstrip("#").removeprefix("0x").removeprefix("0X").upper()
    if len(text) == 3 and all(char in "0123456789ABCDEF" for char in text):
        text = "".join(char * 2 for char in text)
    if len(text) == 6 and all(char in "0123456789ABCDEF" for char in text):
        return f"FF{text}"
    if len(text) == 8 and all(char in "0123456789ABCDEF" for char in text):
        return text
    print(f"colour: {colour!r} is not an RGB/ARGB hex value; using {default}.")
    return default


def _label(value, index: int) -> str:
    """Return a usable column header: the label's text, or 'Column N' when it is blank or None."""
    text = "" if value is None else str(value).strip()
    return text or f"Column {index}"


def _normalize_formats(formats, columns) -> dict:
    """Return {column label: theme key, Excel format code, or None} from a dict or a list aligned to columns.

    A None entry is kept, not dropped: an explicit None (like 'text') opts that column out of the
    inferred default, and only columns absent from the mapping are inferred.
    """
    if formats is None:
        return {}
    if isinstance(formats, dict):
        return {str(label): value for label, value in formats.items()}
    if isinstance(formats, (list, tuple)):
        return {str(label): value for label, value in zip(columns, formats)}
    raise TypeError("formats must be {column: format} or a list of formats aligned to the columns")


def _iso_date(value):
    """Return the date a 'YYYY-MM-DD' (or ISO datetime) string names, or None when it is not one."""
    if not isinstance(value, str):
        return None
    match = ISO_DATE.match(value.strip())
    if match is None:
        return None
    try:
        return _dt.date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
    except ValueError:
        return None


def _infer_column(label: str, values: list) -> str | None:
    """Return the format one column's non-empty values earn, or None to leave the column untouched."""
    if all(isinstance(v, (_dt.datetime, _dt.date)) or _iso_date(v) is not None for v in values):
        return "date"
    numbers = [v for v in values if isinstance(v, (int, float)) and not isinstance(v, bool)]
    if len(numbers) != len(values):
        return None  # mixed or text: the caller's own formatting, or none, stands.
    if PERCENT_WORDS.search(label):
        return "percent" if all(-1 <= float(n) <= 1 for n in numbers) else "#,##0.00"
    if CURRENCY_WORDS.search(label):
        return "currency"
    return "int" if all(float(n).is_integer() for n in numbers) else "#,##0.00"


def infer_formats(rows, header=None) -> dict:
    """Return the {column: format} defaults a table's own values earn - dates, integers, decimals, and currency/percent columns named as such.

    The header row is never sampled and None/'' cells are ignored. A column whose non-empty values
    are all dates (datetime objects, or 'YYYY-MM-DD' strings) infers 'date'; all-integral numbers
    infer 'int' ('#,##0') and any fractional part infers '#,##0.00'; a numeric column whose name
    reads like money (amount, cost, budget, price, montant, coût, écart, ...) infers 'currency',
    and one that reads like a rate (percent, pct, ratio, share, taux, ...) infers 'percent' when
    every value sits in [-1, 1]. Mixed and text columns return nothing and are left untouched.
    write_table applies this to every column formats= does not name.
    """
    columns, data = _normalize(rows, header)
    columns = [_label(label, index) for index, label in enumerate(columns, start=1)]
    inferred: dict[str, str] = {}
    for position, label in enumerate(columns):
        values = [
            row[position]
            for row in data
            if position < len(row) and row[position] is not None and row[position] != ""
        ]
        key = _infer_column(label, values) if values else None
        if key is not None:
            inferred[label] = key
    return inferred


def write_table(ws: Worksheet, rows_or_df, name: str, header=None, formats=None) -> Table | None:
    """Write one accessible table (unique displayName, frozen header, table-owned filter); every column formats= does not name gets the default nx.infer_formats gives it.

    formats accepts {column: format} or a list aligned to the columns, and always wins over the
    inferred default. Each format is either a theme() key ('currency', 'percent', 'int', 'date',
    'text', 'wrap') or a raw Excel number format code, written to the cell verbatim - for example:

        nx.write_table(ws, rows, "Budget", formats={"Spend": '$#,##0.00', "Variance": "0.0%"})
        nx.write_table(ws, rows, "Budget", formats=["text", '$#,##0.00', "0.0%"])

    Columns formats= omits are inferred from their own values (see nx.infer_formats): dates,
    '#,##0' integers, '#,##0.00' decimals, and currency/percent columns named as such. Pass
    formats={"Col": None} or formats={"Col": "text"} to opt one column out and leave it General.
    A column inferred as a date whose values are 'YYYY-MM-DD' strings is written as real date
    objects, so Excel sorts and filters it as dates; an opted-out column keeps its strings.
    """
    wb = ws.parent
    _ensure_styles(wb)
    state = _state(ws)
    columns, data = _normalize(rows_or_df, header)
    widest = max((len(row) for row in data), default=0)
    if not columns and not data:
        # An empty result set is a normal outcome, not an error: say so and leave the sheet valid.
        note_row(ws, "No records.")
        return None
    if len(columns) < widest:
        # Ragged rows: widen the header rather than silently dropping the trailing values.
        print(
            f"write_table: {sum(1 for row in data if len(row) > len(columns))} row(s) had more "
            f"values than headers; added Column {len(columns) + 1}-{widest}."
        )
        columns = list(columns) + [None] * (widest - len(columns))
    columns = [_label(label, index) for index, label in enumerate(columns, start=1)]
    formats = _normalize_formats(formats, columns)
    inferred = infer_formats(data, columns)
    resolved = {
        label: (formats[label] if label in formats else inferred.get(label)) for label in columns
    }
    dates = {
        label
        for label in columns
        if inferred.get(label) == "date" and resolved.get(label) not in (None, "text")
    }
    header_row = state["next_row"]
    for index, label in enumerate(columns, start=1):
        cell = ws.cell(row=header_row, column=index, value=label)
        _apply(cell, "header")
    for offset, row in enumerate(data, start=1):
        for index, label in enumerate(columns, start=1):
            value = _coerce(row[index - 1] if index - 1 < len(row) else None)
            if label in dates and isinstance(value, str):
                # An ISO string left as text sorts and filters as text: write the real date.
                value = _iso_date(value) or value
            cell = ws.cell(row=header_row + offset, column=index, value=value)
            key = resolved.get(str(label))
            if key is None and isinstance(value, (_dt.datetime, _dt.date)):
                key = "date"
            _apply(cell, key or "text")
    last_row = header_row + len(data)
    state["next_row"] = last_row + 2
    ws.row_dimensions[header_row].height = 28
    if state["freeze"]:
        ws.freeze_panes = ws.cell(row=header_row + 1, column=1)
    autofit(ws, widths=state["widths"], columns=columns)
    # A worksheet AutoFilter over a table range makes Excel repair the file: the table owns
    # its filter, so the helpers never touch ws.auto_filter.
    if not data:
        state["next_row"] = last_row + 1
        note_row(ws, "No records.")
        return None
    table = Table(displayName=_sanitize_table_name(wb, name), ref=f"A{header_row}:{get_column_letter(len(columns))}{last_row}")
    table.tableStyleInfo = TableStyleInfo(
        name="TableStyleMedium2", showRowStripes=True, showColumnStripes=False
    )
    ws.add_table(table)
    state["tables"] += 1
    return table


def title_block(ws: Worksheet, en: str, fr: str | None = None, note: str | None = None) -> int:
    """Write a title (and optional French line and note) as plain rows above the table; never merges cells."""
    state = _state(ws)
    row = state["next_row"]
    _apply(ws.cell(row=row, column=1, value=_coerce(en)), "title")
    row += 1
    if fr:
        _apply(ws.cell(row=row, column=1, value=_coerce(fr)), "title")
        row += 1
    if note:
        _apply(ws.cell(row=row, column=1, value=_coerce(note)), "note")
        row += 1
    state["next_row"] = row + 1
    return state["next_row"]


def kv_block(ws: Worksheet, rows) -> int:
    """Write label/value pairs (dict or sequence of pairs) as two plain columns; returns the next free row."""
    state = _state(ws)
    items = rows.items() if isinstance(rows, dict) else rows
    row = state["next_row"]
    for label, value in items:
        _apply(ws.cell(row=row, column=1, value=str(label)), "label")
        coerced = _coerce(value)
        cell = ws.cell(row=row, column=2, value=coerced)
        _apply(cell, "date" if isinstance(coerced, (_dt.datetime, _dt.date)) else "text")
        row += 1
    state["next_row"] = row + 1
    return state["next_row"]


def note_row(ws: Worksheet, text: str) -> int:
    """Write one italic note row in column A; returns the next free row."""
    state = _state(ws)
    _apply(ws.cell(row=state["next_row"], column=1, value=str(text)), "note")
    state["next_row"] += 2
    return state["next_row"]


def exception_sheet(ws: Worksheet, rows, issue_col: str, name: str | None = None, formats=None) -> Table | None:
    """Write an exception listing and widen/wrap issue_col so long findings stay readable; formats is passed to write_table, so unnamed columns get the same inferred defaults."""
    header_row = _state(ws)["next_row"]
    table = write_table(ws, rows, name or f"{ws.title}_Exceptions", formats=formats)
    if table is None:
        return None
    headers = [cell.value for cell in ws[header_row]]
    if issue_col not in headers:
        return table
    index = headers.index(issue_col) + 1
    ws.column_dimensions[get_column_letter(index)].width = 60
    for row in ws.iter_rows(min_row=header_row + 1, min_col=index, max_col=index):
        for cell in row:
            _apply(cell, "wrap")
    return table


def _width(value):
    """Return a column width as a float, or None when the value is not a usable number."""
    try:
        return float(value)
    except (TypeError, ValueError):
        if value is not None:
            print(f"autofit: ignoring non-numeric width {value!r}.")
        return None


def autofit(ws: Worksheet, cap: int = 60, widths=None, columns=None) -> None:
    """Size columns from their content (min 9, max cap); an explicit widths list or {header: width} wins."""
    if not isinstance(cap, int) or isinstance(cap, bool):
        # Tolerate nx.autofit(ws, rows): a non-integer cap is ignored rather than raising.
        cap = 60
    if isinstance(widths, dict) and columns:
        for index, label in enumerate(columns, start=1):
            width = _width(widths.get(label))
            if width is not None:
                ws.column_dimensions[get_column_letter(index)].width = width
        return
    if isinstance(widths, (list, tuple)):
        for index, value in enumerate(widths, start=1):
            width = _width(value)
            if width is not None:
                ws.column_dimensions[get_column_letter(index)].width = width
        return
    longest: dict[int, int] = {}
    for row in ws.iter_rows():
        for cell in row:
            if cell.value is None:
                continue
            text = str(cell.value)
            longest[cell.column] = max(longest.get(cell.column, 0), len(text))
    for column, length in longest.items():
        ws.column_dimensions[get_column_letter(column)].width = max(9, min(cap, length + 3))


def set_props(wb: Workbook, title: str, subject: str | None = None, author: str = "TBS Nova", lang: str = "en-CA") -> None:
    """Set the document properties Excel's Accessibility Checker looks for (title, subject, creator, language)."""
    wb.properties.title = title
    if subject:
        wb.properties.subject = subject
    wb.properties.creator = author
    wb.properties.lastModifiedBy = author
    wb.properties.language = lang


def full_recalc(wb: Workbook) -> None:
    """Ask Excel to fully recalculate on open; the sandbox never runs the calculation engine itself."""
    wb.calculation.calcMode = "auto"
    wb.calculation.fullCalcOnLoad = True


def _extra_findings(wb: Workbook) -> list[str]:
    """Return findings for the workbook defects the Nova executor's office validator penalises."""
    findings: list[str] = []
    seen: dict[str, str] = {}
    for ws in wb.worksheets:
        for table in ws.tables.values():
            key = table.displayName.casefold()
            if key in seen:
                findings.append(
                    f"Duplicate table displayName {table.displayName!r} on {seen[key]} and {ws.title}."
                )
            else:
                seen[key] = ws.title
        for row in ws.iter_rows():
            for cell in row:
                link = cell.hyperlink
                target = getattr(link, "target", None) if link is not None else None
                if isinstance(target, str) and target.startswith("#"):
                    findings.append(
                        f"{ws.title}!{cell.coordinate}: internal '#' hyperlink target; use "
                        'Hyperlink(ref=cell.coordinate, location="\'Sheet\'!A1") instead.'
                    )
    return findings


def _run_validator(path: Path) -> list[str]:
    """Run the bundled validate_xlsx.py logic on a saved file and return its warnings/errors as findings."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import validate_xlsx  # noqa: PLC0415  (same directory; imported lazily so import order is free)

    findings: list[str] = []
    buffer = io.StringIO()
    argv = sys.argv
    sys.argv = ["validate_xlsx.py", str(path)]
    try:
        with contextlib.redirect_stdout(buffer):
            validate_xlsx.main()
    except Exception as error:  # validate_xlsx raises on structural rejections
        findings.append(f"validate_xlsx: {error}")
    finally:
        sys.argv = argv
    for line in buffer.getvalue().splitlines():
        if line.startswith("WARNING:"):
            findings.append(line[len("WARNING:") :].strip())
    return findings


def finish(wb: Workbook, path, title: str | None = None, quiet: bool = False) -> list[str]:
    """Save, reopen to prove the file loads, run validate_xlsx.py, print and return the findings list."""
    target = Path(path)
    if title:
        set_props(wb, title)
    if not wb.properties.title:
        set_props(wb, target.stem)
    full_recalc(wb)
    wb.save(target)
    reopened = load_workbook(target, data_only=False, read_only=False)
    findings = _extra_findings(reopened)
    reopened.close()
    findings.extend(_run_validator(target))
    if not quiet:
        if findings:
            print(f"{len(findings)} finding(s) for {target}:")
            for finding in findings:
                print(f"  - {finding}")
        else:
            print(f"No findings: {target} reopened and validated cleanly.")
        print(
            "Excel-compatible software must recalculate and verify the results on open; "
            "run Microsoft Excel Accessibility Checker before release."
        )
    return findings


def workbook() -> Workbook:
    """Return a new workbook with the theme styles already registered."""
    wb = Workbook()
    _ensure_styles(wb)
    _wb_state(wb)
    return wb


# --- charts and conditional formats -------------------------------------------------------------
# openpyxl's chart and formatting APIs are verbose and easy to get wrong (3D types, deleted axes,
# unquoted string formulas), so these wrappers own the defaults and return the plain openpyxl object.

def styles() -> dict:
    """Return the ready-made openpyxl Fill/Font/Alignment/Border objects, so none are hand-built."""
    thin = Side(style="thin", color="FFBFC7D1")
    return {
        "header_fill": PatternFill("solid", fgColor=HEADER_FILL),
        "banner_fill": PatternFill("solid", fgColor=BANNER_FILL),
        "flag_fill": PatternFill("solid", fgColor="FFFFF2CC"),
        "good_fill": PatternFill("solid", fgColor="FFE2EFDA"),
        "bad_fill": PatternFill("solid", fgColor="FFFCE4E4"),
        "header_font": Font(name=FONT_NAME, size=FONT_SIZE, bold=True, color="FFFFFFFF"),
        "title_font": Font(name=FONT_NAME, size=14, bold=True),
        "label_font": Font(name=FONT_NAME, size=FONT_SIZE, bold=True),
        "note_font": Font(name=FONT_NAME, size=FONT_SIZE, italic=True, color="FF44546A"),
        "body_font": Font(name=FONT_NAME, size=FONT_SIZE),
        "wrap": Alignment(wrap_text=True, vertical="top"),
        "center": Alignment(horizontal="center", vertical="center"),
        "right": Alignment(horizontal="right", vertical="center"),
        "thin_border": Border(left=thin, right=thin, top=thin, bottom=thin),
        "bottom_border": Border(bottom=thin),
    }


def _ref(ws: Worksheet, ref):
    """Return an openpyxl Reference from an existing Reference or an 'A1:B12' range string on ws."""
    from openpyxl.chart import Reference  # lazy: only chart callers pay for openpyxl.chart

    if isinstance(ref, str):
        text = ref.replace("$", "").strip()
        if "!" in text:
            # "'Data'!B1:B12" is what Excel shows, but range_boundaries rejects the qualifier:
            # peel it off and, when it names a real worksheet, chart from that sheet instead.
            qualifier, _, text = text.rpartition("!")
            qualifier = qualifier.strip().strip("'")
            parent = getattr(ws, "parent", None)
            if parent is not None and qualifier in getattr(parent, "sheetnames", []):
                ws = parent[qualifier]
        try:
            min_col, min_row, max_col, max_row = range_boundaries(text)
        except ValueError as error:
            raise ValueError(
                f"{ref!r} is not a cell range; pass 'B1:B12' (the sheet is taken from ws)."
            ) from error
        return Reference(ws, min_col=min_col, min_row=min_row, max_col=max_col, max_row=max_row)
    return ref


def _finish_chart(chart, ws, title, cats, anchor, y_title, x_title, height, width):
    """Apply the accessible chart defaults (title, visible axes, right-hand legend) and anchor it."""
    chart.title = title
    chart.style = 10
    if cats is not None:
        chart.set_categories(_ref(ws, cats))
    chart.y_axis.title = y_title
    chart.x_axis.title = x_title
    # openpyxl writes delete=True by default, which hides the axes in Excel; screen readers and
    # sighted readers both need them, so they are forced visible here.
    chart.y_axis.delete = False
    chart.x_axis.delete = False
    if chart.legend is not None:
        chart.legend.position = "r"
        chart.legend.overlay = False
    chart.height = height
    chart.width = width
    ws.add_chart(chart, anchor)
    return chart


def bar_chart(ws: Worksheet, title: str, data, cats=None, anchor: str = "H2", y_title=None, x_title=None,
              horizontal: bool = False, stacked: bool = False, height: float = 8, width: float = 16):
    """Add a 2D bar/column chart (never 3D) with title, visible axes and legend; pair it with nx.note_row alt text."""
    from openpyxl.chart import BarChart  # lazy: only chart callers pay for openpyxl.chart

    chart = BarChart()
    chart.type = "bar" if horizontal else "col"
    chart.grouping = "stacked" if stacked else "clustered"
    if stacked:
        chart.overlap = 100
    chart.add_data(_ref(ws, data), titles_from_data=True)
    return _finish_chart(chart, ws, title, cats, anchor, y_title, x_title, height, width)


def line_chart(ws: Worksheet, title: str, data, cats=None, anchor: str = "H2", y_title=None, x_title=None,
               height: float = 8, width: float = 16):
    """Add a 2D line chart (never 3D) with title, visible axes and legend; pair it with nx.note_row alt text."""
    from openpyxl.chart import LineChart  # lazy: only chart callers pay for openpyxl.chart

    chart = LineChart()
    chart.add_data(_ref(ws, data), titles_from_data=True)
    return _finish_chart(chart, ws, title, cats, anchor, y_title, x_title, height, width)


_OPERATORS = {
    ">": "greaterThan",
    ">=": "greaterThanOrEqual",
    "<": "lessThan",
    "<=": "lessThanOrEqual",
    "=": "equal",
    "==": "equal",
    "!=": "notEqual",
    "<>": "notEqual",
    "between": "between",
    "notbetween": "notBetween",
    # Names callers reach for instead of the symbols.
    "gt": "greaterThan",
    "ge": "greaterThanOrEqual",
    "gte": "greaterThanOrEqual",
    "lt": "lessThan",
    "le": "lessThanOrEqual",
    "lte": "lessThanOrEqual",
    "eq": "equal",
    "ne": "notEqual",
    "greaterthan": "greaterThan",
    "greaterthanorequal": "greaterThanOrEqual",
    "lessthan": "lessThan",
    "lessthanorequal": "lessThanOrEqual",
    "equal": "equal",
    "notequal": "notEqual",
    "containstext": "containsText",
    "notcontains": "notContains",
    "beginswith": "beginsWith",
    "endswith": "endsWith",
}


def _formula(value) -> str:
    """Return one CellIsRule formula operand: numbers bare, text quoted, a leading '=' stripped."""
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, (int, float)):
        return str(value)
    text = str(value).strip()
    if text.startswith("="):
        return text[1:]
    try:
        float(text.replace(",", ""))
    except ValueError:
        return f'"{text}"'
    return text.replace(",", "")


def highlight(ws: Worksheet, cell_range: str, op: str, value, fill: str = "FFF2CC"):
    """Conditionally fill cells in a range where op holds - nx.highlight(ws, "D2:D51", ">", 10000); ops: > >= < <= = != between notbetween.

    value is a single operand, or a (low, high) pair for 'between'/'notbetween'; fill is an RGB or
    ARGB hex string. Colour alone never conveys meaning: pair it with a column, note or legend.
    """
    from openpyxl.formatting.rule import CellIsRule  # lazy: only formatting callers pay for it

    operator = _OPERATORS.get(re.sub(r"[\s_-]+", "", str(op)).casefold())
    if operator is None:
        raise ValueError(
            f"highlight: unknown operator {op!r}; use one of "
            "> >= < <= = != between notbetween."
        )
    operands = list(value) if isinstance(value, (list, tuple)) else [value]
    if operator in {"between", "notBetween"} and len(operands) != 2:
        raise ValueError(f"{operator} needs two values, got {operands!r}")
    colour = _argb(fill, "FFFFF2CC")
    rule = CellIsRule(
        operator=operator,
        formula=[_formula(item) for item in operands],
        fill=PatternFill("solid", start_color=colour, end_color=colour),
    )
    ws.conditional_formatting.add(cell_range, rule)
    # Colour alone never conveys meaning: keep the flagged condition in a column, note or legend too.
    return rule


def data_bar(ws: Worksheet, cell_range: str, colour: str = "FF638EC6"):
    """Add an in-cell data bar across cell_range, scaled from the range's own minimum to its maximum."""
    from openpyxl.formatting.rule import DataBarRule  # lazy: only formatting callers pay for it

    rule = DataBarRule(start_type="min", end_type="max", color=_argb(colour, "FF638EC6"), showValue=True)
    ws.conditional_formatting.add(cell_range, rule)
    return rule


def _fallback_index() -> str:
    """Return a signature index built from this module's own docstrings when API.md is missing."""
    lines = [f"# {Path(__file__).stem} API"]
    for name in __all__:
        obj = globals().get(name)
        if not callable(obj):
            continue
        doc = (obj.__doc__ or "").strip().splitlines()
        lines.append(f"- `{name}{inspect.signature(obj)}` - {doc[0] if doc else ''}")
    return "\n".join(lines)


def _entry(name: str) -> str:
    """Return one helper's signature and full docstring, or the available names when it is unknown."""
    key = str(name).strip().rstrip("()").split(".")[-1]
    obj = globals().get(key)
    if key not in __all__ or obj is None:
        return f"Unknown helper {key!r}. Available: {', '.join(__all__)}"
    if not callable(obj):
        keys = ", ".join(sorted(obj)) if isinstance(obj, dict) else ""
        return f"{key}: {type(obj).__name__}" + (f"; keys: {keys}" if keys else "")
    return f"{key}{inspect.signature(obj)}\n{inspect.getdoc(obj) or ''}".rstrip()


def help(name: str | None = None) -> str:  # noqa: A001  (the module-level name is the point: nx.help())
    """Print and return the skill's helper API index (scripts/API.md); pass a name for one entry only.

    nx.help() prints every signature; nx.help('write_table') prints that helper's signature and
    full docstring, and an unknown name prints the available ones. Never read the module source.
    """
    if name is not None:
        text = _entry(name)
        print(text)
        return text
    index = Path(__file__).resolve().parent / "API.md"
    text = index.read_text(encoding="utf-8").rstrip() if index.exists() else _fallback_index()
    print(text)
    return text
