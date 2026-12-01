#!/usr/bin/env python3
"""Fail if any bundled skill script reaches the network or shells out: sandbox scripts stay local.

Usage: python3 skill/scripts/check_helpers.py [skill_root]
Exit code 1 with one line per finding; 0 and a one-line pass otherwise. Standard library only.
"""

from __future__ import annotations

import ast
import sys
from pathlib import Path

FORBIDDEN_MODULES = {
    "requests",
    "urllib",
    "urllib2",
    "urllib3",
    "socket",
    "ssl",
    "http",
    "httpx",
    "aiohttp",
    "ftplib",
    "smtplib",
    "telnetlib",
    "xmlrpc",
    "webbrowser",
    "subprocess",
    "asyncio.subprocess",
}
FORBIDDEN_CALLS = {"system", "popen", "spawn", "spawnl", "spawnv", "execv", "execvp", "fork"}


def _root_module(name: str) -> str:
    """Return the top-level package of a dotted module name."""
    return name.split(".", 1)[0]


def check_file(path: Path) -> list[str]:
    """Return one finding string per forbidden network/process import or call in a Python file."""
    findings: list[str] = []
    try:
        tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    except SyntaxError as error:
        return [f"{path}: does not parse: {error}"]
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                if _root_module(alias.name) in FORBIDDEN_MODULES:
                    findings.append(f"{path}:{node.lineno}: imports {alias.name}")
        elif isinstance(node, ast.ImportFrom):
            module = node.module or ""
            if _root_module(module) in FORBIDDEN_MODULES:
                findings.append(f"{path}:{node.lineno}: imports from {module}")
        elif isinstance(node, ast.Call):
            func = node.func
            if isinstance(func, ast.Attribute) and func.attr in FORBIDDEN_CALLS:
                owner = getattr(func.value, "id", "")
                if owner in {"os", "subprocess", "posix"}:
                    findings.append(f"{path}:{node.lineno}: calls {owner}.{func.attr}")
            if isinstance(func, ast.Name) and func.id == "__import__":
                findings.append(f"{path}:{node.lineno}: uses __import__")
    return findings


def main() -> int:
    """Scan skill/*/scripts/*.py and return a process exit code."""
    root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent
    targets = sorted(
        path
        for path in root.glob("*/scripts/**/*.py")
        if "__pycache__" not in path.parts
    )
    findings: list[str] = []
    for path in targets:
        findings.extend(check_file(path))
    if findings:
        print(f"check_helpers: {len(findings)} finding(s) in {len(targets)} file(s)")
        for finding in findings:
            print(f"  - {finding}")
        return 1
    print(f"check_helpers: {len(targets)} bundled script(s) are network-free and process-free.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
