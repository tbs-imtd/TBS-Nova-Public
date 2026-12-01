#!/usr/bin/env python3
"""Backward-compatible entry point; prefer validate_gpt5_rag.py in this directory."""

import sys
from pathlib import Path

_this_dir = Path(__file__).resolve().parent
_repo_root = _this_dir.parents[2]
for _path in (_repo_root, _this_dir):
    if str(_path) not in sys.path:
        sys.path.insert(0, str(_path))

from validate_gpt5_rag import main  # noqa: E402

if __name__ == "__main__":
    raise SystemExit(main())
