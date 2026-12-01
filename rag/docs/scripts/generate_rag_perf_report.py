#!/usr/bin/env python3
"""Generate an HTML report from structured standard-RAG performance logs."""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

REPO_ROOT = Path(__file__).resolve().parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from app.utils.rag_perf_report import (  # noqa: E402
    load_rag_perf_events,
    render_rag_perf_report_html,
    summarize_rag_perf_events,
)


def build_parser() -> argparse.ArgumentParser:
    """Build the CLI parser."""
    parser = argparse.ArgumentParser(
        description=(
            "Parse one or more application log files, extract RAG_PERF events, "
            "and generate a static HTML bottleneck report."
        )
    )
    parser.add_argument(
        "log_files",
        nargs="+",
        help="One or more application log files to scan.",
    )
    parser.add_argument(
        "-o",
        "--output",
        default="rag_perf_report.html",
        help="Output HTML file path. Defaults to ./rag_perf_report.html",
    )
    return parser


def main() -> int:
    """CLI entrypoint."""
    parser = build_parser()
    args = parser.parse_args()

    events = load_rag_perf_events(args.log_files)
    if not events:
        parser.error("No RAG_PERF events were found in the provided log files.")

    summary = summarize_rag_perf_events(events, source_files=args.log_files)
    html = render_rag_perf_report_html(summary)

    output_path = Path(args.output)
    output_path.write_text(html, encoding="utf-8")
    print(f"Wrote RAG performance report to {output_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
