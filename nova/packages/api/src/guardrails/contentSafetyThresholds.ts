import { z } from 'zod';
import { logger } from '@librechat/data-schemas';

/**
 * Azure AI Content Safety blocking levels, set per category and classification by an
 * administrator in the Admin Center. The legacy keys retain their minimum blocked scores:
 * low = 2, medium = 4 and high = 6. Odd scores use their decimal strings.
 */
export const CONTENT_SAFETY_THRESHOLD_LEVELS = [
  '1',
  'low',
  '3',
  'medium',
  '5',
  'high',
  '7',
] as const;
export type ContentSafetyThresholdLevel = (typeof CONTENT_SAFETY_THRESHOLD_LEVELS)[number];

const levelSchema = z.enum(CONTENT_SAFETY_THRESHOLD_LEVELS);

/**
 * The Admin Center thresholds of one request's authenticated classification, as sent to the
 * guardrail service in `context.content_safety_thresholds` with every evaluation, review and
 * preparation: only the categories with a valid saved level. The service applies its fixed
 * default, `medium`, to every omitted category, validates the same shape and binds the merged,
 * effective levels into chunk attestations and its audit.
 */
export const guardrailContentSafetyThresholdsSchema = z
  .object({
    hate: levelSchema.optional(),
    sexual: levelSchema.optional(),
    violence: levelSchema.optional(),
    self_harm: levelSchema.optional(),
  })
  .strict();

export type GuardrailContentSafetyThresholds = z.infer<
  typeof guardrailContentSafetyThresholdsSchema
>;

/** Per-category fields of the stored setting and their request keys. */
type StoredCategory = 'hate' | 'sexual' | 'violence' | 'selfHarm';
const CATEGORIES: ReadonlyArray<readonly [StoredCategory, keyof GuardrailContentSafetyThresholds]> =
  [
    ['hate', 'hate'],
    ['sexual', 'sexual'],
    ['violence', 'violence'],
    ['selfHarm', 'self_harm'],
  ];

export type ContentSafetyThresholdClassification = 'unclassified' | 'protected_b';

function isLevel(value: unknown): value is ContentSafetyThresholdLevel {
  return (
    typeof value === 'string' &&
    (CONTENT_SAFETY_THRESHOLD_LEVELS as readonly string[]).includes(value)
  );
}

function storedObject(value: unknown): Record<string, unknown> | undefined {
  return value != null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/**
 * `classification:category` pairs currently stored with an invalid value that have already
 * been logged by this process. A pair leaves the set once it reads valid or absent again, so a
 * later invalid write is logged again; while it stays invalid, the many guardrail contexts a
 * process establishes log it once.
 */
const loggedInvalid = new Set<string>();

/**
 * The thresholds the guardrail service receives for a request of `classification`, from the
 * stored Admin Center setting (`ProtectedBConfig.contentSafetyThresholds`): exactly the
 * categories saved with a valid level, or `null` when there is none (the context field is then
 * omitted from every request). Only the request's own, authenticated classification is ever
 * sent.
 *
 * A missing category, or one stored with an invalid value, is omitted, so the service's fixed
 * default, `medium`, applies to it; never "off". The Admin Center is the only source of
 * thresholds: an administrator may save a minimum blocked severity from 1 to 7 per category and
 * classification, including a level weaker than the default, and
 * every change is audited there (`audit.admin.content_safety_thresholds_changed`, with a
 * `loosened` flag). Guardrail allow decisions are not audited, so the levels in force at a given
 * time are reconstructed from that change audit.
 *
 * Invalid (present but unrecognized) values are logged here, the guardrail lookup, once per
 * process per classification and category, with fixed names only; the stored value is never
 * logged.
 */
export function guardrailContentSafetyThresholds(
  stored: unknown,
  classification: ContentSafetyThresholdClassification,
): GuardrailContentSafetyThresholds | null {
  const levels = storedObject(storedObject(stored)?.[classification]);
  const thresholds: GuardrailContentSafetyThresholds = {};
  const invalid: StoredCategory[] = [];
  let sent = 0;
  for (const [category, key] of CATEGORIES) {
    const value = levels?.[category];
    const logKey = `${classification}:${category}`;
    if (isLevel(value)) {
      thresholds[key] = value;
      sent++;
      loggedInvalid.delete(logKey);
      continue;
    }
    // Never saved, or cleared: the service's fixed default (medium) applies, as intended.
    if (value == null) {
      loggedInvalid.delete(logKey);
      continue;
    }
    if (!loggedInvalid.has(logKey)) {
      loggedInvalid.add(logKey);
      invalid.push(category);
    }
  }
  if (invalid.length > 0) {
    logger.warn(
      `guardrails.content_safety_thresholds.invalid classification=${classification} categories=${invalid.join(',')} resolved=service_default`,
    );
  }
  return sent > 0 ? thresholds : null;
}
