import { logger } from '@librechat/data-schemas';

/**
 * Admin Center switch for Nova-managed guardrail screening, one per classification
 * (`ProtectedBConfig.guardrailsEnabledByClassification`, written only by the Admin Center).
 *
 * Screening is on by default. Only the literal boolean `false` turns it off for that
 * classification: a missing record, a missing classification, `null`, a string such as
 * `'false'`, a number or any other malformed value resolves to on, so an old, partial or
 * corrupted record can never weaken enforcement. The switch narrows nothing else: deployment
 * readiness (`GUARDRAILS_ENABLED`), authentication, tenant and classification boundaries,
 * model and tool allowlists and provider-native controls apply exactly as before.
 */
export type GuardrailScreeningClassification = 'unclassified' | 'protected_b';

export const GUARDRAIL_SCREENING_CLASSIFICATIONS: readonly GuardrailScreeningClassification[] = [
  'unclassified',
  'protected_b',
];

/** The resolved switch of each classification: `true` screens, `false` does not. */
export type GuardrailScreeningPolicy = Readonly<Record<GuardrailScreeningClassification, boolean>>;

/** Every classification screened: the default, and the fail-closed answer. */
export const GUARDRAIL_SCREENING_ALL_ON: GuardrailScreeningPolicy = Object.freeze({
  unclassified: true,
  protected_b: true,
});

export function isGuardrailScreeningClassification(
  value: unknown,
): value is GuardrailScreeningClassification {
  return value === 'unclassified' || value === 'protected_b';
}

/** Classifications stored with an invalid (non-boolean) value already logged by this process. */
const loggedInvalid = new Set<GuardrailScreeningClassification>();

/**
 * Whether Nova screens a request of `classification`, from the stored Admin Center setting.
 * Only a stored literal `false` disables; everything else enables. A non-boolean value is
 * logged once per process per classification with fixed names only, never the stored value.
 */
export function guardrailScreeningEnabledFor(
  stored: unknown,
  classification: GuardrailScreeningClassification,
): boolean {
  const value =
    stored != null && typeof stored === 'object' && !Array.isArray(stored)
      ? (stored as Record<string, unknown>)[classification]
      : undefined;
  if (value === false) {
    loggedInvalid.delete(classification);
    return false;
  }
  if (value == null || value === true) {
    loggedInvalid.delete(classification);
    return true;
  }
  if (!loggedInvalid.has(classification)) {
    loggedInvalid.add(classification);
    logger.warn(
      `guardrails.screening_switch.invalid classification=${classification} resolved=enabled`,
    );
  }
  return true;
}

/** The resolved switch of both classifications from one stored setting. */
export function guardrailScreeningPolicy(stored: unknown): GuardrailScreeningPolicy {
  return Object.freeze({
    unclassified: guardrailScreeningEnabledFor(stored, 'unclassified'),
    protected_b: guardrailScreeningEnabledFor(stored, 'protected_b'),
  });
}
