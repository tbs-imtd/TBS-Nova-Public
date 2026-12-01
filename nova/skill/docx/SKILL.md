---
name: docx
description: Create Word (.docx) deliverables with Nova Code Interpreter - briefing notes, memos, letters, reports, and any document meant to circulate, be edited, or be sent. Also inspect, edit, and structurally validate existing DOCX files, templates, tables, images, headings, and TBS or Government of Canada Word deliverables.
required-capabilities:
  - execute_code
license: MIT
---

# DOCX documents

## Runtime rules

- Read bundled helpers from `/mnt/data/docx/` using absolute paths. Do not write into that directory.
- Write every user deliverable under `/mnt/data/`. Save the build script once under
  `/mnt/data/scripts/`, which persists between calls (see "Writing the build script").
  `/mnt/data/.nova-tmp/` (create it) and `/tmp/` are scratch for the same call only; they do not
  persist to the next call. Keep intermediates there so only deliverables are published.
- Nova's required safety checks can check plain PNG and JPEG pictures and native Office
  charts, but not other picture formats, pictures with EXIF data, other embedded objects,
  pictures in PDF files, or base64 `data:` URIs; a file that is or contains one of those
  cannot be released. Insert pictures as PNG or JPEG. If a source document contains other pictures
  or embedded objects, explain that a result keeping them cannot be released.
- Use only `python-docx` plus Python's standard `zipfile` and XML libraries.
- Never install packages or download dependencies.
- Preserve an input file under a new output name unless the user explicitly asks to replace it.

## Helpers

```python
import sys; sys.path.insert(0, '/mnt/data/docx/scripts')
import nova_docx as nd
```

Signatures are listed below; call `nd.help()` or `nd.help('table')` only if you need more; do not
read the module source or API.md. Use the helpers rather than re-implementing formatting, table
plumbing, header repetition, or verification; drop to `python-docx` and raw OOXML only for
requirements the helpers do not cover. They return plain `python-docx` objects, so mixing the two
is safe.

- `nova_docx` (`nd`): `doc`, `heading`, `para`, `bullets`, `table`, `page_numbers`, `alt_text`,
  `bilingual_section`, `set_repeat_table_header`, `set_cell_margins`, `shade`, `finish`, `help`.

<!-- api-index:start -->
### Helper signatures

**`import nova_docx as nd`** - build and verify the document

- `nd.doc(title, lang='en-CA')` - Create a Document with the core title set and Normal styled Calibri in lang; returns the Document.
- `nd.heading(document, text, level=1)` - Add a built-in Heading {level} paragraph (level 0 is Title); returns the paragraph.
- `nd.para(document, text, style=None)` - Add one body paragraph, optionally in a named style; returns the paragraph.
- `nd.bullets(document, items, style='List Bullet')` - Add one list paragraph per item using a real list style, never a typed dash; returns them.
- `nd.table(document, rows, header=True, widths=None, style='Table Grid')` - Add a simple table with a repeating shaded header row, cell margins and no merges; returns it.
- `nd.page_numbers(section, prefix='Page ')` - Add a centred 'Page X of Y' PAGE/NUMPAGES field to a section's primary footer.
- `nd.alt_text(picture, desc)` - Set the alt-text description (and title) on an inline picture so screen readers announce it.
- `nd.bilingual_section(document, en_paragraphs, fr_paragraphs, en_heading='English', fr_heading='Français', level=1)` - Write equal-prominence English then French blocks, each under its own built-in heading.
- `nd.set_repeat_table_header(row)` - Mark a table row as a header row that repeats on every page (w:tblHeader).
- `nd.set_cell_margins(cell, top=60, start=90, bottom=60, end=90)` - Set a cell's internal margins in twentieths of a point (dxa) so text is not flush to the rule.
- `nd.shade(cell, fill)` - Apply a solid background fill (six hex digits, no '#') to a table cell.
- `nd.finish(document, path, quiet=False)` - Save, reopen to prove the file loads, run validate_docx.py, print and return the findings list.
- `nd.help(name=None)` - Print and return the skill's helper API index (scripts/API.md); pass a name for one entry only.
<!-- api-index:end -->

For a requested document title, set both the core property with `nd.doc(title)` and a
visible Title paragraph with `nd.heading(document, title, level=0)`, unless the user
explicitly requests metadata only. Check the visible title and requested body text before
publishing; a title in document properties alone does not appear on the page.

Si un titre est demandé, définissez la propriété avec `nd.doc(title)` et ajoutez un titre
visible avec `nd.heading(document, title, level=0)`, sauf demande explicite de métadonnées
seulement. Vérifiez le titre visible et le texte demandé avant de publier; la propriété
seule ne fait pas apparaître le titre sur la page.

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

Keep the script to deliverable content - headings, wording, table rows - rather than OOXML
plumbing the helpers already own.

What the helpers guarantee, so you neither rebuild nor restate it: a descriptive core title and
document language, built-in heading styles, table header rows that repeat across pages, real cell
margins and shading, no merged cells, and a reopen-and-validate step on save.

## TBS and Government of Canada products

For a TBS or Government of Canada communication, invoke `tbs-communications` and read
`skills/tbs-communications/references/policy-and-content.md`. For branded content, also read
`skills/tbs-communications/references/visual-identity.md`.

Require approved digital masters or an approved template before applying official symbols. Never
recreate a wordmark or corporate signature from a screenshot, PDF, or Nova logo.

## Workflow

1. Inspect the request and any source document before changing it.
2. Inspect core properties, sections, styles, headings, tables, images, hyperlinks, headers,
   footers, and unfamiliar OOXML before editing.
3. Use `python-docx` to create or update paragraphs, headings, tables, images, sections, and
   ordinary styles.
4. Build an accessible structure with the helpers. What still needs your judgement:
   - heading levels in logical order and a descriptive document title;
   - meaningful link text;
   - simple tables rather than layout tables;
   - descriptions for informative images and decorative marking where the format permits;
   - never colour or formatting alone to convey meaning.
5. Finish with `nd.finish(doc, path)`, which saves under `/mnt/data/`, reopens the file, validates it
   and prints the findings, then rework anything it reports. For a document the helpers did not
   build, run `python /mnt/data/docx/scripts/validate_docx.py /mnt/data/<output>.docx` instead.
6. Report structural results, advisory accessibility warnings, unsupported features, and the need
   for Microsoft Word's Accessibility Checker and visual review before release.
7. Provide the output as a downloadable attachment.

## Fidelity boundary

Structural reopening and OOXML inspection do not prove visual fidelity or accessibility. Do not
claim exact preservation of complex layouts, tracked changes, comments, macros, embedded objects,
SmartArt, reading order, or unsupported Word features. Preserve unfamiliar OOXML only when the
chosen library demonstrably retains it; otherwise disclose the limitation and keep the source file.
