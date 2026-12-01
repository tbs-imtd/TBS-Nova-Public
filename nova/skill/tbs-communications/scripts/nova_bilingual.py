#!/usr/bin/env python3
"""Bilingual (EN/FR) labelling helpers plus the standard caveats already carried in this skill.

The caveat texts are quoted verbatim from skill/tbs-communications/references/policy-and-content.md
and the xlsx/docx skills. No French wording is invented here: French is returned as the skill's own
`[PLACEHOLDER: description]` marker so a qualified translator supplies the official text, which the
references require ("Treat AI-assisted translation as a draft.").

Usage:
    import sys; sys.path.insert(0, '/mnt/data/tbs-communications/scripts')
    import nova_bilingual as nb
"""

from __future__ import annotations

import difflib
import inspect
import re
from pathlib import Path

__all__ = [
    "pair",
    "headers",
    "sheet_name",
    "issue",
    "caveat",
    "caveat_kind",
    "CAVEATS",
    "CAVEAT_ALIASES",
    "placeholder",
    "help",
]

INVALID_SHEET_CHARS = re.compile(r"[\[\]\:\*\?\/\\]")

CAVEATS: dict[str, str] = {
    # policy-and-content.md, "Official languages"
    "translation": (
        "Treat AI-assisted translation as a draft. Require professional review and editing for "
        "official documents or public information."
    ),
    # policy-and-content.md, "Accessible-by-default practices"
    "accessibility": (
        "Automated checks and structural inspection are evidence, not proof of accessibility."
    ),
    # policy-and-content.md, "Responsible use of generated content"
    "generated_content": (
        "Do not present generated research, calculations, policy interpretations, or translations "
        "as authoritative without qualified review."
    ),
    # policy-and-content.md, "Authority order"
    "escalation": (
        "Escalate uncertainty to the responsible communications, official-languages, accessibility, "
        "privacy, security, legal, or Federal Identity Program specialist."
    ),
    # tbs-communications/SKILL.md, workflow step 3
    "placeholders": (
        "Mark every unverified detail as `[PLACEHOLDER: description]`. Do not infer approvals, "
        "commitments, policy interpretations, causes, impacts, or deadlines."
    ),
    # xlsx/scripts/validate_xlsx.py, closing manual-review line
    "recalculation": (
        "Manual review: recalculate in Excel-compatible software, verify results and charts, and "
        "run Microsoft Excel Accessibility Checker."
    ),
    # docx/scripts/validate_docx.py, closing manual-review line
    "fidelity": (
        "Manual review: run Microsoft Word Accessibility Checker and inspect the rendered layout."
    ),
}


def placeholder(description: str) -> str:
    """Return the skill's standard unverified-content marker for a described gap."""
    return f"[PLACEHOLDER: {description}]"


def pair(en: str, fr: str | None = None, sep: str = " / ") -> str:
    """Join an English and French string with sep; returns the English alone when fr is empty."""
    english = str(en).strip()
    french = str(fr).strip() if fr else ""
    return f"{english}{sep}{french}" if french else english


def headers(pairs, sep: str = " / ") -> list[str]:
    """Turn (en, fr) tuples, {'en':..,'fr':..} dicts, or plain strings into bilingual header labels."""
    labels: list[str] = []
    for item in pairs:
        if isinstance(item, dict):
            labels.append(pair(item.get("en", ""), item.get("fr"), sep))
        elif isinstance(item, (tuple, list)):
            labels.append(pair(item[0], item[1] if len(item) > 1 else None, sep))
        else:
            labels.append(str(item))
    return labels


def sheet_name(en: str, fr: str | None = None, maxlen: int = 31) -> str:
    """Build a legal Excel sheet name from an EN/FR label (joined with " - "; French dropped if it will not fit)."""
    english = re.sub(r"\s+", " ", INVALID_SHEET_CHARS.sub(" ", str(en))).strip()
    french = re.sub(r"\s+", " ", INVALID_SHEET_CHARS.sub(" ", str(fr))).strip() if fr else ""
    # Excel rejects \ / ? * [ ] : in sheet names, so the bilingual separator is " - ", not " / ".
    combined = f"{english} - {french}" if french else english
    if len(combined) <= maxlen:
        return combined or "Sheet"
    return english[:maxlen].strip() or "Sheet"


def issue(en_label: str, fr_label: str, en_obs: str, fr_obs: str, sep: str = " / ") -> dict:
    """Return one bilingual finding row: {'Issue', 'Observation', 'issue_en', 'issue_fr', ...}."""
    return {
        "Issue": pair(en_label, fr_label, sep),
        "Observation": pair(en_obs, fr_obs, sep),
        "issue_en": en_label,
        "issue_fr": fr_label,
        "observation_en": en_obs,
        "observation_fr": fr_obs,
    }


# Names callers reach for that are not the canonical CAVEATS keys. Lookup is case-insensitive and
# treats spaces and hyphens as underscores, so "AI draft", "ai-draft" and "ai_draft" all land here.
CAVEAT_ALIASES: dict[str, str] = {
    "ai": "generated_content",
    "ai_content": "generated_content",
    "ai_draft": "translation",
    "calc": "recalculation",
    "calculation": "recalculation",
    "calculations": "recalculation",
    "draft": "translation",
    "formula": "recalculation",
    "formulas": "recalculation",
    "generated": "generated_content",
    "languages": "translation",
    "official_languages": "translation",
    "placeholder": "placeholders",
    "recalc": "recalculation",
    "review": "generated_content",
    "translated": "translation",
    "unverified": "placeholders",
    "a11y": "accessibility",
    "accessible": "accessibility",
    "escalate": "escalation",
    "fidelity_boundary": "fidelity",
    "layout": "fidelity",
    "uncertainty": "escalation",
    "visual": "fidelity",
}


def caveat_kind(kind: str) -> str:
    """Resolve a caveat name to a CAVEATS key: exact, then alias, then the closest name (never raises)."""
    raw = str(kind).strip()
    key = re.sub(r"[\s\-]+", "_", raw).casefold()
    if key in CAVEATS:
        return key
    if key in CAVEAT_ALIASES:
        return CAVEAT_ALIASES[key]
    pool = list(CAVEATS) + list(CAVEAT_ALIASES)
    close = difflib.get_close_matches(key, pool, n=1, cutoff=0.6)
    match = close[0] if close else max(
        pool, key=lambda name: difflib.SequenceMatcher(None, key, name).ratio()
    )
    resolved = CAVEAT_ALIASES.get(match, match)
    print(
        f"caveat: no caveat named {raw!r}; using the closest match {resolved!r}. "
        f"Kinds: {', '.join(sorted(CAVEATS))}."
    )
    return resolved


def caveat(kind: str) -> dict:
    """Return {'en','fr','text'} for a standard caveat; French is a translation placeholder, never invented.

    kind is one of translation, accessibility, generated_content, escalation, placeholders,
    recalculation, fidelity. Lookup is case-insensitive, treats spaces and hyphens as underscores,
    and accepts the common aliases in CAVEAT_ALIASES (draft, ai-draft, unverified, calculation,
    review, a11y, ...). An unrecognised name resolves to the closest kind with a printed note
    instead of raising, so a build never dies on a caveat label.
    """
    kind = caveat_kind(kind)
    english = CAVEATS[kind]
    french = placeholder(
        f"French version of the {kind.replace('_', ' ')} caveat - professional translation and review required"
    )
    return {"en": english, "fr": french, "text": pair(english, french)}


def _fallback_index() -> str:
    """Return a signature index built from this module's own docstrings when API.md is missing."""
    lines = [f"# {Path(__file__).stem} API"]
    for name in __all__:
        obj = globals().get(name)
        if not callable(obj):
            continue
        doc = (obj.__doc__ or "").strip().splitlines()
        lines.append(f"- `{name}{inspect.signature(obj)}` - {doc[0] if doc else ''}")
    return "\n".join(lines)


def _entry(name: str) -> str:
    """Return one helper's signature and full docstring, or the available names when it is unknown."""
    key = str(name).strip().rstrip("()").split(".")[-1]
    obj = globals().get(key)
    if key not in __all__ or obj is None:
        return f"Unknown helper {key!r}. Available: {', '.join(__all__)}"
    if not callable(obj):
        keys = ", ".join(sorted(obj)) if isinstance(obj, dict) else ""
        return f"{key}: {type(obj).__name__}" + (f"; keys: {keys}" if keys else "")
    return f"{key}{inspect.signature(obj)}\n{inspect.getdoc(obj) or ''}".rstrip()


def help(name: str | None = None) -> str:  # noqa: A001  (the module-level name is the point: nb.help())
    """Print and return the skill's helper API index (scripts/API.md); pass a name for one entry only.

    nb.help() prints every signature; nb.help('caveat') prints that helper's signature and
    full docstring, and an unknown name prints the available ones. Never read the module source.
    """
    if name is not None:
        text = _entry(name)
        print(text)
        return text
    index = Path(__file__).resolve().parent / "API.md"
    text = index.read_text(encoding="utf-8").rstrip() if index.exists() else _fallback_index()
    print(text)
    return text
