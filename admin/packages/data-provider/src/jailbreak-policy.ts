import { z } from 'zod';

/**
 * How Nova enforces Azure AI Content Safety Prompt Shields (jailbreak and indirect prompt attack)
 * detections, per classification. Stored in the shared `ProtectedBConfig` singleton under
 * `jailbreakPolicy` and read by Nova, so these identifiers are a cross-repository storage
 * contract.
 *
 * Prompt Shields returns only a binary `attackDetected` per input; there is no severity or score
 * to tune, so this is an enforcement scope, not a threshold:
 *
 * - `standard`: Nova's current enforcement. A detected attack blocks as `jailbreak` everywhere,
 *   except in the calls to and results of Nova's sandboxed skill and Bash tools when the
 *   deployment reports those as alerts only (`GUARDRAILS_SANDBOX_TOOL_ATTACKS=alert`).
 * - `strict`: also blocks those sandboxed tool detections.
 *
 * There is intentionally no level that blocks less than `standard`. Unsaved classifications read
 * as `standard`, which is also what Nova enforces without a saved value.
 */
export const jailbreakPolicyLevels = ['standard', 'strict'] as const;
export const jailbreakPolicyClassifications = ['unclassified', 'protected_b'] as const;
export const DEFAULT_JAILBREAK_POLICY = 'standard';

export type TJailbreakPolicyLevel = (typeof jailbreakPolicyLevels)[number];
export type TJailbreakPolicyClassification = (typeof jailbreakPolicyClassifications)[number];

const levelSchema = z.enum(jailbreakPolicyLevels);

export const jailbreakPolicySchema = z
  .object({
    unclassified: levelSchema,
    protected_b: levelSchema,
  })
  .strict();

/**
 * Updates must send both classifications; partial or extra keys are rejected.
 * `expectedUpdatedAt` is the `updatedAt` the admin loaded (`null` before the first save) so the
 * write fails with a conflict instead of silently replacing another admin's newer policy.
 */
export const adminUpdateJailbreakPolicyRequestSchema = z
  .object({
    policy: jailbreakPolicySchema,
    expectedUpdatedAt: z.string().datetime().nullable(),
  })
  .strict();

/** Returned with HTTP 409 when `expectedUpdatedAt` no longer matches the stored policy. */
export const JAILBREAK_POLICY_CONFLICT = 'JAILBREAK_POLICY_CONFLICT';

export type TJailbreakPolicy = z.infer<typeof jailbreakPolicySchema>;
export type TAdminUpdateJailbreakPolicyRequest = z.infer<
  typeof adminUpdateJailbreakPolicyRequestSchema
>;

export type TAdminJailbreakPolicyResponse = {
  policy: TJailbreakPolicy;
  updatedAt: string | null;
  updatedBy: string | null;
  updatedByName: string | null;
  updatedByEmail: string | null;
};

/** Stored documents may predate the field or hold partial values. */
export type TStoredJailbreakPolicy =
  Partial<Record<TJailbreakPolicyClassification, string | null>> | null | undefined;

export type TJailbreakPolicyChange = {
  classification: TJailbreakPolicyClassification;
  from: TJailbreakPolicyLevel;
  to: TJailbreakPolicyLevel;
};

export const isJailbreakPolicyLevel = (
  value: string | null | undefined,
): value is TJailbreakPolicyLevel => value === 'standard' || value === 'strict';

/** Fills missing or unrecognised stored values with `standard`, what Nova enforces unsaved. */
export function normalizeJailbreakPolicy(stored: TStoredJailbreakPolicy): TJailbreakPolicy {
  const read = (classification: TJailbreakPolicyClassification): TJailbreakPolicyLevel => {
    const value = stored?.[classification];
    return isJailbreakPolicyLevel(value) ? value : DEFAULT_JAILBREAK_POLICY;
  };
  return { unclassified: read('unclassified'), protected_b: read('protected_b') };
}

/** Lists every classification whose level differs between `previous` and `next`. */
export function getJailbreakPolicyChanges(
  previous: TJailbreakPolicy,
  next: TJailbreakPolicy,
): TJailbreakPolicyChange[] {
  const changes: TJailbreakPolicyChange[] = [];
  for (const classification of jailbreakPolicyClassifications) {
    const from = previous[classification];
    const to = next[classification];
    if (from !== to) {
      changes.push({ classification, from, to });
    }
  }
  return changes;
}

/**
 * Leaving `strict` stops blocking detections that were blocked until then, so the Admin Center
 * confirms it and the audit flags it.
 */
export const isJailbreakPolicyLoosened = ({ from, to }: TJailbreakPolicyChange) =>
  from === 'strict' && to === 'standard';
