---
name: xlsx
description: Create, inspect, analyze, edit, and structurally validate Microsoft Excel workbooks with Nova Code Interpreter. Use for accessible tables, formulas, charts, data analysis, formatting, large-workbook handling, or TBS and Government of Canada spreadsheet deliverables.
required-capabilities:
  - execute_code
license: MIT
---

# Excel workbooks

## Runtime rules

- Read bundled helpers from `/mnt/data/xlsx/` using absolute paths. Do not write into that directory.
- Write deliverables under `/mnt/data/`. Save the build script once under `/mnt/data/scripts/`,
  which persists between calls (see "Writing the build script"). `/mnt/data/.nova-tmp/` (create
  it) and `/tmp/` are scratch for the same call only; they do not persist to the next call. Keep
  intermediates there so only deliverables are published.
- Nova's required safety checks can check plain PNG and JPEG pictures and native Office
  charts, but not other picture formats, pictures with EXIF data, other embedded objects,
  pictures in PDF files, or base64 `data:` URIs; a file that is or contains one of those
  cannot be released. Insert pictures only as PNG or JPEG.
- Use only Python `openpyxl`, `pandas`, and `xlsxwriter`, or Node/Bun `exceljs`, as appropriate.
- Never install packages or fetch data unless it was already provided by the user.

## Helpers

```python
import sys; sys.path.insert(0, '/mnt/data/xlsx/scripts')
import nova_xlsx as nx, nova_check as nc
```

Signatures are listed below; call `nx.help()` or `nc.help('rules')` only if you need more; do not
read the module source or API.md. Use the helpers rather than re-implementing formatting, table
registration, column sizing, charts, conditional formats, data checks, or verification; drop to
`openpyxl`, `pandas`, or `xlsxwriter` only for requirements the helpers do not cover. They return
plain library objects, so mixing the two is safe.

- `nova_xlsx` (`nx`) builds and verifies the workbook: `theme`, `sheet`, `write_table`,
  `infer_formats`, `title_block`, `kv_block`, `note_row`, `exception_sheet`, `autofit`, `styles`,
  `bar_chart`, `line_chart`, `highlight`, `data_bar`, `set_props`, `full_recalc`, `finish`,
  `workbook`, `help`.
- `nova_check` (`nc`) runs the data checks: `load`, `rules`, `rules_from_file`, `apply_rules`,
  `requested_checks`, `recon`, `dupes`, `nonnull`, `parse_dates`, `summary`, `to_number`, `help`.

Prefer `nc.requested_checks`, `nc.rules`, `nc.recon` and `nc.dupes` over hand-written pandas checks,
and `nx.bar_chart`, `nx.line_chart`, `nx.highlight`, `nx.data_bar` and `nx.styles()` over importing
`openpyxl.chart` or `openpyxl.formatting`. Put the data logic in helper calls and keep the script to
deliverable content: labels, structure, and the findings you have to write yourself.

`nx.write_table` infers a number format for every column `formats=` does not name - dates,
`#,##0` integers, `#,##0.00` decimals, and currency or percent columns named as such - so a
`formats=` argument is needed only to override one (`formats={"Rate": "0.0%"}`) or to opt a
column out (`formats={"Code": "text"}`).

<!-- api-index:start -->
### Helper signatures

**`import nova_xlsx as nx`** - build and verify the workbook

- `nx.theme()` - Return the named-style registry (Calibri; currency/percent/int/date/header/note/title/label).
- `nx.sheet(wb, title, widths=None, freeze=True)` - Create (or claim the pristine default) worksheet named title; widths may be a list or {header: width}.
- `nx.write_table(ws, rows_or_df, name, header=None, formats=None)` - Write one accessible table (unique displayName, frozen header, table-owned filter); every column formats= does not name gets the default nx.infer_formats gives it.
- `nx.infer_formats(rows, header=None)` - Return the {column: format} defaults a table's own values earn - dates, integers, decimals, and currency/percent columns named as such.
- `nx.title_block(ws, en, fr=None, note=None)` - Write a title (and optional French line and note) as plain rows above the table; never merges cells.
- `nx.kv_block(ws, rows)` - Write label/value pairs (dict or sequence of pairs) as two plain columns; returns the next free row.
- `nx.note_row(ws, text)` - Write one italic note row in column A; returns the next free row.
- `nx.exception_sheet(ws, rows, issue_col, name=None, formats=None)` - Write an exception listing and widen/wrap issue_col so long findings stay readable; formats is passed to write_table, so unnamed columns get the same inferred defaults.
- `nx.autofit(ws, cap=60, widths=None, columns=None)` - Size columns from their content (min 9, max cap); an explicit widths list or {header: width} wins.
- `nx.styles()` - Return the ready-made openpyxl Fill/Font/Alignment/Border objects, so none are hand-built.
- `nx.bar_chart(ws, title, data, cats=None, anchor='H2', y_title=None, x_title=None, horizontal=False, stacked=False, height=8, width=16)` - Add a 2D bar/column chart (never 3D) with title, visible axes and legend; pair it with nx.note_row alt text.
- `nx.line_chart(ws, title, data, cats=None, anchor='H2', y_title=None, x_title=None, height=8, width=16)` - Add a 2D line chart (never 3D) with title, visible axes and legend; pair it with nx.note_row alt text.
- `nx.highlight(ws, cell_range, op, value, fill='FFF2CC')` - Conditionally fill cells in a range where op holds - nx.highlight(ws, "D2:D51", ">", 10000); ops: > >= < <= = != between notbetween.
- `nx.data_bar(ws, cell_range, colour='FF638EC6')` - Add an in-cell data bar across cell_range, scaled from the range's own minimum to its maximum.
- `nx.set_props(wb, title, subject=None, author='TBS Nova', lang='en-CA')` - Set the document properties Excel's Accessibility Checker looks for (title, subject, creator, language).
- `nx.full_recalc(wb)` - Ask Excel to fully recalculate on open; the sandbox never runs the calculation engine itself.
- `nx.finish(wb, path, title=None, quiet=False)` - Save, reopen to prove the file loads, run validate_xlsx.py, print and return the findings list.
- `nx.workbook()` - Return a new workbook with the theme styles already registered.
- `nx.help(name=None)` - Print and return the skill's helper API index (scripts/API.md); pass a name for one entry only.

**`import nova_check as nc`** - run the data checks

- `nc.load(path)` - Read a .csv/.tsv/.xlsx into (rows as dicts, one-line shape and dtype summary).
- `nc.rules(rows, specs, key=None)` - Apply {id, description, test, treatment} specs; test(row) returning False yields an exception row.
- `nc.rules_from_file(path, columns=None)` - Parse a rules/criteria/eligibility table into executable specs; unmatched rules land in .unparsed.
- `nc.apply_rules(rows, specs, key=None)` - Run parsed specs over rows; a spec whose column is absent yields one 'evaluate manually' row.
- `nc.requested_checks(rows, key, date_cols=None, amount_col=None, threshold=None, cutoff=None)` - Run the four commonly requested checks: duplicate key, blank/invalid dates, dates past cutoff, amount over threshold.
- `nc.recon(detail_rows, control_rows, key, amount_col)` - Compare detail totals to control totals per key; returns only the keys that differ.
- `nc.dupes(rows, key)` - Return one row per duplicated key value (key may be a column name or a list of them).
- `nc.nonnull(rows, cols)` - Return {row_key, column} for every blank/None value in the requested columns.
- `nc.parse_dates(rows, col, formats=None)` - Return {row_key, row, value} for every value in col that no supplied format can parse.
- `nc.summary(exceptions, unparsed=None)` - Return the 'N issues across M rows by rule: ...' roll-up, plus any rules that could not run.
- `nc.to_number(value, default=None)` - Return value as a float, tolerating $ , % and blanks; returns default when it is not numeric.
- `nc.help(name=None)` - Print and return the skill's helper API index (scripts/API.md); pass a name for one entry only.
<!-- api-index:end -->

### Writing the build script

Write the script once, from `bash_tool`, with a heredoc - never with `create_file` or `edit_file`,
whose files `bash_tool` cannot see, so the next `python3` run fails with "No such file or directory":

```bash
mkdir -p /mnt/data/scripts
cat > /mnt/data/scripts/build.py <<'PY'
# the whole build script
PY
python3 /mnt/data/scripts/build.py
```

Keep build scripts in `/mnt/data/scripts/` (it persists between calls and appears only as a collapsed supporting file); `/mnt/data/.nova-tmp/` and `/tmp/` do NOT persist between calls, so use them only for single-shot scratch. Never put a script at the top level of `/mnt/data/` beside the deliverable, and never publish it. If the run fails, patch
the failing lines in place - `sed -i` on the file, or a short `python3 - <<'PY'` that does a
`re.sub` on it - and rerun. Never resend the whole script.

If the analysis feeds a document deliverable (briefing note, memo, letter), load the `docx` skill for
that part and deliver a `.docx`; this skill covers the workbook only.

### When the user supplies a rules, criteria or eligibility file

Apply **every** rule in that file, not only the checks the request names: parse it once with
`nc.rules_from_file(path, columns=list(rows[0]))`, then `nc.apply_rules(rows, ruleset, key=...)`, and
report a result for every rule - including the ones the helper could not turn into a test, which it
returns in `ruleset.unparsed` with a reason and counts in `nc.summary(exceptions, ruleset)`. A
"scope limitation" note is acceptable only for a rule the helper reports as unparsed or as missing
its column; never for a rule the request itself did not repeat. Where a rule already covers a check
the request names, report it once: run the rules file and drop the duplicate `nc.requested_checks`
entry rather than listing the same breach twice.

What the helpers guarantee, so you neither rebuild nor restate it: a unique sanitized table
`displayName`, a frozen header row, table-owned AutoFilter only, no merged cells, readable Calibri
type and column widths, document properties, and full recalculation on open.

## TBS and Government of Canada products

For a TBS or Government of Canada communication or designed workbook, invoke `tbs-communications`
and read `skills/tbs-communications/references/policy-and-content.md`. For branded content, also read
`skills/tbs-communications/references/visual-identity.md`. Apply the TBS palette only with accessible
contrast and non-colour labels. Require approved digital masters before adding official symbols.

## Workflow

1. Inspect sheet names, dimensions, tables, named ranges, formulas, merged cells, charts, and styles before editing.
2. Identify the workbook's sensitivity, authorized audience, source data, and assumptions. Do not
   expose hidden or filtered sensitive content in summaries or derived sheets.
3. Preserve workbook structure unless the request calls for a redesign. For large workbooks, use
   read-only or streaming modes where practical and avoid repeated full-sheet passes.
4. Build accessible worksheets with the helpers. What still needs your judgement:
   - descriptive sheet, table, column, range, and chart names, and one rectangular table per region;
   - ordinary A1-style references for formulas within table rows; do not use current-row structured
     references such as `[@Status]`, `[@[Due Date]]`, or `[[#This Row],[Status]]`, which native Excel
     may remove during repair after export. Whole-column references such as `TaskTable[Status]`
     remain suitable for summary formulas outside the table;
   - text alternatives for charts, and colour paired with labels, icons, patterns, or number formats.
5. Use formulas for maintainable calculations, avoid hard-coded derived totals, and preserve source
   precision.
6. Finish with `nx.finish(wb, path)`, which saves, reopens, validates and prints the findings, then
   rework anything it reports. For a workbook the helpers did not build, run
   `python /mnt/data/xlsx/scripts/validate_xlsx.py /mnt/data/<output>.xlsx` instead.
7. Return the workbook with structural results, formula and recalculation limitations, advisory
   accessibility warnings, and a requirement to run Excel's Accessibility Checker when applicable.

## Calculation boundary

Nova's sandbox writes and structurally validates formulas but does not run the Excel calculation
engine. Never claim formula results were recalculated in the sandbox. Report that Excel-compatible
software must recalculate and verify the results on open.
