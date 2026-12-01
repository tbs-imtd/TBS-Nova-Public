#!/usr/bin/env python3
"""Benchmark full PDF upload ingest through the /embed endpoint."""

from __future__ import annotations

import argparse
import json
import math
import statistics
import sys
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import httpx


@dataclass(frozen=True)
class PdfInput:
    path: Path
    size_bytes: int


def _pdf_inputs(input_dir: Path) -> list[PdfInput]:
    if not input_dir.exists():
        raise SystemExit(f"Input directory does not exist: {input_dir}")
    pdfs = sorted(p for p in input_dir.rglob("*.pdf") if p.is_file())
    if not pdfs:
        raise SystemExit(f"No PDF files found under: {input_dir}")
    return [PdfInput(path=path, size_bytes=path.stat().st_size) for path in pdfs]


def _percentile(values: list[float], percentile: float) -> float | None:
    if not values:
        return None
    if len(values) == 1:
        return values[0]
    ordered = sorted(values)
    rank = (len(ordered) - 1) * percentile
    low = math.floor(rank)
    high = math.ceil(rank)
    if low == high:
        return ordered[int(rank)]
    fraction = rank - low
    return ordered[low] + (ordered[high] - ordered[low]) * fraction


def _summary(results: list[dict[str, Any]]) -> dict[str, Any]:
    measured = [r for r in results if not r["warmup"]]
    successes = [r for r in measured if r["ok"]]
    durations = [r["duration_s"] for r in successes]
    total_bytes = sum(r["size_bytes"] for r in successes)
    return {
        "measured_runs": len(measured),
        "successful_runs": len(successes),
        "failed_runs": len(measured) - len(successes),
        "total_bytes": total_bytes,
        "mean_s": statistics.fmean(durations) if durations else None,
        "median_s": statistics.median(durations) if durations else None,
        "p95_s": _percentile(durations, 0.95),
        "min_s": min(durations) if durations else None,
        "max_s": max(durations) if durations else None,
    }


def _headers(token: str | None) -> dict[str, str]:
    if not token:
        return {}
    return {"Authorization": f"Bearer {token}"}


def run_benchmark(args: argparse.Namespace) -> int:
    input_dir = Path(args.input_dir).expanduser().resolve()
    output_path = Path(args.output).expanduser().resolve()
    pdfs = _pdf_inputs(input_dir)
    results: list[dict[str, Any]] = []
    url = args.base_url.rstrip("/") + "/embed"
    run_id = uuid.uuid4().hex[:12]

    with httpx.Client(timeout=args.timeout_s, headers=_headers(args.token)) as client:
        for iteration in range(args.warmup + args.repeat):
            warmup = iteration < args.warmup
            measured_iteration = iteration - args.warmup + 1
            for pdf in pdfs:
                file_id = (
                    f"bench-{run_id}-"
                    f"{'warmup' if warmup else 'run'}-{iteration + 1}-"
                    f"{pdf.path.stem}-{uuid.uuid4().hex[:8]}"
                )
                start = time.perf_counter()
                status_code: int | None = None
                error: str | None = None
                response_json: Any = None

                try:
                    with pdf.path.open("rb") as file_obj:
                        response = client.post(
                            url,
                            data={"file_id": file_id, "entity_id": args.entity_id},
                            files={
                                "file": (
                                    pdf.path.name,
                                    file_obj,
                                    "application/pdf",
                                )
                            },
                        )
                    status_code = response.status_code
                    try:
                        response_json = response.json()
                    except ValueError:
                        response_json = response.text[:1000]
                    response.raise_for_status()
                except Exception as exc:
                    error = str(exc)

                duration_s = time.perf_counter() - start
                ok = error is None and status_code is not None and status_code < 400
                result = {
                    "file": str(pdf.path),
                    "filename": pdf.path.name,
                    "size_bytes": pdf.size_bytes,
                    "iteration": measured_iteration if not warmup else iteration + 1,
                    "warmup": warmup,
                    "file_id": file_id,
                    "status_code": status_code,
                    "ok": ok,
                    "duration_s": duration_s,
                    "error": error,
                    "response": response_json,
                }
                results.append(result)
                label = "warmup" if warmup else f"run {measured_iteration}"
                print(
                    f"{label}: {pdf.path.name} status={status_code} "
                    f"ok={ok} duration={duration_s:.3f}s"
                )

    payload = {
        "benchmark": "rag_api_full_pdf_upload_ingest",
        "base_url": args.base_url,
        "input_dir": str(input_dir),
        "repeat": args.repeat,
        "warmup": args.warmup,
        "entity_id": args.entity_id,
        "created_at_unix": time.time(),
        "summary": _summary(results),
        "results": results,
    }
    output_path.parent.mkdir(parents=True, exist_ok=True)
    output_path.write_text(json.dumps(payload, indent=2), encoding="utf-8")
    print(json.dumps(payload["summary"], indent=2))
    print(f"Wrote benchmark results to {output_path}")
    return 0 if payload["summary"]["failed_runs"] == 0 else 1


def _load_summary(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    return payload["summary"]


def _improvement_pct(baseline: float | None, candidate: float | None) -> float | None:
    if baseline is None or candidate is None or baseline == 0:
        return None
    return ((baseline - candidate) / baseline) * 100


def compare_benchmarks(args: argparse.Namespace) -> int:
    baseline_path = Path(args.baseline).expanduser().resolve()
    candidate_path = Path(args.candidate).expanduser().resolve()
    baseline = _load_summary(baseline_path)
    candidate = _load_summary(candidate_path)
    metrics = ("mean_s", "median_s", "p95_s", "min_s", "max_s")

    print(f"Baseline:  {baseline_path}")
    print(f"Candidate: {candidate_path}")
    print()
    print("metric       baseline_s  candidate_s  improvement")
    print("-----------  ----------  -----------  -----------")
    for metric in metrics:
        b_value = baseline.get(metric)
        c_value = candidate.get(metric)
        improvement = _improvement_pct(b_value, c_value)
        improvement_text = "n/a" if improvement is None else f"{improvement:.2f}%"
        b_text = "n/a" if b_value is None else f"{b_value:.3f}"
        c_text = "n/a" if c_value is None else f"{c_value:.3f}"
        print(f"{metric:<11}  {b_text:>10}  {c_text:>11}  {improvement_text:>11}")

    print()
    print(
        "runs: "
        f"baseline={baseline.get('successful_runs')}/{baseline.get('measured_runs')} "
        f"candidate={candidate.get('successful_runs')}/{candidate.get('measured_runs')}"
    )
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Benchmark RAG API PDF upload ingest performance."
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    run_parser = subparsers.add_parser("run", help="Run the upload ingest benchmark.")
    run_parser.add_argument("--base-url", required=True, help="RAG API base URL.")
    run_parser.add_argument("--input-dir", required=True, help="Directory of PDF files.")
    run_parser.add_argument("--repeat", type=int, default=5, help="Measured repeats.")
    run_parser.add_argument("--warmup", type=int, default=1, help="Warmup repeats.")
    run_parser.add_argument("--entity-id", default="benchmark", help="Entity ID form field.")
    run_parser.add_argument("--output", required=True, help="JSON output path.")
    run_parser.add_argument("--token", default=None, help="Optional bearer token.")
    run_parser.add_argument("--timeout-s", type=float, default=300.0, help="HTTP timeout.")
    run_parser.set_defaults(func=run_benchmark)

    compare_parser = subparsers.add_parser(
        "compare", help="Compare two benchmark JSON files."
    )
    compare_parser.add_argument("baseline", help="Baseline benchmark JSON path.")
    compare_parser.add_argument("candidate", help="Candidate benchmark JSON path.")
    compare_parser.set_defaults(func=compare_benchmarks)
    return parser


def main() -> int:
    parser = build_parser()
    args = parser.parse_args()
    if getattr(args, "repeat", 1) < 1:
        parser.error("--repeat must be at least 1")
    if getattr(args, "warmup", 0) < 0:
        parser.error("--warmup must be at least 0")
    return args.func(args)


if __name__ == "__main__":
    sys.exit(main())
