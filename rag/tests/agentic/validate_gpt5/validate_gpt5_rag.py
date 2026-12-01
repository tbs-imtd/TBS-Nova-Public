#!/usr/bin/env python3
"""
Validate GPT-5.x (5.1, 5.2, 5.4) configuration across standard upload RAG,
agentic RAG, and knowledge-base RAG.

Usage:
  python tests/agentic/validate_gpt5/validate_gpt5_rag.py
  python tests/agentic/validate_gpt5/validate_gpt5_rag.py --all-supported
  python tests/agentic/validate_gpt5/validate_gpt5_rag.py --models azure/gpt-5.1,azure/gpt-5.2
  python tests/agentic/validate_gpt5/validate_gpt5_rag.py --skip-live-llm
  python tests/agentic/validate_gpt5/validate_gpt5_rag.py --agentic-docs-dir /path/to/data/collective_agreements
"""

from __future__ import annotations

import argparse
import os
import sys
import tempfile
from pathlib import Path

_THIS_DIR = Path(__file__).resolve().parent
REPO_ROOT = _THIS_DIR.parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from dotenv import load_dotenv

load_dotenv(REPO_ROOT / ".env")


def _ok(label: str, detail: str = "") -> None:
    suffix = f" — {detail}" if detail else ""
    print(f"[OK] {label}{suffix}")


def _fail(label: str, detail: str) -> None:
    print(f"[FAIL] {label}: {detail}")


def _parse_models_arg(models_arg: str | None, all_supported: bool) -> list[str]:
    from app.agentic.lm_config import (
        default_supported_agentic_models,
        resolve_agentic_lm_model,
    )

    if all_supported:
        return default_supported_agentic_models()
    if models_arg:
        return [resolve_agentic_lm_model(part.strip()) for part in models_arg.split(",") if part.strip()]
    return [resolve_agentic_lm_model()]


def validate_config(models: list[str]) -> bool:
    from app.config import AGT_RAG_MODEL_NAME_DEFAULT, EMBEDDINGS_PROVIDER, embeddings
    from app.agentic.lm_config import is_supported_agentic_lm_model

    ok = True
    default_model = AGT_RAG_MODEL_NAME_DEFAULT
    if not default_model:
        _fail("config", "AGT_RAG_MODEL_NAME_DEFAULT is empty")
        ok = False
    elif not is_supported_agentic_lm_model(default_model):
        _fail("config", f"AGT_RAG_MODEL_NAME_DEFAULT is unsupported: {default_model}")
        ok = False
    else:
        _ok("config", f"AGT_RAG_MODEL_NAME_DEFAULT={default_model}")

    _ok("config", f"models_to_validate={', '.join(models)}")
    _ok("embeddings", f"provider={EMBEDDINGS_PROVIDER.value} type={type(embeddings).__name__}")
    return ok


def validate_live_llm(models: list[str]) -> bool:
    from app.agentic.lm_config import build_agentic_lm

    ok = True
    for model in models:
        label = model.replace("/", "_")
        try:
            import litellm

            response = litellm.completion(
                model=model,
                messages=[{"role": "user", "content": "Reply with exactly: LITELLM_OK"}],
                max_tokens=20,
                timeout=60,
            )
            text = (response.choices[0].message.content or "").strip()
            if "LITELLM_OK" not in text:
                _fail(f"litellm_{label}", f"unexpected response: {text!r}")
                ok = False
                continue
            _ok(f"litellm_{label}", f"model={model}")
        except Exception as exc:
            _fail(f"litellm_{label}", str(exc))
            ok = False
            continue

        try:
            import dspy

            lm = build_agentic_lm(model)
            ctx = dspy.settings.context

            class Ping(dspy.Signature):
                """Reply briefly."""

                question: str = dspy.InputField()
                answer: str = dspy.OutputField()

            with ctx(lm=lm):
                out = dspy.Predict(Ping)(question="Reply with exactly: DSPY_OK")
            answer = (getattr(out, "answer", None) or "").strip()
            if "DSPY_OK" not in answer:
                _fail(f"dspy_{label}", f"unexpected response: {answer!r}")
                ok = False
                continue
            _ok(f"dspy_{label}", f"model={model}")
        except Exception as exc:
            _fail(f"dspy_{label}", str(exc))
            ok = False

    return ok


def validate_standard_rag_embeddings() -> bool:
    from app.config import embeddings

    try:
        vector = embeddings.embed_query("standard upload RAG embedding smoke test")
        if not vector or not isinstance(vector, list):
            _fail("standard_rag", "embed_query returned empty or non-list result")
            return False
        _ok("standard_rag", f"embedding_dim={len(vector)}")
        return True
    except Exception as exc:
        _fail("standard_rag", str(exc))
        return False


def _write_sample_kb(docs_dir: Path) -> None:
    docs_dir.mkdir(parents=True, exist_ok=True)
    sample = docs_dir / "sample-agreement.md"
    sample.write_text(
        """# Sample Collective Agreement

**Abbreviation:** SA
**Source:** sample-agreement.md
**Union:** Sample Union
**Signing date:** 2020-01-15
**Expiry date:** 2030-12-31

---

## Article 1: Purpose

This sample agreement establishes vacation leave entitlements for sample employees.

## Article 2: Vacation leave

Eligible employees receive twenty (20) vacation days per year after one year of service.
""",
        encoding="utf-8",
    )


def validate_agentic_kb_rag(model: str, docs_dir: Path | None) -> bool:
    from app.agentic import RAGMode
    from app.agentic.rag import run_rag_with_scoped_settings
    from app.agentic.rag_loader import build_rag_loader

    label = model.replace("/", "_")
    work_dir: tempfile.TemporaryDirectory | None = None
    target_dir = docs_dir
    if target_dir is None:
        work_dir = tempfile.TemporaryDirectory(prefix="gpt5_kb_")
        target_dir = Path(work_dir.name) / "collective_agreements"
        _write_sample_kb(target_dir)

    target_dir = Path(target_dir)
    if not target_dir.exists():
        _fail(f"agentic_kb_{label}", f"docs_dir not found: {target_dir}")
        return False

    knowledge_base_name = "collective-agreements"
    try:
        build_rag_loader(
            target_dir,
            knowledge_base_name=knowledge_base_name,
            chunk_size=800,
            overlap=100,
            add_batch_size=8,
            lm_model=model,
        )
        _ok(f"agentic_kb_loader_{label}", f"indexed docs_dir={target_dir}")

        result = run_rag_with_scoped_settings(
            question="How many vacation days do eligible employees receive?",
            docs_dir=str(target_dir),
            knowledge_base_name=knowledge_base_name,
            mode=RAGMode.QUERY,
            lm_model=model,
            k=2,
        )
        answer = (getattr(result, "answer", None) or "").strip()
        if not answer:
            _fail(f"agentic_kb_query_{label}", "empty answer")
            return False
        if "20" not in answer and "twenty" not in answer.lower():
            print(
                f"[WARN] agentic_kb_query_{label} answer may not cite expected leave count: "
                f"{answer[:200]!r}"
            )
        _ok(f"agentic_kb_query_{label}", f"answer_len={len(answer)}")
        return True
    except Exception as exc:
        _fail(f"agentic_kb_{label}", str(exc))
        return False
    finally:
        if work_dir is not None:
            work_dir.cleanup()


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Validate GPT-5.1 / 5.2 / 5.4 RAG configuration"
    )
    parser.add_argument(
        "--models",
        default=os.getenv("AGT_RAG_VALIDATE_MODELS"),
        help="Comma-separated LiteLLM model ids to validate (default: AGT_RAG_MODEL_NAME_DEFAULT)",
    )
    parser.add_argument(
        "--all-supported",
        action="store_true",
        help="Validate all supported Azure GPT-5.x families (5.1, 5.2, 5.4)",
    )
    parser.add_argument(
        "--skip-live-llm",
        action="store_true",
        help="Skip live LiteLLM/DSPy calls (config + embeddings only)",
    )
    parser.add_argument(
        "--skip-agentic-kb",
        action="store_true",
        help="Skip knowledge-base loader + query smoke test",
    )
    parser.add_argument(
        "--agentic-docs-dir",
        default=os.getenv("GPT5_AGENTIC_DOCS_DIR") or os.getenv("GPT54_AGENTIC_DOCS_DIR"),
        help="Existing indexed docs directory for agentic KB validation",
    )
    args = parser.parse_args()

    try:
        models = _parse_models_arg(args.models, args.all_supported)
    except ValueError as exc:
        _fail("config", str(exc))
        return 1

    print("Validating GPT-5.x RAG configuration...\n")
    results: list[bool] = [validate_config(models), validate_standard_rag_embeddings()]

    if not args.skip_live_llm:
        results.append(validate_live_llm(models))
    else:
        print("[SKIP] live LLM checks")

    if not args.skip_agentic_kb:
        docs = Path(args.agentic_docs_dir) if args.agentic_docs_dir else None
        for model in models:
            results.append(validate_agentic_kb_rag(model, docs))
    else:
        print("[SKIP] agentic knowledge-base checks")

    print()
    if all(results):
        print("All checks passed.")
        return 0
    print("One or more checks failed.")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
