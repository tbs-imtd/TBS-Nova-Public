import { z } from 'zod';

/**
 * Azure AI Content Safety text categories that Nova's guardrails service screens. Values are
 * stored in the shared `ProtectedBConfig` singleton under `contentSafetyThresholds` and read by
 * Nova, so these identifiers are a cross-repository storage contract. The Admin Center is the
 * only source of these thresholds; there are no deployment environment thresholds.
 */
export const contentSafetyCategories = ['hate', 'sexual', 'violence', 'selfHarm'] as const;
export const contentSafetyClassifications = ['unclassified', 'protected_b'] as const;
/**
 * Stored keys in ascending order of the minimum Azure text severity blocked (1 to 7). The legacy
 * keys keep their original cutoffs (low 2, medium 4, high 6) so existing records are unchanged;
 * odd cutoffs are stored as decimal strings. Admins see the reverse, a filter strength from 1
 * (blocks least) to 7 (blocks most). There is intentionally no "off".
 */
export const contentSafetySeverityLevels = ['1', 'low', '3', 'medium', '5', 'high', '7'] as const;
/** Unsaved categories read as this level, which is also Nova's fixed guardrail default. */
export const DEFAULT_CONTENT_SAFETY_THRESHOLD = 'medium';

export type TContentSafetyCategory = (typeof contentSafetyCategories)[number];
export type TContentSafetyClassification = (typeof contentSafetyClassifications)[number];
export type TContentSafetySeverityLevel = (typeof contentSafetySeverityLevels)[number];

const severityLevelSchema = z.enum(contentSafetySeverityLevels);

export const contentSafetyCategoryThresholdsSchema = z
  .object({
    hate: severityLevelSchema,
    sexual: severityLevelSchema,
    violence: severityLevelSchema,
    selfHarm: severityLevelSchema,
  })
  .strict();

export const contentSafetyThresholdsSchema = z
  .object({
    unclassified: contentSafetyCategoryThresholdsSchema,
    protected_b: contentSafetyCategoryThresholdsSchema,
  })
  .strict();

/**
 * Updates must send every classification and category; partial or extra keys are rejected.
 * `expectedUpdatedAt` is the `updatedAt` the admin loaded (`null` before the first save) so the
 * write fails with a conflict instead of silently replacing another admin's newer thresholds.
 */
export const adminUpdateContentSafetyThresholdsRequestSchema = z
  .object({
    thresholds: contentSafetyThresholdsSchema,
    expectedUpdatedAt: z.string().datetime().nullable(),
  })
  .strict();

/** Returned with HTTP 409 when `expectedUpdatedAt` no longer matches the stored thresholds. */
export const CONTENT_SAFETY_THRESHOLDS_CONFLICT = 'CONTENT_SAFETY_THRESHOLDS_CONFLICT';

export type TContentSafetyCategoryThresholds = z.infer<
  typeof contentSafetyCategoryThresholdsSchema
>;
export type TContentSafetyThresholds = z.infer<typeof contentSafetyThresholdsSchema>;
export type TAdminUpdateContentSafetyThresholdsRequest = z.infer<
  typeof adminUpdateContentSafetyThresholdsRequestSchema
>;

export type TAdminContentSafetyThresholdsResponse = {
  thresholds: TContentSafetyThresholds;
  updatedAt: string | null;
  updatedBy: string | null;
  updatedByName: string | null;
  updatedByEmail: string | null;
};

/** Stored documents may predate the field or hold partial values. */
export type TStoredContentSafetyThresholds =
  | Partial<Record<TContentSafetyClassification, Partial<Record<string, string>> | null>>
  | null
  | undefined;

export type TContentSafetyThresholdChange = {
  classification: TContentSafetyClassification;
  category: TContentSafetyCategory;
  from: TContentSafetySeverityLevel;
  to: TContentSafetySeverityLevel;
};

export const CONTENT_SAFETY_MAX_STRENGTH = contentSafetySeverityLevels.length;

/** Minimum Azure text severity (0 to 7 scale) that the level blocks. */
export const contentSafetyTextCutoff = (level: TContentSafetySeverityLevel): number =>
  contentSafetySeverityLevels.indexOf(level) + 1;

/**
 * Minimum Azure image severity blocked. Images are scored only 0, 2, 4 or 6, so the text cutoff
 * rounds down to an even score, and never below 2 so safe (0) images are not blocked.
 */
export const contentSafetyImageCutoff = (level: TContentSafetySeverityLevel): number => {
  const text = contentSafetyTextCutoff(level);
  return Math.max(2, text - (text % 2));
};

/** Filter strength shown to admins: 1 blocks least, 7 blocks most. */
export const contentSafetyStrength = (level: TContentSafetySeverityLevel): number =>
  CONTENT_SAFETY_MAX_STRENGTH + 1 - contentSafetyTextCutoff(level);

/** The stored level for a filter strength, or `undefined` outside the integers 1 to 7. */
export const contentSafetyLevelForStrength = (
  strength: number,
): TContentSafetySeverityLevel | undefined =>
  Number.isInteger(strength) && strength >= 1 && strength <= CONTENT_SAFETY_MAX_STRENGTH
    ? contentSafetySeverityLevels[CONTENT_SAFETY_MAX_STRENGTH - strength]
    : undefined;

export const isContentSafetySeverityLevel = (
  value: string | null | undefined,
): value is TContentSafetySeverityLevel =>
  typeof value === 'string' && contentSafetySeverityLevels.some((level) => level === value);

/**
 * Fills missing or unrecognised stored values with `medium`, Nova's fixed default, so unsaved
 * categories read as the level Nova actually enforces.
 */
export function normalizeContentSafetyThresholds(
  stored: TStoredContentSafetyThresholds,
): TContentSafetyThresholds {
  const readCategories = (
    classification: TContentSafetyClassification,
  ): TContentSafetyCategoryThresholds => {
    const source = stored?.[classification];
    const read = (category: TContentSafetyCategory): TContentSafetySeverityLevel => {
      const value = source?.[category];
      return isContentSafetySeverityLevel(value) ? value : DEFAULT_CONTENT_SAFETY_THRESHOLD;
    };
    return {
      hate: read('hate'),
      sexual: read('sexual'),
      violence: read('violence'),
      selfHarm: read('selfHarm'),
    };
  };

  return {
    unclassified: readCategories('unclassified'),
    protected_b: readCategories('protected_b'),
  };
}

/** Lists every cell whose value differs between `previous` and `next`. */
export function getContentSafetyThresholdChanges(
  previous: TContentSafetyThresholds,
  next: TContentSafetyThresholds,
): TContentSafetyThresholdChange[] {
  const changes: TContentSafetyThresholdChange[] = [];
  for (const classification of contentSafetyClassifications) {
    for (const category of contentSafetyCategories) {
      const from = previous[classification][category];
      const to = next[classification][category];
      if (from !== to) {
        changes.push({ classification, category, from, to });
      }
    }
  }
  return changes;
}

/** A change loosens screening when it lowers the strength, raising the minimum blocked severity. */
export const isContentSafetyThresholdLoosened = ({ from, to }: TContentSafetyThresholdChange) =>
  contentSafetyStrength(to) < contentSafetyStrength(from);
