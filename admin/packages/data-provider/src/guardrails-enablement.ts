import { z } from 'zod';

/**
 * Whether Nova-managed guardrail screening (Content Safety, Prompt Shields and Nova's own
 * guardrail checks) runs for each classification. Stored in the shared `ProtectedBConfig`
 * singleton under `guardrailsEnabledByClassification` and read by Nova, so these identifiers are
 * a cross-repository storage contract.
 *
 * It does not change provider-native model filters, classification or access rules, or RAG's own
 * controls. Turning screening off keeps the saved Content Safety thresholds and jailbreak policy,
 * which apply again when it is turned back on. Missing or non-boolean stored values read as
 * `true`, so screening stays on by default and fails closed on a damaged record.
 */
export const guardrailsEnablementClassifications = ['unclassified', 'protected_b'] as const;
export const DEFAULT_GUARDRAILS_ENABLED = true;

export type TGuardrailsEnablementClassification =
  (typeof guardrailsEnablementClassifications)[number];

/** Writes accept only real booleans; `"false"`, `0` or `null` are rejected, never coerced. */
export const guardrailsEnabledByClassificationSchema = z
  .object({
    unclassified: z.boolean(),
    protected_b: z.boolean(),
  })
  .strict();

/**
 * Updates must send both classifications; partial or extra keys are rejected.
 * `expectedUpdatedAt` is the `updatedAt` the admin loaded (`null` before the first save) so the
 * write fails with a conflict instead of silently replacing another admin's newer change.
 */
export const adminUpdateGuardrailsEnablementRequestSchema = z
  .object({
    enabled: guardrailsEnabledByClassificationSchema,
    expectedUpdatedAt: z.string().datetime().nullable(),
  })
  .strict();

/** Returned with HTTP 409 when `expectedUpdatedAt` no longer matches the stored value. */
export const GUARDRAILS_ENABLEMENT_CONFLICT = 'GUARDRAILS_ENABLEMENT_CONFLICT';

export type TGuardrailsEnabledByClassification = z.infer<
  typeof guardrailsEnabledByClassificationSchema
>;
export type TAdminUpdateGuardrailsEnablementRequest = z.infer<
  typeof adminUpdateGuardrailsEnablementRequestSchema
>;

export type TAdminGuardrailsEnablementResponse = {
  enabled: TGuardrailsEnabledByClassification;
  updatedAt: string | null;
  updatedBy: string | null;
  updatedByName: string | null;
  updatedByEmail: string | null;
};

/** Stored documents may predate the field or hold partial or damaged values. */
export type TStoredGuardrailsEnabledByClassification =
  Partial<Record<TGuardrailsEnablementClassification, unknown>> | null | undefined;

export type TGuardrailsEnablementChange = {
  classification: TGuardrailsEnablementClassification;
  from: boolean;
  to: boolean;
};

/** Only a stored `false` turns screening off; anything else reads as on. */
export function normalizeGuardrailsEnabledByClassification(
  stored: TStoredGuardrailsEnabledByClassification,
): TGuardrailsEnabledByClassification {
  const read = (classification: TGuardrailsEnablementClassification): boolean => {
    const value = stored?.[classification];
    return typeof value === 'boolean' ? value : DEFAULT_GUARDRAILS_ENABLED;
  };
  return { unclassified: read('unclassified'), protected_b: read('protected_b') };
}

/** Lists every classification whose switch differs between `previous` and `next`. */
export function getGuardrailsEnablementChanges(
  previous: TGuardrailsEnabledByClassification,
  next: TGuardrailsEnabledByClassification,
): TGuardrailsEnablementChange[] {
  const changes: TGuardrailsEnablementChange[] = [];
  for (const classification of guardrailsEnablementClassifications) {
    const from = previous[classification];
    const to = next[classification];
    if (from !== to) {
      changes.push({ classification, from, to });
    }
  }
  return changes;
}

/** Turning screening off stops blocking, so the Admin Center confirms it and the audit flags it. */
export const isGuardrailsEnablementDisabled = ({ from, to }: TGuardrailsEnablementChange) =>
  from && !to;
