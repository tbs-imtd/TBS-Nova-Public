import { z } from 'zod';

/**
 * Optional model Nova may use to review a guardrail block for each classification. Stored in the
 * shared `ProtectedBConfig` singleton under `guardrailReviewerModels` and read by Nova, so these
 * identifiers are a cross-repository storage contract.
 *
 * Each value is a deployment model catalogue `id` (the same stable `modelId` Nova's model policy
 * resolves) or `null`. `null`, a missing value or a damaged value means no reviewer: Nova keeps
 * the guardrail block. A choice applies only to its own classification; there is no fallback to
 * the other classification's model.
 */
export const guardrailReviewerModelClassifications = ['unclassified', 'protected_b'] as const;

export type TGuardrailReviewerModelClassification =
  (typeof guardrailReviewerModelClassifications)[number];

/** Same bounds as catalogue identifiers; values are never trimmed or coerced. */
const reviewerModelIdSchema = z.string().min(1).max(200);

export const guardrailReviewerModelsSchema = z
  .object({
    unclassified: reviewerModelIdSchema.nullable(),
    protected_b: reviewerModelIdSchema.nullable(),
  })
  .strict();

/**
 * Updates must send both classifications (`null` for none); partial or extra keys are rejected.
 * `expectedUpdatedAt` is the `updatedAt` the admin loaded (`null` before the first save) so the
 * write fails with a conflict instead of silently replacing another admin's newer change.
 */
export const adminUpdateGuardrailReviewerModelsRequestSchema = z
  .object({
    models: guardrailReviewerModelsSchema,
    expectedUpdatedAt: z.string().datetime().nullable(),
  })
  .strict();

/** Returned with HTTP 409 when `expectedUpdatedAt` no longer matches the stored value. */
export const GUARDRAIL_REVIEWER_MODELS_CONFLICT = 'GUARDRAIL_REVIEWER_MODELS_CONFLICT';
/** Returned with HTTP 400 and the affected `classifications` when a choice is not eligible. */
export const GUARDRAIL_REVIEWER_MODEL_NOT_ELIGIBLE = 'GUARDRAIL_REVIEWER_MODEL_NOT_ELIGIBLE';
/**
 * Returned with Nova's own non-success HTTP status (502 for a transport or contract failure) when
 * eligibility cannot be read. A failed read carries `saved`; Nova's response body is never relayed.
 */
export const NOVA_MODEL_CATALOGUE_UNAVAILABLE = 'NOVA_MODEL_CATALOGUE_UNAVAILABLE';

export type TGuardrailReviewerModels = z.infer<typeof guardrailReviewerModelsSchema>;
export type TAdminUpdateGuardrailReviewerModelsRequest = z.infer<
  typeof adminUpdateGuardrailReviewerModelsRequestSchema
>;

/** An eligible catalogue model; `labelFr` is present when the catalogue provides one. */
export const guardrailReviewerModelOptionSchema = z.object({
  id: reviewerModelIdSchema,
  label: z.string().min(1),
  labelFr: z.string().min(1).optional(),
});

/** A listed id must be unambiguous: one option per catalogue id within a classification. */
const guardrailReviewerModelOptionListSchema = z
  .array(guardrailReviewerModelOptionSchema)
  .refine((options) => new Set(options.map(({ id }) => id)).size === options.length, {
    message: 'Duplicate reviewer model id',
  });

/**
 * Nova's `GET /api/admin/model-policy/guardrail-reviewer-options` response: per classification,
 * the models Nova's runtime reviewer check accepts now (available, priced under the effective
 * model policy, a single unambiguous catalogue id, tagged for the classification and allowed by
 * its saved policy). The Admin Center lists and accepts exactly these ids; it never re-derives
 * eligibility, so its list cannot drift from what Nova will run.
 */
export const novaGuardrailReviewerOptionsResponseSchema = z.object({
  options: z
    .object({
      unclassified: guardrailReviewerModelOptionListSchema,
      protected_b: guardrailReviewerModelOptionListSchema,
    })
    .strict(),
});

export type TGuardrailReviewerModelOption = z.infer<typeof guardrailReviewerModelOptionSchema>;

export type TGuardrailReviewerModelOptions = Record<
  TGuardrailReviewerModelClassification,
  TGuardrailReviewerModelOption[]
>;

export type TAdminGuardrailReviewerModelsResponse = {
  models: TGuardrailReviewerModels;
  /** Models eligible for each classification now; empty when eligibility was not read. */
  options: TGuardrailReviewerModelOptions;
  /**
   * `false` only on a save that eligibility was not read for: None for both classifications
   * (Nova is never contacted), or, while Nova cannot answer, a save that only removed choices and
   * kept every other already-saved ID. A failed read of eligibility is an error response instead.
   */
  catalogueAvailable: boolean;
  updatedAt: string | null;
  updatedBy: string | null;
  updatedByName: string | null;
  updatedByEmail: string | null;
};

/** The locally saved choices and version; never data read from Nova. */
export type TAdminGuardrailReviewerModelsSaved = Omit<
  TAdminGuardrailReviewerModelsResponse,
  'options' | 'catalogueAvailable'
>;

/**
 * Error body when Nova cannot report eligibility. A failed read includes `saved` so an admin can
 * still change a saved choice to None, keeping the other saved ID, during an outage; a failed save
 * (any new or changed non-null choice) omits it.
 */
export type TAdminGuardrailReviewerCatalogueUnavailableError = {
  error_code: typeof NOVA_MODEL_CATALOGUE_UNAVAILABLE;
  message: string;
  saved?: TAdminGuardrailReviewerModelsSaved;
};

export type TAdminGuardrailReviewerModelNotEligibleError = {
  error_code: typeof GUARDRAIL_REVIEWER_MODEL_NOT_ELIGIBLE;
  message: string;
  classifications: TGuardrailReviewerModelClassification[];
};

/** Stored documents may predate the field or hold partial or damaged values. */
export type TStoredGuardrailReviewerModels =
  Partial<Record<TGuardrailReviewerModelClassification, unknown>> | null | undefined;

export type TGuardrailReviewerModelChange = {
  classification: TGuardrailReviewerModelClassification;
  from: string | null;
  to: string | null;
};

/** Anything other than a valid identifier string reads as `null`: no reviewer, block retained. */
export function normalizeGuardrailReviewerModels(
  stored: TStoredGuardrailReviewerModels,
): TGuardrailReviewerModels {
  const read = (classification: TGuardrailReviewerModelClassification): string | null => {
    const parsed = reviewerModelIdSchema.safeParse(stored?.[classification]);
    return parsed.success ? parsed.data : null;
  };
  return { unclassified: read('unclassified'), protected_b: read('protected_b') };
}

/** Lists every classification whose reviewer differs between `previous` and `next`. */
export function getGuardrailReviewerModelChanges(
  previous: TGuardrailReviewerModels,
  next: TGuardrailReviewerModels,
): TGuardrailReviewerModelChange[] {
  const changes: TGuardrailReviewerModelChange[] = [];
  for (const classification of guardrailReviewerModelClassifications) {
    const from = previous[classification];
    const to = next[classification];
    if (from !== to) {
      changes.push({ classification, from, to });
    }
  }
  return changes;
}
