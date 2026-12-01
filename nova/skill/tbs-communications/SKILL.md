---
name: tbs-communications
description: Plan, draft, translate, review, and design clear, accessible, inclusive, non-partisan Treasury Board of Canada Secretariat and Government of Canada internal or external communications. Use for announcements, emails, briefings, web content, publications, presentations, public messages, bilingual products, or TBS/GC-branded deliverables.
license: MIT
---

# TBS communications

Use this workflow to produce a review-ready draft, not an approved or policy-compliant final product.

When the product is a briefing note, memo, letter, or any document meant to circulate, be edited, or be
sent, load the `docx` skill and deliver a `.docx` file; keep the result as a Markdown artifact only when
the user explicitly asked to keep it in Nova.

## Helpers

```python
import sys; sys.path.insert(0, '/mnt/data/tbs-communications/scripts')
import nova_bilingual as nb
```

Signatures are listed below; call `nb.help()` or `nb.help('caveat')` only if you need more; do not
read the module source or API.md. Use these helpers rather than re-writing bilingual labels, sheet
names, or the standard caveats; write your own wording only for content they do not cover.

- `nova_bilingual` (`nb`): `pair`, `headers`, `sheet_name`, `issue`, `caveat`, `caveat_kind`,
  `CAVEATS`, `CAVEAT_ALIASES`, `placeholder`, `help`.

<!-- api-index:start -->
### Helper signatures

**`import nova_bilingual as nb`** - bilingual labels and standard caveats

- `nb.pair(en, fr=None, sep=' / ')` - Join an English and French string with sep; returns the English alone when fr is empty.
- `nb.headers(pairs, sep=' / ')` - Turn (en, fr) tuples, {'en':..,'fr':..} dicts, or plain strings into bilingual header labels.
- `nb.sheet_name(en, fr=None, maxlen=31)` - Build a legal Excel sheet name from an EN/FR label (joined with " - "; French dropped if it will not fit).
- `nb.issue(en_label, fr_label, en_obs, fr_obs, sep=' / ')` - Return one bilingual finding row: {'Issue', 'Observation', 'issue_en', 'issue_fr', ...}.
- `nb.caveat(kind)` - Return {'en','fr','text'} for a standard caveat; French is a translation placeholder, never invented.
- `nb.caveat_kind(kind)` - Resolve a caveat name to a CAVEATS key: exact, then alias, then the closest name (never raises).
- `nb.placeholder(description)` - Return the skill's standard unverified-content marker for a described gap.
- `nb.help(name=None)` - Print and return the skill's helper API index (scripts/API.md); pass a name for one entry only.
<!-- api-index:end -->

In a code-interpreter deliverable, write the build script once from `bash_tool` with a heredoc into
`/mnt/data/scripts/build.py` (`mkdir -p` first) and patch it in place with `sed -i` on a later
run; `create_file` and `edit_file` write files `bash_tool` cannot see. The `xlsx` and `docx` skills
carry the full rule.

When the user supplies a rules, criteria or eligibility file, every rule in it must be applied and
reported - not only the ones the request repeats. In a code-interpreter deliverable, parse it with
`nova_check.rules_from_file` and `nova_check.apply_rules` (see the `xlsx` skill) and report each
rule's result bilingually; a "scope limitation" note is acceptable only for the rules the helper
reports as impossible to evaluate automatically, and those still need manual review.

The English caveat text is quoted verbatim from `references/policy-and-content.md` and the xlsx and
docx skills. No French wording is invented: `caveat()` returns a `[PLACEHOLDER: ...]` marker for
French so a qualified translator supplies the official text, as the references require.

## Load the applicable guidance

- Read `skills/tbs-communications/references/policy-and-content.md` for every TBS or Government of
  Canada communication.
- Also read `skills/tbs-communications/references/visual-identity.md` for a designed, branded,
  visual, printable, presentation, video, or social-media product.
- Use current authoritative direction supplied by the user when it is newer than a bundled
  reference. Flag conflicts instead of silently choosing.

## Workflow

1. Confirm the audience, purpose, channel, owner, timing, distribution, required action, official
   status, language requirements, accessibility needs, and approval path.
2. Separate source-backed facts from assumptions. Maintain a compact source ledger for names,
   dates, numbers, quotations, obligations, decisions, links, and contact information.
3. Mark every unverified detail as `[PLACEHOLDER: description]`. Do not infer approvals,
   commitments, policy interpretations, causes, impacts, or deadlines.
4. Put the main message, reader impact, and required action first. Use plain language, descriptive
   headings and links, short paragraphs, active voice, and positive phrasing.
5. Keep the content accurate, objective, timely, non-partisan, inclusive, and appropriate for the
   intended audience. Distinguish requirements from recommendations.
6. Build accessibility into the wording, structure, visuals, media, and format. Never use colour,
   position, shape, sound, or formatting as the only way to convey meaning.
7. For English and French, produce equivalent facts, obligations, tone, links, dates, and calls to
   action. Write idiomatically in each language and flag the need for professional language review
   before official publication.
8. Perform a cold-reader review without relying on conversation context. Correct ambiguity,
   unsupported claims, inaccessible structure, stereotypes, inconsistent terminology, and
   mismatched bilingual content.

## Handoff

Return the requested draft plus:

- unresolved placeholders and source gaps;
- required accessibility, official-languages, communications, privacy, security, legal, and
  Federal Identity Program reviews;
- limitations that still need testing in the target publishing tool;
- the authoritative sources used and their access or publication dates when available.

Never claim that generated content, a translation, a brand treatment, or an accessibility check has
been approved. Do not reproduce protected, classified, Cabinet-confidential, personal, or otherwise
sensitive information beyond the authorized audience and purpose.
