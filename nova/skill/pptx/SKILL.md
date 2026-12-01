---
name: pptx
description: Create, inspect, and perform compatible template-based edits to Microsoft PowerPoint presentations with Nova Code Interpreter. Use for slide decks, briefings, speaking presentations, accessible slide structure, ordinary templates, or TBS and Government of Canada presentations.
required-capabilities:
  - execute_code
license: MIT
---

# PowerPoint presentations

## Runtime rules

- Read bundled helpers from `/mnt/data/pptx/` using absolute paths. Do not write into that directory.
- Write every user deliverable under `/mnt/data/`. Save the build script once under
  `/mnt/data/scripts/`, which persists between calls (see "Writing the build script").
  `/mnt/data/.nova-tmp/` (create it) and `/tmp/` are scratch for the same call only; they do not
  persist to the next call. Keep intermediates there so only deliverables are published.
- Nova's required safety checks can check plain PNG and JPEG pictures and native Office
  charts, but not other picture formats, pictures with EXIF data, other embedded objects,
  pictures in PDF files, or base64 `data:` URIs; a file that is or contains one of those
  cannot be released. Use PNG or JPEG for pictures and icons; audio and video cannot be released.
- Use only Node/Bun `pptxgenjs` for generation and Python `python-pptx` for inspection or compatible edits.
- Never install packages or retrieve network assets. Use only user-provided or bundled assets.

## TBS and Government of Canada products

For a TBS or Government of Canada communication, invoke `tbs-communications` and read both:

- `skills/tbs-communications/references/policy-and-content.md`;
- `skills/tbs-communications/references/visual-identity.md`.

Use an approved current template and approved digital masters when supplied. Never reconstruct
official symbols from the 2015 visual sheet, another presentation, or Nova branding.

## Writing the build script

Write the script once, from `bash_tool`, with a heredoc - never with `create_file` or `edit_file`,
whose files `bash_tool` cannot see - then generate and validate in the same call:

```bash
mkdir -p /mnt/data/scripts
cat > /mnt/data/scripts/build.js <<'JS'
const pptxgen = require('pptxgenjs');
// the rest of the build script; it writes /mnt/data/<output>.pptx
JS
node /mnt/data/scripts/build.js && python3 /mnt/data/pptx/scripts/validate_pptx.py /mnt/data/<output>.pptx
```

The sandbox sets `NODE_PATH`, so `require('pptxgenjs')` resolves from `/mnt/data/scripts/`.
`NODE_PATH` does not apply to ES modules: write `build.js` as CommonJS with
`const pptxgen = require('pptxgenjs')`, never `import`, and do not name it `.mjs`. Never
put a script at the top level of `/mnt/data/` beside the deliverable, and never publish it. If the
run fails, patch the failing lines in place - `sed -i` on the file, or a short `python3 - <<'PY'`
that does a `re.sub` on it - and rerun the same command. Never resend the whole script.

Give every slide a real title placeholder; a text box styled as a title does not count, and
`validate_pptx.py` warns about a slide without one. Define a master once and use it per slide:

```js
const titleBox = { x: 0.5, y: 0.3, w: 9, h: 0.8 };
pptx.defineSlideMaster({
  title: 'CONTENT',
  objects: [
    { placeholder: { options: { name: 'slideTitle', type: 'title', ...titleBox }, text: '' } },
  ],
});
const slide = pptx.addSlide({ masterName: 'CONTENT' });
slide.addText('Descriptive slide title', { placeholder: 'slideTitle' });
```

Fix a title warning in the build script and rerun. Never edit the package XML after the build.

`pptxgenjs` facts (version 4); do not read or grep the package source, which floods the output:

- Pass `pptx.ShapeType` constants to `addShape`, such as `pptx.ShapeType.ellipse` or
  `pptx.ShapeType.roundRect`, never a free-text name such as `'oval'` or `'roundedRectangle'`:
  an unknown name writes an invalid preset that PowerPoint drops.
- There is no `addLine`. Draw a line with `addShape(pptx.ShapeType.line, options)`, using
  `h: 0` and `line: { color, width }` in the options.
- An `addText` array holds `{ text, options }` objects, never plain strings.
- Speaker notes: `slide.addNotes('text')`. Charts: `slide.addChart(type, data, options)` with
  `type` from `pptx.ChartType`: `area`, `bar`, `bar3d`, `bubble`, `bubble3d`, `doughnut`,
  `line`, `pie`, `radar`, `scatter`.

CodeAPI repairs known `pptxgenjs` package defects itself after the run. An `[office-validation]`
finding is about your own code: fix the lines that caused it.

## Workflow

1. Inspect any source deck, including slide count, dimensions, layouts, titles, notes, and media references.
2. Plan one clear purpose per slide, a concise narrative, and descriptive unique slide titles.
3. Use a consistent theme, readable type, strong contrast, generous spacing, and simple layouts.
   Keep essential text out of images and pair colour with labels, icons, patterns, or shapes.
4. Add descriptions for informative images and charts, mark decorative images appropriately when
   supported, and provide source data or an equivalent text explanation for complex visuals.
5. Generate or edit the deck under a new filename. Keep objects in a logical reading order and
   avoid overlapping or off-slide content.
6. Generate and validate in one `bash_tool` call, as shown in "Writing the build script".
   `validate_pptx.py` reopens the deck with `python-pptx` and reports slides, titles, picture
   descriptions, and off-slide shapes; confirm expected notes and media with `python-pptx`
   in that same call.
7. Report structural results and warnings. Require visual review, Slide Show testing, and
   PowerPoint's Accessibility Checker before release.
8. Return the presentation as a downloadable attachment.

## Fidelity boundary

The sandbox does not render PowerPoint. Structural reopening and OOXML checks do not prove visual
quality, contrast, reading order, animation fidelity, macro support, or exact preservation of
unsupported layouts and embedded objects. Do not claim rendered or accessibility compliance.
