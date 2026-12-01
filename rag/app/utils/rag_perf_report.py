"""Parse structured RAG performance logs and render a static HTML report."""

from __future__ import annotations

import json
import math
from collections import defaultdict
from datetime import datetime, timezone
from html import escape
from pathlib import Path
from typing import Any, Iterable, Sequence

from app.utils.rag_perf import RAG_PERF_LOG_PREFIX


def _as_float(value: Any) -> float | None:
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    try:
        return float(str(value))
    except (TypeError, ValueError):
        return None


def _mean(values: Sequence[float]) -> float:
    return sum(values) / len(values) if values else 0.0


def _percentile(values: Sequence[float], percentile: float) -> float:
    if not values:
        return 0.0
    if len(values) == 1:
        return values[0]
    ordered = sorted(values)
    index = (len(ordered) - 1) * (percentile / 100.0)
    lower = math.floor(index)
    upper = math.ceil(index)
    if lower == upper:
        return ordered[lower]
    fraction = index - lower
    return ordered[lower] + (ordered[upper] - ordered[lower]) * fraction


def _format_ms(value: float | None) -> str:
    if value is None:
        return "-"
    return f"{value:,.1f} ms"


def _format_pct(value: float | None) -> str:
    if value is None:
        return "-"
    return f"{value:.1f}%"


def extract_rag_perf_payload(line: str) -> dict[str, Any] | None:
    """Extract a structured performance payload from plain-text or JSON logs."""
    text = line.strip()
    if not text:
        return None

    try:
        outer = json.loads(text)
    except json.JSONDecodeError:
        outer = None

    if isinstance(outer, dict) and isinstance(outer.get("message"), str):
        payload = extract_rag_perf_payload(outer["message"])
        if payload is not None:
            if outer.get("timestamp"):
                payload.setdefault("log_timestamp", outer["timestamp"])
            if outer.get("level"):
                payload.setdefault("log_level", outer["level"])
        return payload

    marker_index = text.find(RAG_PERF_LOG_PREFIX)
    if marker_index < 0:
        return None
    json_start = text.find("{", marker_index)
    if json_start < 0:
        return None

    try:
        payload = json.loads(text[json_start:].strip())
    except json.JSONDecodeError:
        return None
    return payload if isinstance(payload, dict) else None


def load_rag_perf_events(paths: Iterable[str | Path]) -> list[dict[str, Any]]:
    """Load all performance events from the given log files."""
    events: list[dict[str, Any]] = []
    for raw_path in paths:
        path = Path(raw_path)
        for line in path.read_text(encoding="utf-8").splitlines():
            payload = extract_rag_perf_payload(line)
            if payload is not None:
                payload.setdefault("source_file", str(path))
                events.append(payload)
    return events


def summarize_rag_perf_events(
    events: Sequence[dict[str, Any]],
    *,
    source_files: Sequence[str] | None = None,
) -> dict[str, Any]:
    """Aggregate standard-RAG performance events into report-friendly summaries."""
    total_latencies = [
        latency
        for latency in (_as_float(event.get("total_duration_ms")) for event in events)
        if latency is not None
    ]
    timestamps = [
        event.get("started_at_utc")
        for event in events
        if isinstance(event.get("started_at_utc"), str)
    ]
    stage_values: dict[str, list[float]] = defaultdict(list)
    request_total_sum = sum(total_latencies)

    for event in events:
        for stage in event.get("stages") or []:
            name = stage.get("name")
            duration = _as_float(stage.get("duration_ms"))
            if name and name != "request_total" and duration is not None:
                stage_values[str(name)].append(duration)

    stage_summaries = []
    for name, values in stage_values.items():
        total_ms = sum(values)
        stage_summaries.append(
            {
                "name": name,
                "count": len(values),
                "avg_ms": _mean(values),
                "p50_ms": _percentile(values, 50),
                "p95_ms": _percentile(values, 95),
                "max_ms": max(values),
                "total_ms": total_ms,
                "share_of_total_pct": (
                    (total_ms / request_total_sum) * 100.0 if request_total_sum else 0.0
                ),
            }
        )
    stage_summaries.sort(key=lambda item: item["total_ms"], reverse=True)

    operation_groups: dict[tuple[str, str], list[float]] = defaultdict(list)
    for event in events:
        latency = _as_float(event.get("total_duration_ms"))
        if latency is None:
            continue
        key = (
            str(event.get("operation") or ""),
            str(event.get("file_extension") or ""),
        )
        operation_groups[key].append(latency)

    operation_summaries = []
    for (operation, file_extension), values in operation_groups.items():
        operation_summaries.append(
            {
                "operation": operation,
                "file_extension": file_extension,
                "count": len(values),
                "avg_ms": _mean(values),
                "p95_ms": _percentile(values, 95),
            }
        )
    operation_summaries.sort(key=lambda item: item["avg_ms"], reverse=True)

    request_rows = []
    for event in events:
        top_stage_name = ""
        top_stage_ms = 0.0
        for stage in event.get("stages") or []:
            stage_name = str(stage.get("name") or "")
            stage_ms = _as_float(stage.get("duration_ms")) or 0.0
            if stage_name != "request_total" and stage_ms > top_stage_ms:
                top_stage_name = stage_name
                top_stage_ms = stage_ms
        request_rows.append(
            {
                "started_at_utc": event.get("started_at_utc") or "",
                "operation": event.get("operation") or "",
                "file_extension": event.get("file_extension") or "",
                "filename": event.get("filename") or "",
                "question_preview": event.get("question_preview") or "",
                "total_duration_ms": _as_float(event.get("total_duration_ms")) or 0.0,
                "top_stage_name": top_stage_name,
                "top_stage_ms": top_stage_ms,
                "prepared_chunk_count": event.get("prepared_chunk_count"),
                "file_size_bytes": event.get("file_size_bytes"),
                "result_count": event.get("result_count"),
            }
        )
    request_rows.sort(key=lambda item: item["total_duration_ms"], reverse=True)

    bottleneck_hints = []
    for row in stage_summaries:
        if row["name"] == "request_total":
            continue
        if row["share_of_total_pct"] >= 25.0:
            bottleneck_hints.append(
                {
                    "stage": row["name"],
                    "summary": (
                        f"{row['name']} consumes {row['share_of_total_pct']:.1f}% "
                        "of cumulative request time."
                    ),
                }
            )
        if row["count"] and row["p95_ms"] >= row["avg_ms"] * 1.8 and row["p95_ms"] >= 50.0:
            bottleneck_hints.append(
                {
                    "stage": row["name"],
                    "summary": (
                        f"{row['name']} is spiky: p95 {_format_ms(row['p95_ms'])} "
                        f"vs avg {_format_ms(row['avg_ms'])}."
                    ),
                }
            )
        if len(bottleneck_hints) >= 6:
            break

    return {
        "generated_at_utc": datetime.now(timezone.utc).isoformat(),
        "source_files": list(source_files or []),
        "request_count": len(events),
        "success_count": sum(1 for event in events if event.get("status") == "ok"),
        "error_count": sum(1 for event in events if event.get("status") == "error"),
        "time_range_start_utc": min(timestamps) if timestamps else None,
        "time_range_end_utc": max(timestamps) if timestamps else None,
        "total_latency": {
            "avg_ms": _mean(total_latencies),
            "p50_ms": _percentile(total_latencies, 50),
            "p95_ms": _percentile(total_latencies, 95),
            "max_ms": max(total_latencies) if total_latencies else 0.0,
        },
        "stage_summaries": stage_summaries,
        "operation_summaries": operation_summaries,
        "bottleneck_hints": bottleneck_hints,
        "slow_requests": request_rows[:20],
    }


def render_rag_perf_report_html(summary: dict[str, Any]) -> str:
    """Render a standalone HTML report for standard RAG performance events."""
    total_latency = summary["total_latency"]
    max_stage_total = max(
        (row["total_ms"] for row in summary["stage_summaries"]),
        default=0.0,
    )

    stage_rows = []
    for row in summary["stage_summaries"]:
        bar_width = (row["total_ms"] / max_stage_total * 100.0) if max_stage_total else 0.0
        stage_rows.append(
            f"""
            <tr>
              <td>{escape(row["name"])}</td>
              <td>{row["count"]}</td>
              <td>{_format_ms(row["avg_ms"])}</td>
              <td>{_format_ms(row["p50_ms"])}</td>
              <td>{_format_ms(row["p95_ms"])}</td>
              <td>{_format_ms(row["max_ms"])}</td>
              <td>{_format_pct(row["share_of_total_pct"])}</td>
              <td>
                <div class="bar-track">
                  <div class="bar-fill" style="width: {bar_width:.1f}%"></div>
                </div>
              </td>
            </tr>
            """
        )

    operation_rows = []
    for row in summary["operation_summaries"]:
        operation_rows.append(
            f"""
            <tr>
              <td>{escape(row["operation"] or "-")}</td>
              <td>{escape(row["file_extension"] or "-")}</td>
              <td>{row["count"]}</td>
              <td>{_format_ms(row["avg_ms"])}</td>
              <td>{_format_ms(row["p95_ms"])}</td>
            </tr>
            """
        )

    request_rows = []
    for row in summary["slow_requests"]:
        label = row["filename"] or row["question_preview"] or "-"
        request_rows.append(
            f"""
            <tr>
              <td>{escape(row["started_at_utc"] or "-")}</td>
              <td>{escape(row["operation"] or "-")}</td>
              <td>{escape(row["file_extension"] or "-")}</td>
              <td>{_format_ms(row["total_duration_ms"])}</td>
              <td>{escape(row["top_stage_name"] or "-")}</td>
              <td>{_format_ms(row["top_stage_ms"])}</td>
              <td>{escape(str(row["prepared_chunk_count"] or "-"))}</td>
              <td>{escape(str(row["file_size_bytes"] or "-"))}</td>
              <td>{escape(str(row["result_count"] or "-"))}</td>
              <td>{escape(label)}</td>
            </tr>
            """
        )

    bottleneck_items = "".join(
        f"<li><strong>{escape(item['stage'])}</strong>: {escape(item['summary'])}</li>"
        for item in summary["bottleneck_hints"]
    ) or "<li>No stage crossed the current bottleneck thresholds yet.</li>"

    source_files = "".join(
        f"<li>{escape(path)}</li>" for path in summary["source_files"]
    ) or "<li>Not recorded</li>"

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>RAG Performance Report</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    :root {{
      --bg: #f6f2ea;
      --card: #fffdfa;
      --ink: #1f2a30;
      --muted: #68757d;
      --accent: #1f7a8c;
      --accent-soft: #d7eef2;
      --line: #d8d2c7;
      --warn: #b45f06;
    }}
    * {{ box-sizing: border-box; }}
    body {{
      margin: 0;
      font-family: "Iowan Old Style", "Palatino Linotype", Georgia, serif;
      background:
        radial-gradient(circle at top left, rgba(31,122,140,0.10), transparent 28%),
        linear-gradient(180deg, #fdf9f1 0%, var(--bg) 100%);
      color: var(--ink);
    }}
    main {{
      width: min(1200px, calc(100vw - 32px));
      margin: 0 auto;
      padding: 32px 0 56px;
    }}
    h1, h2 {{
      margin: 0 0 12px;
      font-weight: 600;
      letter-spacing: 0.02em;
    }}
    p, li {{
      line-height: 1.5;
    }}
    .hero {{
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 20px;
      padding: 28px;
      box-shadow: 0 10px 30px rgba(31, 42, 48, 0.05);
    }}
    .subtitle {{
      color: var(--muted);
      max-width: 72ch;
    }}
    .grid {{
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
      gap: 16px;
      margin-top: 20px;
    }}
    .card {{
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 18px;
      padding: 18px;
      box-shadow: 0 10px 30px rgba(31, 42, 48, 0.04);
    }}
    .eyebrow {{
      color: var(--muted);
      font-size: 0.85rem;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      margin-bottom: 8px;
    }}
    .metric {{
      font-size: 1.8rem;
      font-weight: 700;
    }}
    section {{
      margin-top: 24px;
    }}
    table {{
      width: 100%;
      border-collapse: collapse;
      font-family: "Avenir Next", "Helvetica Neue", Arial, sans-serif;
      font-size: 0.94rem;
      background: var(--card);
      border: 1px solid var(--line);
      border-radius: 18px;
      overflow: hidden;
    }}
    th, td {{
      padding: 12px 14px;
      border-bottom: 1px solid var(--line);
      vertical-align: top;
      text-align: left;
    }}
    th {{
      background: rgba(31, 122, 140, 0.08);
      font-weight: 600;
    }}
    tr:last-child td {{
      border-bottom: none;
    }}
    .bar-track {{
      width: 180px;
      height: 10px;
      border-radius: 999px;
      background: var(--accent-soft);
      overflow: hidden;
    }}
    .bar-fill {{
      height: 100%;
      border-radius: inherit;
      background: linear-gradient(90deg, var(--accent), #3ea6b8);
    }}
    .meta {{
      color: var(--muted);
      font-family: "Avenir Next", "Helvetica Neue", Arial, sans-serif;
      font-size: 0.92rem;
    }}
    .list-card ul {{
      margin: 0;
      padding-left: 18px;
    }}
    .warn {{
      color: var(--warn);
    }}
    @media (max-width: 800px) {{
      main {{
        width: calc(100vw - 20px);
        padding: 20px 0 40px;
      }}
      .hero, .card {{
        padding: 20px;
      }}
      table {{
        display: block;
        overflow-x: auto;
      }}
      .bar-track {{
        width: 120px;
      }}
    }}
  </style>
</head>
<body>
  <main>
    <section class="hero">
      <h1>RAG Performance Report</h1>
      <p class="subtitle">
        Structured timings extracted from <code>{escape(RAG_PERF_LOG_PREFIX)}</code> events
        for the standard upload/query RAG pipeline. Use this report to spot which stages
        dominate upload latency, how query time splits between embedding and search, and
        which request shapes are consistently slow.
      </p>
      <div class="grid">
        <div class="card">
          <div class="eyebrow">Requests</div>
          <div class="metric">{summary["request_count"]}</div>
        </div>
        <div class="card">
          <div class="eyebrow">Avg Total</div>
          <div class="metric">{_format_ms(total_latency["avg_ms"])}</div>
        </div>
        <div class="card">
          <div class="eyebrow">P95 Total</div>
          <div class="metric">{_format_ms(total_latency["p95_ms"])}</div>
        </div>
        <div class="card">
          <div class="eyebrow">Errors</div>
          <div class="metric {("warn" if summary["error_count"] else "")}">{summary["error_count"]}</div>
        </div>
      </div>
      <p class="meta">
        Time range: {escape(str(summary["time_range_start_utc"] or "-"))} to {escape(str(summary["time_range_end_utc"] or "-"))}
        <br>
        Report generated at {escape(summary["generated_at_utc"])}
      </p>
    </section>

    <section class="grid">
      <div class="card list-card">
        <h2>Likely Bottlenecks</h2>
        <ul>{bottleneck_items}</ul>
      </div>
      <div class="card list-card">
        <h2>Source Logs</h2>
        <ul>{source_files}</ul>
      </div>
    </section>

    <section>
      <h2>Stage Breakdown</h2>
      <table>
        <thead>
          <tr>
            <th>Stage</th>
            <th>Count</th>
            <th>Avg</th>
            <th>P50</th>
            <th>P95</th>
            <th>Max</th>
            <th>Share of Total</th>
            <th>Cumulative Time</th>
          </tr>
        </thead>
        <tbody>
          {"".join(stage_rows) or '<tr><td colspan="8">No stage data found.</td></tr>'}
        </tbody>
      </table>
    </section>

    <section>
      <h2>Latency by Operation</h2>
      <table>
        <thead>
          <tr>
            <th>Operation</th>
            <th>File Extension</th>
            <th>Count</th>
            <th>Avg</th>
            <th>P95</th>
          </tr>
        </thead>
        <tbody>
          {"".join(operation_rows) or '<tr><td colspan="5">No operation summary data found.</td></tr>'}
        </tbody>
      </table>
    </section>

    <section>
      <h2>Slowest Requests</h2>
      <table>
        <thead>
          <tr>
            <th>Started</th>
            <th>Operation</th>
            <th>Ext</th>
            <th>Total</th>
            <th>Top Stage</th>
            <th>Top Stage Time</th>
            <th>Chunks</th>
            <th>File Size</th>
            <th>Results</th>
            <th>Label</th>
          </tr>
        </thead>
        <tbody>
          {"".join(request_rows) or '<tr><td colspan="10">No request samples found.</td></tr>'}
        </tbody>
      </table>
    </section>
  </main>
</body>
</html>
"""
