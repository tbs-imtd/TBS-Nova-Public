---
name: html
description: Create a self-contained HTML file with Nova Code Interpreter, such as a web page, report, one-pager, newsletter, or simple dashboard to share, send, email, open in a browser, or download. Use whenever the user asks for an HTML deliverable; use data-visualization for chart-heavy analysis.
required-capabilities:
  - execute_code
license: MIT
---

# HTML pages

An HTML deliverable is a file. Never paste the page source in chat instead of the file.

## Runtime rules

- Read the bundled check from `/mnt/data/html/` using absolute paths. Do not write into that
  directory.
- Write the page under `/mnt/data/` and save any build script once under `/mnt/data/scripts/`,
  which persists between calls. `/mnt/data/.nova-tmp/` (create it) and `/tmp/` are scratch for
  the same call only; they do not persist to the next call.
- Write and change files only from `bash_tool`, never with `create_file` or `edit_file`, whose
  files `bash_tool` cannot see.
- Nova's required safety checks can check plain PNG and JPEG pictures and native Office
  charts, but not other picture formats, pictures with EXIF data, other embedded objects,
  pictures in PDF files, or base64 `data:` URIs; a file that is or contains one of those
  cannot be released. Draw pictures, icons, and simple charts with inline SVG or CSS.
- Never install packages or fetch libraries, fonts, scripts, images, or other assets from the
  network.

## Build and check in one call

Write a fixed page with a heredoc, or have a build script write a page that comes from data, and
run the check in the same `bash_tool` call:

```bash
mkdir -p /mnt/data/scripts
cat > /mnt/data/scripts/build_page.py <<'PY'
from html import escape
from pathlib import Path
# build the page text; pass every data value through escape()
Path('/mnt/data/<name>.html').write_text(page, encoding='utf-8')
PY
python3 /mnt/data/scripts/build_page.py && python3 /mnt/data/html/scripts/check_html.py /mnt/data/<name>.html
```

`check_html.py` prints `No findings`, or one line per finding and a non-zero exit. It reports
external script, style, font, and image references; `data:` URIs; inline event handlers and
`javascript:` URLs; a missing `lang` or `<title>`; and a body with no readable text once scripts
are removed. Links to sources with `<a href>` are fine. Fix each finding in the page or the build
script with a targeted edit (`sed -i`, or a short `python3 - <<'PY'` with `re.sub`) and rerun the
same command. Never resend the whole page, and do not write your own replacement check.

## Page rules

- One offline file: put styles in one `<style>` and scripts in one `<script>`; no CDN, remote
  fonts, external images, APIs, analytics, forms that submit, or network calls.
- Start with `<!doctype html>`, `<html lang="en">` or `lang="fr"` matching the content (mark
  passages in the other language with their own `lang`), `<meta charset="utf-8">`, a viewport
  meta tag, and a descriptive `<title>`.
- Use semantic structure: `header`, `main`, and `footer` landmarks, one `h1`, headings in
  order, lists, and tables with `caption` and `th`. Keep strong contrast, readable type, visible
  focus, and a layout that reflows on narrow screens. Never rely on colour alone.
- Nova's preview removes scripts, forms, and inline event handlers. Put all content in the
  document so the page reads completely without scripts; use scripts only to enhance it, never
  only in `noscript`. Attach behaviour with `addEventListener`, insert data with `textContent`,
  and never use `eval`, `new Function`, or dynamic script loading.
- For chart-heavy analysis or interactive data exploration, invoke `data-visualization`. For a
  TBS or Government of Canada product, invoke `tbs-communications` and read
  `skills/tbs-communications/references/policy-and-content.md`.
- Include only the data the page needs; do not expose hidden, personal, or protected values in
  the page source. Label synthetic, estimated, or incomplete data and state sources and dates.

## Hand-off

Publish the page with `publish_artifact` using its exact path, for example `/mnt/data/report.html`.
Tell the user that interactive features work when the downloaded file is opened in a browser,
not in Nova's preview, which shows the static content. Do not claim that interactivity, layout,
or accessibility was verified in a browser.
