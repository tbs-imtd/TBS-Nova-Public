#!/usr/bin/env python3
"""Data checks for spreadsheet and reconciliation work: load, rule tests, recon, dupes, dates.

Rows are plain lists of dicts throughout, so any result feeds straight into
nova_xlsx.write_table / nova_xlsx.exception_sheet. Standard library only; openpyxl and
pandas are imported lazily and only when the input actually needs them.

Usage:
    import sys; sys.path.insert(0, '/mnt/data/xlsx/scripts')
    import nova_check as nc
"""

from __future__ import annotations

import csv
import datetime as _dt
import inspect
import re
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

__all__ = [
    "load",
    "rules",
    "rules_from_file",
    "apply_rules",
    "requested_checks",
    "recon",
    "dupes",
    "nonnull",
    "parse_dates",
    "summary",
    "to_number",
    "help",
]

DEFAULT_DATE_FORMATS = ("%Y-%m-%d", "%Y/%m/%d", "%d/%m/%Y", "%m/%d/%Y", "%d-%b-%Y", "%Y-%m-%dT%H:%M:%S")


def to_number(value, default=None):
    """Return value as a float, tolerating $ , % and blanks; returns default when it is not numeric."""
    if value is None or isinstance(value, bool):
        return default
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip().replace(",", "").replace("$", "").replace("%", "")
    if text.startswith("(") and text.endswith(")"):
        text = "-" + text[1:-1]
    try:
        return float(text)
    except ValueError:
        return default


def _summarize_shape(rows: list[dict]) -> str:
    """Return a one-line 'N rows x M columns' shape/dtype description for a row list."""
    if not rows:
        return "0 rows x 0 columns"
    columns = list(rows[0].keys())
    kinds = []
    for column in columns:
        values = [row.get(column) for row in rows if row.get(column) not in (None, "")]
        numeric = sum(1 for value in values if to_number(value) is not None)
        if values and numeric == len(values):
            kind = "number"
        elif values and all(_parse_one(value, DEFAULT_DATE_FORMATS) for value in values):
            kind = "date"
        else:
            kind = "text"
        blanks = len(rows) - len(values)
        kinds.append(f"{column}:{kind}" + (f"({blanks} blank)" if blanks else ""))
    return f"{len(rows)} rows x {len(columns)} columns [" + ", ".join(kinds) + "]"


def load(path) -> tuple[list[dict], str]:
    """Read a .csv/.tsv/.xlsx into (rows as dicts, one-line shape and dtype summary)."""
    target = Path(path)
    suffix = target.suffix.lower()
    if suffix in {".csv", ".tsv", ".txt"}:
        delimiter = "\t" if suffix == ".tsv" else ","
        with target.open(newline="", encoding="utf-8-sig") as handle:
            rows = [dict(row) for row in csv.DictReader(handle, delimiter=delimiter)]
    elif suffix in {".xlsx", ".xlsm"}:
        from openpyxl import load_workbook  # lazy: only spreadsheet inputs need openpyxl

        workbook = load_workbook(target, data_only=True, read_only=True)
        sheet = workbook[workbook.sheetnames[0]]
        iterator = sheet.iter_rows(values_only=True)
        header = [str(value) if value is not None else "" for value in next(iterator, ())]
        rows = [dict(zip(header, values)) for values in iterator if any(v is not None for v in values)]
        workbook.close()
    else:
        raise ValueError(f"Unsupported input for load(): {target.name}")
    return rows, _summarize_shape(rows)


def _row_key(row: dict, key: str | None) -> str:
    """Return the identifying value for a row: row[key], or the first column when key is None."""
    if key is not None:
        return str(row.get(key, ""))
    return str(next(iter(row.values()), "")) if row else ""


def rules(rows, specs, key: str | None = None) -> list[dict]:
    """Apply {id, description, test, treatment} specs; test(row) returning False yields an exception row."""
    exceptions: list[dict] = []
    for row in rows:
        for spec in specs:
            try:
                passed = bool(spec["test"](row))
                detail = spec.get("description", "")
            except Exception as error:  # a rule that cannot run is itself an exception
                passed = False
                detail = f"{spec.get('description', '')} (rule error: {error})".strip()
            if passed:
                continue
            exceptions.append(
                {
                    "rule_id": spec.get("id", ""),
                    "row_key": _row_key(row, key),
                    "detail": detail,
                    "treatment": spec.get("treatment", "Exception"),
                }
            )
    return exceptions


def recon(detail_rows, control_rows, key: str, amount_col: str) -> list[dict]:
    """Compare detail totals to control totals per key; returns only the keys that differ."""
    detail_totals: dict[str, float] = defaultdict(float)
    for row in detail_rows:
        detail_totals[str(row.get(key, ""))] += to_number(row.get(amount_col), 0.0) or 0.0
    control_totals: dict[str, float] = defaultdict(float)
    for row in control_rows:
        control_totals[str(row.get(key, ""))] += to_number(row.get(amount_col), 0.0) or 0.0
    differences: list[dict] = []
    for name in sorted(set(detail_totals) | set(control_totals)):
        detail_total = round(detail_totals.get(name, 0.0), 2)
        control_total = round(control_totals.get(name, 0.0), 2)
        difference = round(detail_total - control_total, 2)
        if difference:
            differences.append(
                {
                    key: name,
                    "detail_total": detail_total,
                    "control_total": control_total,
                    "difference": difference,
                }
            )
    return differences


def dupes(rows, key) -> list[dict]:
    """Return one row per duplicated key value (key may be a column name or a list of them)."""
    columns = [key] if isinstance(key, str) else list(key)
    counts = Counter(tuple(str(row.get(column, "")) for column in columns) for row in rows)
    return [
        {"key": " | ".join(values), "count": count}
        for values, count in sorted(counts.items())
        if count > 1
    ]


def nonnull(rows, cols) -> list[dict]:
    """Return {row_key, column} for every blank/None value in the requested columns."""
    columns = [cols] if isinstance(cols, str) else list(cols)
    findings: list[dict] = []
    for index, row in enumerate(rows, start=2):
        for column in columns:
            value = row.get(column)
            if value is None or str(value).strip() == "":
                findings.append({"row_key": _row_key(row, None), "row": index, "column": column})
    return findings


def _parse_one(value, formats):
    """Return a date parsed from value using formats, or None when none of them match."""
    if isinstance(value, (_dt.datetime, _dt.date)):
        return value
    text = str(value).strip()
    if not text:
        return None
    for fmt in formats:
        try:
            return _dt.datetime.strptime(text, fmt)
        except ValueError:
            continue
    return None


def parse_dates(rows, col: str, formats=None) -> list[dict]:
    """Return {row_key, row, value} for every value in col that no supplied format can parse."""
    patterns = tuple(formats) if formats else DEFAULT_DATE_FORMATS
    invalid: list[dict] = []
    for index, row in enumerate(rows, start=2):
        value = row.get(col)
        if value is None or str(value).strip() == "":
            continue
        if _parse_one(value, patterns) is None:
            invalid.append({"row_key": _row_key(row, None), "row": index, "value": str(value)})
    return invalid


def summary(exceptions, unparsed=None) -> str:
    """Return the 'N issues across M rows by rule: ...' roll-up, plus any rules that could not run."""
    items = list(exceptions)
    if items:
        rows_touched = len({item.get("row_key") for item in items})
        counts = Counter(item.get("rule_id", "") for item in items)
        breakdown = ", ".join(f"{rule_id}: {count}" for rule_id, count in sorted(counts.items()))
        line = f"{len(items)} issues across {rows_touched} rows by rule: {breakdown}."
    else:
        line = "0 issues across 0 rows."
    entries = list(getattr(unparsed, "unparsed", unparsed) or [])
    if entries:
        labels = ", ".join(
            str(entry.get("rule_id") or entry.get("test") or "?") if isinstance(entry, dict) else str(entry)
            for entry in entries
        )
        line += (
            f" {len(entries)} rules could not be evaluated automatically ({labels}); "
            "report them for manual review."
        )
    return line


# --- rules supplied as a file -------------------------------------------------------------------
# A rules/criteria/eligibility table states each test as prose. The patterns below turn the prose
# the sandbox actually receives into callables; anything else is reported, never silently dropped.

_MUST = re.compile(r"^(?P<col>.+?)\s+must\s+(?P<pred>.+)$", re.IGNORECASE)
_ID_HEADERS = (
    "rule id", "id de la regle", "identifiant de la regle", "rule no", "rule number", "rule #",
    "no de regle", "numero de regle", "criterion", "critere", "id", "identifiant", "code", "no",
    "rule", "regle",  # last: a plain "Rule" column is an id only when a separate test column exists
)
_TEST_HEADERS = ("test", "essai", "condition", "requirement", "exigence", "check", "verification", "rule", "regle")
_DESC_HEADERS = ("rule", "regle", "description", "libelle", "name", "nom", "criterion", "critere", "requirement", "exigence")
_TREATMENT_HEADERS = (
    "reviewer treatment", "traitement du reviseur", "traitement", "treatment", "disposition",
    "action", "status", "statut",
)
_TRUE_BLANK = {"", "none", "n/a", "na", "null"}


class RuleSet(list):
    """Executable specs plus unparsed prose. RuleSet equality includes both;
    comparisons with plain lists retain list-content compatibility."""

    def __init__(self, specs=(), unparsed=()):
        super().__init__(specs)
        self.unparsed: list[dict] = list(unparsed)

    def __eq__(self, other):
        if isinstance(other, RuleSet):
            return list.__eq__(self, other) and self.unparsed == other.unparsed
        return list.__eq__(self, other)

    def __ne__(self, other):
        equal = self.__eq__(other)
        return NotImplemented if equal is NotImplemented else not equal


class _Unparsed(Exception):
    """Raised internally when a prose test matches no pattern; carries the reason for the report."""


def _norm(text) -> str:
    """Return a header/value key: accents stripped, case-folded, whitespace and underscores collapsed."""
    decomposed = unicodedata.normalize("NFKD", str(text)).strip().casefold()
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return re.sub(r"[\s_]+", " ", stripped).strip()


def _pick(by_norm: dict, candidates, taken: set) -> str | None:
    """Return the first original header matching a candidate name in priority order."""
    for candidate in candidates:
        header = by_norm.get(candidate)
        if header is not None and header not in taken:
            return header
    return None


def _cell(row: dict, column: str):
    """Return row[column], tolerating case, accent and whitespace differences in the header."""
    if column in row:
        return row[column]
    target = _norm(column)
    for name, value in row.items():
        if _norm(name) == target:
            return value
    raise KeyError(f"column {column!r} not found")


def _as_dt(value):
    """Return a datetime for a date or datetime so comparisons never mix the two types."""
    if isinstance(value, _dt.datetime):
        return value
    return _dt.datetime(value.year, value.month, value.day)


def _limit_number(text: str) -> float:
    """Return a comparison threshold as a float, or raise _Unparsed so the rule is reported, not run."""
    value = to_number(text)
    if value is None:
        raise _Unparsed(f"{text!r} is not a number to compare against")
    return value


def _need_number(column: str, raw):
    """Return raw as a float or raise, so a rule that cannot be evaluated is reported, not silently passed."""
    value = to_number(raw)
    if value is None:
        raise ValueError(f"{column} is not numeric: {raw!r}")
    return value


def _need_date(column: str, raw):
    """Return raw as a datetime or raise, so an unreadable date is reported rather than treated as valid."""
    value = _parse_one(raw, DEFAULT_DATE_FORMATS)
    if value is None:
        raise ValueError(f"{column} is not a date: {raw!r}")
    return _as_dt(value)


def _literal(text: str) -> str:
    """Return a comparison form of a literal value: quotes and trailing punctuation removed."""
    return _norm(str(text).strip().strip('"').strip("'").rstrip("."))


def _equals(column: str, expected: str):
    """Return a test comparing a cell to one literal value, numerically when both sides are numeric."""
    wanted = _literal(expected)
    wanted_number = to_number(wanted)

    def test(row):
        raw = _cell(row, column)
        if wanted_number is not None:
            actual = to_number(raw)
            if actual is not None:
                return actual == wanted_number
        return _literal(raw if raw is not None else "") == wanted

    return test


def _one_of(column: str, options):
    """Return a test asserting a cell equals one of several literal values."""
    wanted = [_literal(option) for option in options]

    def test(row):
        raw = _cell(row, column)
        return _literal(raw if raw is not None else "") in wanted

    return test


def _split_options(text: str) -> list[str]:
    """Split 'A, B or C' / 'A or B' into its literal options."""
    body = re.sub(r",?\s+or\s+", "|", text)
    return [part.strip() for part in re.split(r"[|,]", body) if part.strip()]


def _compile_predicate(column: str, predicate: str):
    """Turn one 'must ...' predicate into a test(row) callable, or raise _Unparsed with the reason."""
    text = predicate.strip().rstrip(".").strip()
    negated = False
    low = _norm(text)
    for prefix in ("not ", "never "):
        if low.startswith(prefix):
            negated = True
            text = text[len(prefix):].strip()
            low = _norm(text)
            break
    body = re.sub(r"^be\s+", "", low).strip()

    base = None
    if body in {"blank", "empty", "vide"}:
        base = lambda row: _literal(_cell(row, column) or "") in _TRUE_BLANK  # noqa: E731
    elif (m := re.match(r"^between\s+(.+?)\s+and\s+(.+)$", body)):
        low_text, high_text = m.group(1), m.group(2)
        if _parse_one(low_text, DEFAULT_DATE_FORMATS) and _parse_one(high_text, DEFAULT_DATE_FORMATS):
            low_dt, high_dt = _need_date(column, low_text), _need_date(column, high_text)
            base = lambda row: low_dt <= _need_date(column, _cell(row, column)) <= high_dt  # noqa: E731
        else:
            lo, hi = to_number(low_text), to_number(high_text)
            if lo is None or hi is None:
                raise _Unparsed(f"'between {low_text} and {high_text}' is neither a number nor a date range")
            base = lambda row: lo <= _need_number(column, _cell(row, column)) <= hi  # noqa: E731
    elif (m := re.match(r"^on or before\s+(.+)$", body)):
        limit = _need_date(column, m.group(1))
        base = lambda row: _need_date(column, _cell(row, column)) <= limit  # noqa: E731
    elif (m := re.match(r"^on or after\s+(.+)$", body)):
        limit = _need_date(column, m.group(1))
        base = lambda row: _need_date(column, _cell(row, column)) >= limit  # noqa: E731
    elif (m := re.match(r"^before\s+(.+)$", body)):
        limit = _need_date(column, m.group(1))
        base = lambda row: _need_date(column, _cell(row, column)) < limit  # noqa: E731
    elif (m := re.match(r"^after\s+(.+)$", body)):
        limit = _need_date(column, m.group(1))
        base = lambda row: _need_date(column, _cell(row, column)) > limit  # noqa: E731
    elif (m := re.match(r"^(?:at least|no less than)\s+(.+)$", body)):
        limit = _limit_number(m.group(1))
        base = lambda row: _need_number(column, _cell(row, column)) >= limit  # noqa: E731
    elif (m := re.match(r"^(?:at most|no more than|no greater than)\s+(.+)$", body)):
        limit = _limit_number(m.group(1))
        base = lambda row: _need_number(column, _cell(row, column)) <= limit  # noqa: E731
    elif (m := re.match(r"^(?:greater than|more than|above|over)\s+(.+)$", body)):
        limit = _limit_number(m.group(1))
        base = lambda row: _need_number(column, _cell(row, column)) > limit  # noqa: E731
    elif (m := re.match(r"^(?:less than|under|below)\s+(.+)$", body)):
        limit = _limit_number(m.group(1))
        base = lambda row: _need_number(column, _cell(row, column)) < limit  # noqa: E731
    elif (m := re.match(r"^exceed\s+(.+)$", body)):
        limit = _limit_number(m.group(1))
        base = lambda row: _need_number(column, _cell(row, column)) > limit  # noqa: E731
    elif (m := re.match(r"^one of\s+(.+)$", body)):
        base = _one_of(column, _split_options(m.group(1)))
    elif " or " in body:
        base = _one_of(column, _split_options(body))
    elif body:
        base = _equals(column, body)

    if base is None:
        raise _Unparsed("no comparison found after 'must'")
    if negated:
        return lambda row: not base(row)
    return base


def _spec_from_text(test_text: str, columns=None):
    """Return (column, test) for one prose rule, or raise _Unparsed with the reason it did not match."""
    text = " ".join(str(test_text).split())
    if not text:
        raise _Unparsed("empty test")
    match = _MUST.match(text)
    if not match:
        raise _Unparsed("no 'must' clause; the rule reads as narrative, not as a testable comparison")
    column = match.group("col").strip().strip('"').strip("'")
    if "," in column or len(column.split()) > 6:
        raise _Unparsed(f"the phrase before 'must' is not a column name: {column!r}")
    if columns:
        wanted = _norm(column)
        resolved = next((name for name in columns if _norm(name) == wanted), None)
        if resolved is None:
            raise _Unparsed(f"column {column!r} is not a column in the data")
        column = resolved
    return column, _compile_predicate(column, match.group("pred"))


def rules_from_file(path, columns=None) -> RuleSet:
    """Parse a rules/criteria/eligibility table into executable specs; unmatched rules land in .unparsed."""
    rows, _ = load(path)
    if not rows:
        raise ValueError(f"{Path(path).name} contains no rules")
    by_norm: dict[str, str] = {}
    for header in rows[0]:
        by_norm.setdefault(_norm(header), header)
    taken: set = set()
    test_col = _pick(by_norm, _TEST_HEADERS, taken)
    if test_col is None:
        raise ValueError(
            f"{Path(path).name}: no test column found among {list(rows[0])}; "
            "expected one of Test, Rule, Requirement, Condition (EN) or Test, Règle, Exigence (FR)"
        )
    taken.add(test_col)
    id_col = _pick(by_norm, _ID_HEADERS, taken)
    taken.add(id_col)
    treatment_col = _pick(by_norm, _TREATMENT_HEADERS, taken)
    taken.add(treatment_col)
    desc_col = _pick(by_norm, _DESC_HEADERS, taken)

    specs: list[dict] = []
    unparsed: list[dict] = []
    for index, row in enumerate(rows, start=1):
        test_text = str(row.get(test_col) or "").strip()
        rule_id = str(row.get(id_col) or "").strip() if id_col else ""
        rule_id = rule_id or f"R-{index:02d}"
        description = str(row.get(desc_col) or "").strip() if desc_col else ""
        treatment = str(row.get(treatment_col) or "").strip() if treatment_col else ""
        treatment = treatment or "Exception"
        entry = {
            "rule_id": rule_id,
            "description": description or test_text,
            "test": test_text,
            "treatment": treatment,
        }
        try:
            column, callable_test = _spec_from_text(test_text, columns)
        except _Unparsed as error:
            unparsed.append({**entry, "reason": str(error)})
            continue
        except Exception as error:  # a malformed literal (bad date, bad number) is also a report, not a crash
            unparsed.append({**entry, "reason": str(error)})
            continue
        specs.append(
            {
                "id": rule_id,
                "description": description or test_text,
                "test": callable_test,
                "treatment": treatment,
                "column": column,
                "source": test_text,
            }
        )
    return RuleSet(specs, unparsed)


def apply_rules(rows, specs, key: str | None = None) -> list[dict]:
    """Run parsed specs over rows; a spec whose column is absent yields one 'evaluate manually' row."""
    data = list(rows)
    present = {_norm(name) for row in data for name in row}
    runnable: list[dict] = []
    exceptions: list[dict] = []
    for spec in specs:
        column = spec.get("column")
        if data and column and _norm(column) not in present:
            exceptions.append(
                {
                    "rule_id": spec.get("id", ""),
                    "row_key": "(all rows)",
                    "detail": (
                        f"{spec.get('description', '')} (column {column!r} is not in the input; "
                        "this rule was not evaluated automatically - review manually)"
                    ).strip(),
                    "treatment": "Requires review",
                }
            )
            continue
        runnable.append(spec)
    exceptions.extend(rules(data, runnable, key=key))
    return exceptions


def requested_checks(
    rows,
    key: str,
    date_cols=None,
    amount_col: str | None = None,
    threshold=None,
    cutoff=None,
) -> list[dict]:
    """Run the four commonly requested checks: duplicate key, blank/invalid dates, dates past cutoff, amount over threshold."""
    data = list(rows)
    findings: list[dict] = []
    for duplicate in dupes(data, key):
        findings.append(
            {
                "rule_id": "DUPLICATE",
                "row_key": duplicate["key"],
                "detail": f"{key} appears {duplicate['count']} times.",
                "treatment": "Exception",
            }
        )
    columns = [date_cols] if isinstance(date_cols, str) else list(date_cols or [])
    limit = _parse_one(cutoff, DEFAULT_DATE_FORMATS) if cutoff is not None else None
    if cutoff is not None and limit is None:
        raise ValueError(f"cutoff is not a date: {cutoff!r}")
    for column in columns:
        for row in data:
            raw = row.get(column)
            row_key = _row_key(row, key)
            if raw is None or str(raw).strip() == "":
                findings.append(
                    {"rule_id": "MISSING", "row_key": row_key, "detail": f"{column} is blank.", "treatment": "Exception"}
                )
                continue
            parsed = _parse_one(raw, DEFAULT_DATE_FORMATS)
            if parsed is None:
                findings.append(
                    {
                        "rule_id": "INVALID-DATE",
                        "row_key": row_key,
                        "detail": f"{column} is not a readable date: {raw}.",
                        "treatment": "Exception",
                    }
                )
            elif limit is not None and _as_dt(parsed) > _as_dt(limit):
                findings.append(
                    {
                        "rule_id": "AFTER-CUTOFF",
                        "row_key": row_key,
                        "detail": f"{column} {raw} is after {cutoff}.",
                        "treatment": "Exception",
                    }
                )
    if amount_col and threshold is not None:
        ceiling = float(threshold)
        for row in data:
            row_key = _row_key(row, key)
            value = to_number(row.get(amount_col))
            if value is None:
                findings.append(
                    {
                        "rule_id": "INVALID-AMOUNT",
                        "row_key": row_key,
                        "detail": f"{amount_col} is not numeric: {row.get(amount_col)!r}.",
                        "treatment": "Exception",
                    }
                )
            elif value > ceiling:
                findings.append(
                    {
                        "rule_id": "OVER-THRESHOLD",
                        "row_key": row_key,
                        "detail": f"{amount_col} {value:,.2f} exceeds {ceiling:,.2f}.",
                        "treatment": "Exception",
                    }
                )
    return findings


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


def help(name: str | None = None) -> str:  # noqa: A001  (the module-level name is the point: nc.help())
    """Print and return the skill's helper API index (scripts/API.md); pass a name for one entry only.

    nc.help() prints every signature; nc.help('rules') prints that helper's signature and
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
