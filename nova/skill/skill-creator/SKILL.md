---
name: skill-creator
description: Create, review, or update user-owned Nova skills with native file tools, precise trigger descriptions, progressive disclosure, reusable resources, permission-aware package structure, validation, and realistic forward-testing.
allowed-tools:
  - create_file
  - edit_file
  - read_file
license: Apache-2.0
---

# Create Nova skills

Use Nova's native `read_file`, `create_file`, and `edit_file` tools. User-owned skill packages live under `skills/{name}/`.

## Define the skill

Before editing, identify:

- concrete requests that should trigger the skill and similar requests that should not;
- the result a successful run must produce;
- fragile steps that need exact instructions or a deterministic script;
- recurring domain material that belongs in a reference;
- reusable output files that belong in assets or templates.

Prefer a short, action-oriented, lowercase kebab-case name. Search for same-name and overlapping
skills before creating a package.

## Permission and ownership rules

- Confirm the user has skill CREATE permission before creating `skills/{name}/SKILL.md`.
- Confirm EDIT permission before changing an existing user-owned skill.
- Read the target first and preserve unrelated content.
- Never edit a skill whose source is `deployment`; official skills are read-only.
- Never write outside `skills/{name}/...`.

## Workflow

1. Read the existing package and its directly referenced resources before updating it.
2. Create a concise `SKILL.md` with `name` and a specific third-person `description` that states
   what the skill does and when it should trigger.
3. Put the operational workflow in the body using imperative language. Do not repeat the trigger
   description in a “when to use” section.
4. Match instruction precision to risk: broad guidance for judgment calls and exact ordered steps
   for fragile operations.
5. Add only resources the workflow actually needs:
   - `scripts/` for deterministic helpers;
   - `references/` for material loaded on demand;
   - `assets/` for files copied or transformed into deliverables.
6. Keep references one level from `SKILL.md`; tell the agent exactly when and why to read each one.
7. Avoid duplicating the same guidance in `SKILL.md` and references.
8. Test every added script with representative input.
9. Read back every created or edited file and correct frontmatter, path, permission, and content
   issues.
10. For substantial or fragile skills, forward-test realistic requests in a fresh context without
    leaking the intended answer. Revise the skill when the output exposes a generalizable gap.

## Quality bar

Keep `SKILL.md` focused and comfortably below 500 lines. State safety boundaries, failure handling,
and verification steps. Prefer examples that clarify a non-obvious decision over long explanatory
text. Do not add auxiliary README or changelog files to a skill package.

Do not add Claude CLI commands, `.claude/commands`, Anthropic evaluator workflows, network
installation steps, secrets, unsupported tools, or instructions that bypass Nova permissions.
