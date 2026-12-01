/**
 * Where content in a provider request came from, so a block can tell the person what to change.
 *
 * Server code that assembles a request registers what it put there: skill bodies it primed and
 * the memory context it composed, keyed by the request's guardrail scope. The guarded transport
 * then labels each structural part of whole provider input (`guardrailOriginSpans`). Labels are
 * attribution metadata only: they never grant trust, exempt content, change a role or change
 * what the service inspects or decides. Anything that cannot be placed exactly stays unlabelled,
 * and the service attributes a block only when every blocking hit lies wholly in one label.
 *
 * A custom skill is sent to the service only as an opaque per-request ordinal. Its identifier
 * stays in this process and reaches the caller only when every blocking hit lies in that one
 * skill (`requestGuardrailDecision`). Nothing here is logged.
 */
import type { GuardrailBlockOrigin } from 'librechat-data-provider';
import type { GuardrailInputPart, GuardrailDocumentSpan } from './segments';
import type { GuardrailRole, GuardrailUnit } from './incremental/prepare';
import type { GuardrailContext } from './client';
import { isApprovedDeploymentSkill } from './provenance';
import { codePointCount, MAX_ORIGIN_REFS, MAX_ORIGIN_SPANS } from './segments';
import { guardrailScope } from './client';

/** One origin over code points of whole provider input, wholly inside one input part. */
export type GuardrailOriginSpan = {
  origin: GuardrailBlockOrigin;
  start: number;
  end: number;
  /** `custom_skill` only: an index into the request's `GuardrailOrigins.skillIds`. */
  ref?: number;
};

/** The origin spans of one request and the skill each ordinal stands for; never sent whole. */
export type GuardrailOrigins = {
  spans: GuardrailOriginSpan[];
  skillIds: readonly string[];
};

type SkillRegistration = {
  /** Identifiers registered for this exact body; more than one names no skill. */
  skillIds: Set<string>;
  /** False once the body was registered from replayed history: omitting it this turn won't help. */
  omittable: boolean;
  /** Primed into this turn, so its absence from the request means it was not placed. */
  expected: boolean;
};

type OriginRegistry = {
  skills: Map<string, SkillRegistration>;
  memory: Set<string>;
};

const registries = new WeakMap<GuardrailContext, OriginRegistry>();

function currentRegistry(): OriginRegistry | undefined {
  const context = guardrailScope.getStore();
  if (!context) {
    return undefined;
  }
  let registry = registries.get(context);
  if (!registry) {
    registry = { skills: new Map(), memory: new Set() };
    registries.set(context, registry);
  }
  return registry;
}

/**
 * Called only by server code that put this exact skill body into the current request's messages:
 * a prime resolved for the authenticated caller from skills they may use and have active
 * (`omittable`), or a body replayed from earlier turns (not omittable). Without a guardrail scope
 * nothing is recorded.
 */
export function registerGuardrailSkillOrigin(
  skill: { id?: unknown; body: string },
  options: { omittable: boolean; expected: boolean },
): void {
  const registry = currentRegistry();
  if (!registry || !skill.body) {
    return;
  }
  const existing = registry.skills.get(skill.body);
  const registration = existing ?? { skillIds: new Set(), omittable: true, expected: false };
  const id = skill.id == null ? '' : String(skill.id);
  if (/^[a-f0-9]{24}$/.test(id)) {
    registration.skillIds.add(id);
  } else {
    // An unidentified registration can never name a skill.
    registration.omittable = false;
  }
  registration.omittable &&= options.omittable;
  registration.expected ||= options.expected;
  registry.skills.set(skill.body, registration);
}

/** Called only by server code that appended this memory context to the agents' instructions. */
export function registerGuardrailMemoryOrigin(text: string | undefined | null): void {
  const memory = text?.trim();
  const registry = memory ? currentRegistry() : undefined;
  registry?.memory.add(memory as string);
}

const SYSTEM_ROLES: ReadonlySet<GuardrailRole> = new Set([
  'system',
  'developer',
  'instructions',
  'tool_definitions',
]);

function roleOrigin(role: GuardrailRole): GuardrailBlockOrigin | undefined {
  if (SYSTEM_ROLES.has(role)) {
    return 'system';
  }
  if (role === 'assistant' || role === 'sandbox_call') {
    return 'assistant';
  }
  if (role === 'tool' || role === 'sandbox_tool') {
    return 'tool';
  }
  return role === 'user' ? 'user' : undefined;
}

/** Origins server code assembled into the request, which roles alone cannot tell apart. */
const ATTRIBUTABLE: ReadonlySet<GuardrailBlockOrigin> = new Set([
  'custom_skill',
  'memory',
  'document',
]);

type SubSpan = { start: number; end: number; origin: GuardrailBlockOrigin };

/** Every UTF-16 start of `needle` in `text`. */
function occurrences(text: string, needle: string): number[] {
  const found: number[] = [];
  for (let index = text.indexOf(needle); index >= 0; index = text.indexOf(needle, index + 1)) {
    found.push(index);
  }
  return found;
}

/**
 * The origin spans of whole provider input whose structural parts are `parts`, one per unit of
 * `units` in order. `documentSpans` are the located document bodies in code points, if any;
 * `documentsUnplaced` says assembled documents were present but could not be located exactly.
 *
 * - A user unit whose whole text is a registered skill body is that skill (`system` for an exact
 *   bundled skill); every other user unit is the person's own. If a skill primed into this turn
 *   is not found exactly, no user unit is labelled: a hit could not be told apart.
 * - A system unit is `system`, split around a registered memory context found exactly once in the
 *   request and around located document bodies. Memory or documents that are present but cannot
 *   be placed exactly leave every system unit unlabelled.
 * - Assistant text and calls are `assistant`; tool results are `tool`; anything else is unlabelled.
 *
 * Returns nothing when the request has no parts, when no part is a skill, memory or document
 * (structural roles and the block scope already say as much), or when the labels exceed the
 * service's bounds.
 */
export function guardrailOriginSpans(
  units: readonly Pick<GuardrailUnit, 'role' | 'text'>[],
  parts: readonly GuardrailInputPart[] | undefined,
  documentSpans: readonly GuardrailDocumentSpan[] | undefined,
  documentsUnplaced: boolean,
  registry: OriginRegistry | undefined = currentRegistry(),
): GuardrailOrigins | undefined {
  if (!parts?.length || parts.length !== units.length) {
    return undefined;
  }
  const skills = registry?.skills;
  const bodyCounts = new Map<string, number>();
  for (const unit of units) {
    if (unit.role === 'user' && skills?.has(unit.text)) {
      bodyCounts.set(unit.text, (bodyCounts.get(unit.text) ?? 0) + 1);
    }
  }
  let usersPlaced = true;
  for (const [body, registration] of skills ?? []) {
    if (registration.expected && !bodyCounts.has(body)) {
      usersPlaced = false;
    }
  }

  const memoryPositions = new Map<number, number[]>();
  let systemPlaced = !documentsUnplaced;
  for (const memory of registry?.memory ?? []) {
    let found = 0;
    for (let index = 0; index < units.length; index++) {
      if (!SYSTEM_ROLES.has(units[index].role)) {
        continue;
      }
      const starts = occurrences(units[index].text, memory);
      found += starts.length;
      for (const start of starts) {
        const positions = memoryPositions.get(index) ?? [];
        positions.push(start, start + memory.length);
        memoryPositions.set(index, positions);
      }
    }
    if (found !== 1) {
      systemPlaced = false;
    }
  }

  const skillIds: string[] = [];
  const spans: GuardrailOriginSpan[] = [];
  for (let index = 0; index < units.length; index++) {
    const unit = units[index];
    const part = parts[index];
    let origin = roleOrigin(unit.role);
    if (unit.role === 'user') {
      const registration = skills?.get(unit.text);
      if (registration) {
        if (isApprovedDeploymentSkill(unit.text)) {
          spans.push({ origin: 'system', start: part.start, end: part.end });
          continue;
        }
        const [skillId] = registration.skillIds;
        let ref: number | undefined;
        if (
          registration.omittable &&
          registration.skillIds.size === 1 &&
          bodyCounts.get(unit.text) === 1
        ) {
          ref = skillIds.indexOf(skillId);
          if (ref < 0 && skillIds.length < MAX_ORIGIN_REFS) {
            ref = skillIds.push(skillId) - 1;
          }
        }
        spans.push({
          origin: 'custom_skill',
          start: part.start,
          end: part.end,
          ...(ref != null && ref >= 0 ? { ref } : {}),
        });
        continue;
      }
      if (!usersPlaced) {
        origin = undefined;
      }
    }
    if (origin === 'system') {
      if (!systemPlaced) {
        continue;
      }
      const inner: SubSpan[] = [];
      const positions = memoryPositions.get(index) ?? [];
      for (let p = 0; p < positions.length; p += 2) {
        inner.push({
          origin: 'memory',
          start: part.start + codePointCount(unit.text, 0, positions[p]),
          end: part.start + codePointCount(unit.text, 0, positions[p + 1]),
        });
      }
      for (const span of documentSpans ?? []) {
        if (span.start >= part.start && span.end <= part.end) {
          inner.push({ origin: 'document', start: span.start, end: span.end });
        }
      }
      inner.sort((a, b) => a.start - b.start);
      let cursor = part.start;
      const split: GuardrailOriginSpan[] = [];
      let overlapping = false;
      for (const span of inner) {
        if (span.start < cursor || span.end <= span.start) {
          overlapping = true;
          break;
        }
        if (span.start > cursor) {
          split.push({ origin: 'system', start: cursor, end: span.start });
        }
        split.push(span);
        cursor = span.end;
      }
      if (overlapping) {
        continue;
      }
      if (cursor < part.end) {
        split.push({ origin: 'system', start: cursor, end: part.end });
      }
      spans.push(...split);
      continue;
    }
    if (origin) {
      spans.push({ origin, start: part.start, end: part.end });
    }
  }
  const assembled = spans.some(({ origin }) => ATTRIBUTABLE.has(origin));
  if (!assembled || spans.length > MAX_ORIGIN_SPANS) {
    return undefined;
  }
  return { spans, skillIds };
}
