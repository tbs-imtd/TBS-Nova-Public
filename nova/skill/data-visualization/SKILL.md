---
name: data-visualization
description: Analyze and visualize data from spreadsheets, CSV files, supplied sources, or permitted research as accessible static charts, editable Excel workbooks, or self-contained interactive HTML. Use for charts, dashboards, trends, comparisons, distributions, maps, exploratory analysis, reporting visuals, or requests to make data easier to understand.
required-capabilities:
  - execute_code
license: MIT
---

# Data visualization

Create an accurate, accessible visualization in the least complex format that meets the user's
intended use. This skill complements the `xlsx` skill; it does not replace editable workbooks.

## Runtime rules

- Write deliverables under `/mnt/data/` and save a build script once under `/mnt/data/scripts/`,
  which persists between calls. `/mnt/data/.nova-tmp/` (create it) and `/tmp/` are scratch for
  the same call only; they do not persist to the next call. Keep any render made only for your
  own inspection there.
- Nova's required safety checks can check plain PNG and JPEG pictures and native Office
  charts, but not other picture formats, pictures with EXIF data, other embedded objects,
  pictures in PDF files, or base64 `data:` URIs; a file that is or contains one of those
  cannot be released. Save static charts as PNG (for example matplotlib `savefig`).
- Use installed Python packages such as `pandas`, `numpy`, `matplotlib`, `seaborn`, and `plotly`.
- Never install packages or fetch libraries, fonts, scripts, maps, or other assets from the network.
- Use only user-provided data, available conversation sources, or permitted research results.

## Choose the deliverable

Honour an explicitly requested format. Otherwise choose one primary format:

- **XLSX** for editable analysis, formulas, reusable tables, pivot-style summaries, trackers, or
  charts that users should update with new data. Invoke `xlsx` and follow its validation workflow.
- **PNG** for a static chart intended for a document, presentation, email, or quick comparison.
- **HTML** only when the user explicitly requests an interactive or explorable view, or when
  filtering, tooltips, multiple coordinated views, or changing parameters are central to the task.
- **CSV** for simple machine-readable data exchange, not for visual presentation.

Do not add HTML merely because the source is XLSX or CSV. Do not return multiple formats unless the
user requests them or a second format is required for accessibility, safe preview, or reuse.

## Analysis workflow

1. Inspect source structure, sheet and column names, data types, units, date ranges, filters, hidden
   data, missing values, duplicates, and row counts. Use `xlsx` when workbook structure matters.
2. Preserve the source. Record material cleaning, exclusions, joins, calculations, denominators,
   weighting, rounding, and assumptions.
3. Verify that each claim and visual encoding is supported by the data. Distinguish correlation,
   estimates, forecasts, and illustrative values from observed facts.
4. Choose a chart that matches the question:
   - comparison: sorted bars or dot plots;
   - change over time: line or column charts with honest intervals;
   - distribution: histogram, density, box, or strip plots;
   - relationship: scatterplots with clearly identified fitted lines;
   - composition: stacked bars or small multiples when parts and totals are meaningful;
   - geography: maps only when location is analytically relevant and boundaries are available.
5. Prefer direct labels, sensible ordering, consistent scales, and zero baselines for bars. Avoid
   decorative 3D effects, misleading truncation, unnecessary dual axes, and crowded pie charts.
6. Validate calculations independently from display formatting and inspect the final output.

## Accessibility and communication

- Provide a descriptive title that states the takeaway without overstating the evidence.
- Label axes, units, time periods, categories, sources, and material caveats.
- Never rely on colour alone. Pair colour with labels, shapes, line styles, patterns, or position.
- Use strong contrast, readable type, visible focus states, and colour palettes that remain
  distinguishable for common colour-vision deficiencies.
- Include a concise text summary and an accessible data table for complex or interactive visuals.
- For TBS or Government of Canada designed products, invoke `tbs-communications` and read
  `skills/tbs-communications/references/policy-and-content.md`. Also read
  `skills/tbs-communications/references/visual-identity.md` for branded visuals.

## Data protection and provenance

- Treat uploaded and researched data according to the conversation's classification boundary.
- Do not expose hidden, filtered, personal, protected, or unnecessary row-level data in a chart,
  workbook, tooltip, page source, or downloadable HTML.
- Aggregate and minimize embedded data to what the visualization requires.
- For researched data, retain source title, publisher, URL, publication date, access date, and the
  exact measure used. Show an "as of" date when freshness matters.
- Clearly label synthetic, incomplete, estimated, or transformed data.

## Interactive HTML

Build a single self-contained offline HTML file:

- Embed required styles, scripts, visualization libraries, and minimized data in the file. Do not
  use CDN links, remote fonts, external APIs, analytics, forms that submit, or network calls.
- Draw charts, including the static fallback, as inline markup or from script data. Never embed a
  base64 `data:` URI or a rendered chart image.
- Use semantic headings, labelled keyboard-operable controls, visible focus, responsive layout,
  reset controls, and clear current-filter state.
- Keep a meaningful static chart, summary, and data-table fallback in the document so the preview
  remains useful when active scripts are removed. Do not put the fallback only in `noscript`.
- Escape data inserted into HTML and JavaScript contexts. Do not construct executable code from
  data values or use `eval`, `new Function`, dynamic script loading, or inline event attributes.
- State sources, units, methods, assumptions, limitations, and the data's effective date in the
  page itself.
- Avoid embedding a large raw dataset when an aggregated view is sufficient. Use XLSX instead when
  users need to inspect, update, or reuse substantial source data.

Nova's in-app HTML preview removes generated scripts and blocks network access. The downloaded
self-contained file may provide the intended interactions, while the preview must remain useful
through its static fallback. Do not claim that full interactivity was verified in Nova's preview.

## Validation and handoff

- Reopen every generated file and verify expected dimensions, labels, series, values, and metadata.
- For PNG, inspect the rendered image for clipping, overlap, legibility, contrast, and misleading
  scales.
- For XLSX, run the `xlsx` structural validator and report its calculation boundary.
- For HTML, invoke `html` and run its `check_html.py` in the same call as the build instead of a
  hand-written check; it reports external references, `data:` URIs, inline event handlers, and a
  page that does not read without scripts. Test controls in an available browser when possible.
- Publish only the completed primary deliverable. Summarize the key finding, sources, transformations,
  material limitations, and any review still required.
