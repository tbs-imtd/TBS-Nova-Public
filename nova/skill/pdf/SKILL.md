---
name: pdf
description: Create, inspect, render, transform, and extract PDF documents with Nova Code Interpreter. Use for supported PDF generation, merging, splitting, rotation, watermarking, encryption, form filling, visual review, content extraction, or TBS and Government of Canada PDF deliverables.
required-capabilities:
  - execute_code
license: MIT
---

# PDF documents

## Runtime rules

- Read bundled helpers from `/mnt/data/pdf/` using absolute paths. Do not write into that directory.
- Write every user deliverable under `/mnt/data/`. Save a build script once under
  `/mnt/data/scripts/`, which persists between calls. `/mnt/data/.nova-tmp/` (create it) and
  `/tmp/` are scratch for the same call only; they do not persist to the next call. Keep page
  renders, extracted images and intermediates there so only deliverables are published.
- Nova's required safety checks can check plain PNG and JPEG pictures and native Office
  charts, but not other picture formats, pictures with EXIF data, other embedded objects,
  pictures in PDF files, or base64 `data:` URIs; a file that is or contains one of those
  cannot be released. Do not draw raster images, logos, or photos into an output PDF; build every
  page from text and vector shapes, and give each page visible text.
- Use only these installed runtime components: Python `reportlab`, `PyPDF2` (package `pypdf2`), and `pdfminer` (package `pdfminer.six`); Node/Bun `pdf-lib`; and Poppler Utilities (`pdfinfo`, `pdftotext`, `pdftoppm`, and `pdftocairo`).
- Never install packages or fetch dependencies from the network.

## TBS and Government of Canada products

For a TBS or Government of Canada communication, invoke `tbs-communications` and read
`skills/tbs-communications/references/policy-and-content.md`. For branded content, also read
`skills/tbs-communications/references/visual-identity.md`.

Require approved digital masters for official symbols. Do not extract or recreate them from another
PDF. Prefer an accessible source format and provide an accessible alternative when the current
runtime cannot produce a properly tagged PDF.

## Supported work

- Create PDFs with ReportLab or pdf-lib.
- Merge, split, rotate, watermark, and encrypt PDFs.
- Fill AcroForm fields when the form is supported by the installed libraries.
- Extract text where the source encoding permits it, and embedded images into scratch only.
- Render pages with Poppler tools such as `pdftoppm` or `pdftocairo` into scratch only.

## Workflow

1. Inspect source metadata, page count, encryption, forms, tagging indicators, and expected content.
2. Perform the requested operation under a new output filename and preserve the source. If the
   output would keep pictures from a source PDF, explain that it cannot be released. Run steps 3
   to 5 in the same `bash_tool` call, chained after the generating command with `&&`; only the
   source inspection in step 1 is a separate call.
3. Reopen the output and verify page count, encryption state, expected text, form fields, and
   structural indicators.
4. Run `python /mnt/data/pdf/scripts/inspect_pdf.py /mnt/data/<output>.pdf`.
5. Render every output page with Poppler into scratch, for example
   `pdftoppm -png /mnt/data/<output>.pdf /mnt/data/.nova-tmp/page`. Inspect the page images
   for clipping, overlap, missing glyphs, stale form appearances, low contrast, and unintended blank
   pages. If image inspection is unavailable, disclose that visual QA remains outstanding.
6. For informative visuals, supply equivalent text. Do not rely on extraction order as proof of
   reading order.
7. Return the output as a downloadable attachment with structural results, accessibility and visual
   limitations, and any required alternative format or manual review.

## Exclusions

Do not attempt OCR, qpdf-only repair, or package installation. ReportLab and pdf-lib output is not
automatically a tagged, accessible PDF. Do not claim that rendering, extracted text, a structure
tree, or a tagged indicator proves accessible reading order or standards compliance.
