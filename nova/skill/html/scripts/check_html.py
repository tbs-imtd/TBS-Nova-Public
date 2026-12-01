#!/usr/bin/env python3
"""Check that one HTML deliverable is a self-contained page Nova can release and preview.

Usage: python3 /mnt/data/html/scripts/check_html.py /mnt/data/<page>.html
Prints "No findings" and exits 0, or one line per finding and exits 1. Standard library only.

It reports external resources, base64 or other `data:` URIs, inline event handlers and
`javascript:` URLs, a `<meta http-equiv="refresh">` that redirects to another page, a missing
`lang` or `<title>`, and a body with no readable text once scripts are removed. Ordinary `<a href>` links to sources are allowed. It does not check accessibility,
contrast, layout, or what scripts do.
"""

from __future__ import annotations

import argparse
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

# Elements whose attribute loads a resource into the page; `<a href>` only navigates.
RESOURCE_ATTRIBUTES = {
    "audio": ("src",),
    "base": ("href",),
    "embed": ("src",),
    "feimage": ("href", "xlink:href"),
    "frame": ("src",),
    "iframe": ("src",),
    "image": ("href", "xlink:href"),
    "img": ("src", "srcset"),
    "input": ("src",),
    "link": ("href",),
    "object": ("data",),
    "script": ("src",),
    "source": ("src", "srcset"),
    "track": ("src",),
    "use": ("href", "xlink:href"),
    "video": ("src", "poster"),
}
URL_ATTRIBUTES = {"src", "href", "srcset", "poster", "data", "xlink:href", "background", "action"}
# Nova's preview and the reader without scripts never see these elements' text.
HIDDEN_TEXT_ELEMENTS = {"script", "style", "noscript", "template", "title"}
CSS_URL = re.compile(r"""url\(\s*(['"]?)([^'")]*)\1\s*\)""", re.IGNORECASE)
CSS_IMPORT = re.compile(r"""@import\s+(['"])([^'"]+)\1""", re.IGNORECASE)
DATA_URI = re.compile(r"^\s*data:", re.IGNORECASE)
SRCSET_DATA_URI = re.compile(r"(?:^|[\s,])data:", re.IGNORECASE)
JAVASCRIPT_URL = re.compile(r"^\s*javascript:", re.IGNORECASE)
# Same pattern as Nova's release check: a file containing it anywhere is refused.
ENCODED_PAYLOAD = re.compile(r"data:[^,\s\"'()<>]{0,200};base64,", re.IGNORECASE)
READABLE = re.compile(r"\w", re.UNICODE)
# `<meta http-equiv="refresh" content="0; url=...">`: the delay, then an optional target. Browsers
# accept `;`, `,` or a space as the separator and treat `url=` and quotes as optional.
REFRESH_TARGET = re.compile(r"""^\s*[\d.]*\s*[;,]?\s*(?:url\s*=\s*)?['"]?\s*(.*)$""", re.I | re.S)


def _short(value: str) -> str:
    value = " ".join(value.split())
    return value if len(value) <= 80 else f"{value[:77]}..."


class _PageChecker(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.findings: list[tuple[int, str]] = []
        self.lang = False
        self.title_parts: list[str] = []
        self.title_seen = False
        self.body_text: list[str] = []
        self.open_hidden: list[str] = []
        self.in_head = False
        self.in_page_title = False
        self.svg_depth = 0

    def add(self, line: int, message: str) -> None:
        self.findings.append((line, message))

    def check_css(self, css: str, line: int, where: str) -> None:
        for pattern in (CSS_URL, CSS_IMPORT):
            for match in pattern.finditer(css):
                value = match.group(2).strip()
                at = line + css.count("\n", 0, match.start())
                if DATA_URI.match(value):
                    self.add(at, f"{where} uses a data: URI; draw it with inline SVG or CSS instead")
                elif value and not value.startswith("#"):
                    self.add(at, f"{where} loads {_short(value)} from outside the file")

    def check_refresh(self, attrs: list[tuple[str, str | None]], line: int) -> None:
        """Report a refresh that sends the reader to another page; a plain reload stays allowed."""
        values = {name: value or "" for name, value in attrs}
        if values.get("http-equiv", "").strip().lower() != "refresh":
            return
        match = REFRESH_TARGET.match(values.get("content", ""))
        target = match.group(1).strip().rstrip("'\"").strip() if match else ""
        if target and not target.startswith("#"):
            self.add(
                line,
                f'<meta http-equiv="refresh"> redirects to {_short(target)}; '
                "remove it and use an ordinary link",
            )

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        line = self.getpos()[0]
        if tag == "html" and any(name == "lang" and (value or "").strip() for name, value in attrs):
            self.lang = True
        elif tag == "head":
            self.in_head = True
        elif tag == "body":
            self.in_head = False
        elif tag == "svg":
            self.svg_depth += 1
        elif tag == "title" and not self.svg_depth:
            # An SVG <title> names a graphic; only the document <title> names the page.
            self.title_seen = True
            self.in_page_title = True
        if tag in HIDDEN_TEXT_ELEMENTS:
            self.open_hidden.append(tag)
        if tag == "meta":
            self.check_refresh(attrs, line)
        resource_attributes = RESOURCE_ATTRIBUTES.get(tag, ())
        for name, raw_value in attrs:
            value = raw_value or ""
            if name.startswith("on") and len(name) > 2:
                self.add(line, f"<{tag}> has inline event handler {name}=; use addEventListener")
            elif name == "style":
                self.check_css(value, line, f"<{tag} style>")
            elif name in URL_ATTRIBUTES and JAVASCRIPT_URL.match(value):
                self.add(line, f"<{tag} {name}> uses a javascript: URL; use addEventListener")
            elif name in URL_ATTRIBUTES and (
                SRCSET_DATA_URI.search(value) if name == "srcset" else DATA_URI.match(value)
            ):
                self.add(line, f"<{tag} {name}> uses a data: URI; Nova cannot release it")
            elif name in resource_attributes and value.strip() and not value.startswith("#"):
                self.add(line, f"<{tag} {name}> loads {_short(value)} from outside the file")

    def handle_endtag(self, tag: str) -> None:
        if tag == "head":
            self.in_head = False
        elif tag == "svg" and self.svg_depth:
            self.svg_depth -= 1
        elif tag == "title":
            self.in_page_title = False
        if tag in HIDDEN_TEXT_ELEMENTS and tag in self.open_hidden:
            while self.open_hidden and self.open_hidden.pop() != tag:
                pass

    def handle_data(self, data: str) -> None:
        current = self.open_hidden[-1] if self.open_hidden else None
        if current == "style":
            self.check_css(data, self.getpos()[0], "<style>")
        elif current == "title":
            if self.in_page_title:
                self.title_parts.append(data)
        elif current is None and not self.in_head:
            self.body_text.append(data)


def check_html(text: str) -> list[str]:
    """Return one finding per problem, ordered by line; an empty list means the page passes."""
    checker = _PageChecker()
    checker.feed(text)
    checker.close()
    findings = checker.findings
    flagged_lines = {line for line, message in findings if "data: URI" in message}
    for match in ENCODED_PAYLOAD.finditer(text):
        line = text.count("\n", 0, match.start()) + 1
        if line not in flagged_lines:
            flagged_lines.add(line)
            findings.append((line, "contains a base64 data: URI; Nova cannot release the file"))
    if not checker.lang:
        findings.append((1, '<html> has no lang attribute; add lang="en" or lang="fr"'))
    if not checker.title_seen or not "".join(checker.title_parts).strip():
        findings.append((1, "the page has no <title> text"))
    if not READABLE.search("".join(checker.body_text)):
        findings.append(
            (1, "the body has no readable text without scripts; Nova's preview removes scripts")
        )
    return [f"line {line}: {message}" for line, message in sorted(findings, key=lambda f: f[0])]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("path", type=Path)
    args = parser.parse_args(argv)
    try:
        text = args.path.read_bytes().decode("utf-8")
    except FileNotFoundError:
        print(f"{args.path}: file not found", file=sys.stderr)
        return 2
    except UnicodeDecodeError:
        print(f"{args.path}: not UTF-8 text; write the file with encoding='utf-8'")
        return 1
    findings = check_html(text)
    if not findings:
        print("No findings")
        return 0
    for finding in findings:
        print(finding)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
