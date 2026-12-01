# Notices and licences

This repository combines several components. Each keeps the licence of the open source
project it is derived from, together with that project's copyright notices.

| Folder | Upstream project | Licence file |
|---|---|---|
| `nova/` | LibreChat — Copyright (c) LibreChat | [`nova/LICENSE`](nova/LICENSE) (MIT) |
| `admin/` | LibreChat — Copyright (c) LibreChat | [`admin/LICENSE`](admin/LICENSE) (MIT) |
| `rag/` | rag_api — Copyright (c) Danny Avila | [`rag/LICENSE`](rag/LICENSE) (MIT) |
| `code-executer/` | Code Interpreter — Copyright ClickHouse, Inc. | [`code-executer/LICENSE`](code-executer/LICENSE) and [`code-executer/NOTICE`](code-executer/NOTICE) (Apache 2.0) |

Modifications and additions made by the Treasury Board of Canada Secretariat are
Copyright (c) His Majesty the King in Right of Canada, as represented by the President of
the Treasury Board, and are distributed under the same licence as the component they belong
to.

`code-executer/` is distributed under the Apache License 2.0. Files in that folder have been
modified by the Treasury Board of Canada Secretariat from the upstream Code Interpreter
project (Apache 2.0, section 4(b)).

## Third-party models (not distributed here)

The `rag/` component uses the following models, which are **not** included in this
repository and must be downloaded separately (see [`rag/MODELS.md`](rag/MODELS.md)):

- `sentence-transformers/all-MiniLM-L6-v2` — Apache License 2.0
- spaCy `en_core_web_lg` 3.8.0 — MIT
- spaCy `fr_core_news_lg` 3.8.0 — LGPL-LR (see the model's licence and sources)

Third-party packages installed by the package managers (npm, pip, bun) are subject to their
own licences.
