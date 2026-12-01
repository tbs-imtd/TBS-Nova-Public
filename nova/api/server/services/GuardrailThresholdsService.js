const { logger } = require('@librechat/data-schemas');
const {
  GuardrailError,
  guardrailScreeningPolicy,
  guardrailJailbreakPolicy,
  guardrailsDeploymentEnabled,
  hasGeneratedFileUnscreenedRecord,
  guardrailScreeningEnabledFor,
  guardrailContentSafetyThresholds,
} = require('@librechat/api');
const ProtectedBConfig = require('~/models/ProtectedBConfig');

/**
 * Reads only the Admin Center guardrail settings of the `ProtectedBConfig` singleton (Content
 * Safety thresholds, jailbreak policy and per-classification screening switch), in the shape of
 * a policies config (`{ contentSafetyThresholds, jailbreakPolicy,
 * guardrailsEnabledByClassification }`), so a caller that establishes
 * several guardrail contexts for one response can read it once and pass it to each lookup.
 * Not cached: an Admin Center change applies to every read after it is saved. A failed read is
 * a `guardrail_unavailable` refusal; the database error never reaches the client.
 */
async function readGuardrailThresholdsConfig() {
  try {
    const doc = await ProtectedBConfig.findOne(
      { singletonKey: 'default' },
      { contentSafetyThresholds: 1, jailbreakPolicy: 1, guardrailsEnabledByClassification: 1 },
    ).lean();
    return {
      contentSafetyThresholds: doc?.contentSafetyThresholds,
      jailbreakPolicy: doc?.jailbreakPolicy,
      guardrailsEnabledByClassification: doc?.guardrailsEnabledByClassification,
    };
  } catch {
    logger.error('guardrails.content_safety_thresholds.unavailable reason=config_read_failed');
    throw new GuardrailError();
  }
}

/**
 * The Content Safety thresholds the guardrail service receives for a request of the given,
 * authenticated classification, from the Admin Center setting
 * `ProtectedBConfig.contentSafetyThresholds`: the categories saved with a valid level, or
 * `null` when there is none. Every omitted category, including one stored with an invalid
 * value, takes the guardrail service's fixed default, medium; invalid values are logged here
 * (`guardrailContentSafetyThresholds`).
 *
 * `config` is this request's already-read policies config (`getClassificationPoliciesConfig()`,
 * which carries the stored setting unchanged) or a `readGuardrailThresholdsConfig()` result,
 * when it has one; otherwise only that field of the singleton is read now. A failed read fails
 * closed rather than fall back to a possibly weaker level.
 *
 * Kept apart from ProtectedBService so the guardrail entry points load only the model.
 */
async function getGuardrailContentSafetyThresholds(classification, config) {
  const { contentSafetyThresholds } = config ?? (await readGuardrailThresholdsConfig());
  return guardrailContentSafetyThresholds(
    contentSafetyThresholds,
    classification === 'protected_b' ? 'protected_b' : 'unclassified',
  );
}

/**
 * The Prompt Shields (jailbreak) policy the guardrail service receives for a request of the
 * given, authenticated classification, from the Admin Center setting
 * `ProtectedBConfig.jailbreakPolicy`: `strict`, or `standard` when unsaved or invalid (the
 * enforcement in force before the setting existed; `guardrailJailbreakPolicy`). `config` is as
 * for `getGuardrailContentSafetyThresholds`; a failed read fails closed.
 */
async function getGuardrailJailbreakPolicy(classification, config) {
  const { jailbreakPolicy } = config ?? (await readGuardrailThresholdsConfig());
  return guardrailJailbreakPolicy(
    jailbreakPolicy,
    classification === 'protected_b' ? 'protected_b' : 'unclassified',
  );
}

/**
 * Whether Nova screens a request of the given, server-resolved classification, from the Admin
 * Center setting `ProtectedBConfig.guardrailsEnabledByClassification`: `false` only when that
 * classification is stored as the literal `false`; missing, partial or malformed records screen
 * (`guardrailScreeningEnabledFor`). `config` is as for `getGuardrailContentSafetyThresholds`; a
 * failed read fails closed (a `guardrail_unavailable` refusal), never open.
 */
async function getGuardrailScreeningEnabled(classification, config) {
  const { guardrailsEnabledByClassification } = config ?? (await readGuardrailThresholdsConfig());
  return guardrailScreeningEnabledFor(
    guardrailsEnabledByClassification,
    classification === 'protected_b' ? 'protected_b' : 'unclassified',
  );
}

/**
 * The per-classification screening switch for a generated-file read path, read only when one
 * of `files` carries an unscreened-output record (`hasGeneratedFileUnscreenedRecord`), so the
 * common path reads nothing. Without such a File, or when the read fails, the result is
 * `undefined`: the release helpers then treat every classification as screened, which withholds
 * unscreened Files (fail closed) and leaves approved Files released.
 */
async function getGeneratedFileScreeningPolicy(files) {
  if (!guardrailsDeploymentEnabled() || !hasGeneratedFileUnscreenedRecord(files ?? [])) {
    return undefined;
  }
  try {
    const { guardrailsEnabledByClassification } = await readGuardrailThresholdsConfig();
    return guardrailScreeningPolicy(guardrailsEnabledByClassification);
  } catch {
    // readGuardrailThresholdsConfig logged the failure with a fixed name.
    return undefined;
  }
}

module.exports = {
  getGuardrailJailbreakPolicy,
  getGuardrailScreeningEnabled,
  getGeneratedFileScreeningPolicy,
  readGuardrailThresholdsConfig,
  getGuardrailContentSafetyThresholds,
};
