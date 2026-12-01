# Deployment Skills

Place shared deployment skills in this directory. Each skill should live in its own folder with a
`SKILL.md` file, for example:

```text
skill/
  my-shared-skill/
    SKILL.md
    references/
      notes.md
```

These skills are loaded at server startup, exposed read-only to all users with Skills enabled, and
are not persisted as Skill documents in MongoDB.

Nova bundles `data-visualization`, `docx`, `html`, `pdf`, `pptx`, `xlsx`, `doc-coauthoring`,
`microsoft-365`, `skill-creator`, `internal-comms`, and `tbs-communications`. Deployment provenance makes them
Official in the app. Official skills are active by default but users can disable them. Only skills
marked `always-apply` are primed on every turn; the bundled guidance remains invocation-based.

The Office skills declare `execute_code` as a required capability and remain visible when Code
Interpreter is unavailable, but cannot be selected or invoked. TBS and Government of Canada
content and visual rules live in `tbs-communications`; relevant authoring skills reference that
single policy source instead of duplicating it.

`microsoft-365` does not declare required capabilities or tools. It respects the user's selected
MCP surface and remains useful without MCP by routing supplied files to the Office skills or
drafting proposed cloud changes offline.

Nova-original packages are MIT licensed under the repository license. The adapted `skill-creator`
and `internal-comms` packages retain Apache-2.0 license files and pinned upstream provenance in
their package directories.

The `tbs-communications` references summarize public policy and design sources reviewed on
2026-07-24. They do not bundle or recreate official symbols. Current policy, approved digital
masters, and approved departmental templates take precedence.

## Code Interpreter runtime baseline

The Office skills target [ClickHouse Code Interpreter commit `3fa1f6c`](https://github.com/ClickHouse/code-interpreter/tree/3fa1f6c).
They may use only the components installed by that runtime:

| Skill                | Installed components                                                                                               |
| -------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `docx`               | Python: `python-docx`                                                                                              |
| `pdf`                | Python: `reportlab`, `pypdf2` (`PyPDF2`), `pdfminer.six` (`pdfminer`); Node/Bun: `pdf-lib`; CLI: Poppler Utilities |
| `pptx`               | Python: `python-pptx`; Node/Bun: `pptxgenjs`                                                                       |
| `xlsx`               | Python: `openpyxl`, `pandas`, `xlsxwriter`; Node/Bun: `exceljs`                                                    |
| `data-visualization` | Python: `pandas`, `numpy`, `matplotlib`, `seaborn`, `plotly`; coordinates with `xlsx`                              |
| `html`               | Python standard library only (bundled `check_html.py`)                                                             |

Dynamic package installation is prohibited. LibreOffice, qpdf, and the Tesseract executable are not
part of this runtime and must not be used or implied by a skill.
