const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const {
  JAILBREAK_POLICY_CONFLICT,
  isJailbreakPolicyLoosened,
  getJailbreakPolicyChanges,
  adminUpdateJailbreakPolicyRequestSchema,
  getContentSafetyThresholdChanges,
  isContentSafetyThresholdLoosened,
  CONTENT_SAFETY_THRESHOLDS_CONFLICT,
  adminUpdateContentSafetyThresholdsRequestSchema,
  GUARDRAILS_ENABLEMENT_CONFLICT,
  isGuardrailsEnablementDisabled,
  getGuardrailsEnablementChanges,
  adminUpdateGuardrailsEnablementRequestSchema,
  GUARDRAIL_REVIEWER_MODELS_CONFLICT,
  GUARDRAIL_REVIEWER_MODEL_NOT_ELIGIBLE,
  NOVA_MODEL_CATALOGUE_UNAVAILABLE,
  getGuardrailReviewerModelChanges,
  guardrailReviewerModelClassifications,
  adminUpdateGuardrailReviewerModelsRequestSchema,
} = require('librechat-data-provider');
const { trackAuditEvent } = require('~/server/services/AuditService');
const {
  NovaModelCatalogueError,
  NovaModelClassificationError,
} = require('~/server/services/NovaModelCatalogueService');
const {
  JailbreakPolicyConflictError,
  getJailbreakPolicyConfig,
  upsertJailbreakPolicyConfig,
  ContentSafetyThresholdsConflictError,
  getClassificationPoliciesConfig,
  getContentSafetyThresholdsConfig,
  getProtectedBSelectableModels,
  getProtectedBSelectableTools,
  upsertClassificationPoliciesConfig,
  upsertContentSafetyThresholdsConfig,
  GuardrailsEnablementConflictError,
  getGuardrailsEnablementConfig,
  upsertGuardrailsEnablementConfig,
  GuardrailReviewerModelsConflictError,
  getGuardrailReviewerModelOptions,
  getGuardrailReviewerModelsConfig,
  upsertGuardrailReviewerModelsConfig,
  getIneligibleGuardrailReviewerClassifications,
} = require('~/server/services/ProtectedBService');

const getUpdatedByMetadata = async (updatedBy) => {
  if (!updatedBy || !mongoose.models.User) {
    return {
      updatedByName: null,
      updatedByEmail: null,
    };
  }

  const user = await mongoose.models.User.findById(updatedBy).select('name email').lean();

  return {
    updatedByName: typeof user?.name === 'string' && user.name.trim() !== '' ? user.name : null,
    updatedByEmail: typeof user?.email === 'string' && user.email.trim() !== '' ? user.email : null,
  };
};

const getProtectedBSettings = async (req, res) => {
  try {
    const [config, availableModels, availableTools] = await Promise.all([
      getClassificationPoliciesConfig(),
      getProtectedBSelectableModels(req),
      getProtectedBSelectableTools(req),
    ]);
    const updatedByMetadata = await getUpdatedByMetadata(config.updatedBy);

    return res.status(200).json({
      policies: config.policies,
      cabinetConfidenceCaveatEnabled: config.cabinetConfidenceCaveatEnabled === true,
      updatedAt: config.updatedAt,
      updatedBy: config.updatedBy,
      ...updatedByMetadata,
      availableModels,
      availableTools,
    });
  } catch (error) {
    if (error instanceof NovaModelClassificationError) {
      return res.status(400).json({
        error_code: 'MODEL_CLASSIFICATION_NOT_SUPPORTED',
        message:
          'A model is not supported for this classification / Un modèle ne prend pas en charge cette classification',
      });
    }
    if (error instanceof NovaModelCatalogueError) {
      return res.status(error.status).json({
        error_code: 'NOVA_MODEL_CATALOGUE_UNAVAILABLE',
        message: 'Unable to load configured models / Impossible de charger les modèles configurés',
      });
    }
    logger.error('[ProtectedBAdminController.getProtectedBSettings] Error:', error);
    return res.status(500).json({ message: 'Error fetching Protected B settings' });
  }
};

const isValidPoliciesPayload = (policies) => policies != null && typeof policies === 'object';

/** The caveat flag is optional; when sent it must be a boolean so a bad value never writes. */
const isValidCaveatFlag = (value) => value === undefined || typeof value === 'boolean';

const updateProtectedBSettings = async (req, res) => {
  try {
    if (
      !isValidPoliciesPayload(req.body?.policies) ||
      !isValidCaveatFlag(req.body.cabinetConfidenceCaveatEnabled)
    ) {
      return res.status(400).json({ message: 'Invalid Protected B settings payload' });
    }

    const existing = await getClassificationPoliciesConfig();
    // Validate deployment classifications before writing, including existing known grants.
    const [availableModels, availableTools] = await Promise.all([
      getProtectedBSelectableModels(req, {
        policies: req.body.policies,
        existingPolicies: existing.policies,
      }),
      getProtectedBSelectableTools(req),
    ]);
    const updated = await upsertClassificationPoliciesConfig({
      policies: req.body?.policies,
      cabinetConfidenceCaveatEnabled: req.body.cabinetConfidenceCaveatEnabled,
      updatedBy: req.user?._id,
    });

    const updatedByMetadata = await getUpdatedByMetadata(updated.updatedBy);

    return res.status(200).json({
      policies: updated.policies,
      cabinetConfidenceCaveatEnabled: updated.cabinetConfidenceCaveatEnabled === true,
      updatedAt: updated.updatedAt,
      updatedBy: updated.updatedBy,
      ...updatedByMetadata,
      availableModels,
      availableTools,
    });
  } catch (error) {
    if (error instanceof NovaModelClassificationError) {
      return res.status(400).json({
        error_code: 'MODEL_CLASSIFICATION_NOT_SUPPORTED',
        message:
          'A model is not supported for this classification / Un modèle ne prend pas en charge cette classification',
      });
    }
    if (error instanceof NovaModelCatalogueError) {
      return res.status(error.status).json({
        error_code: 'NOVA_MODEL_CATALOGUE_UNAVAILABLE',
        message: 'Unable to load configured models / Impossible de charger les modèles configurés',
      });
    }
    logger.error('[ProtectedBAdminController.updateProtectedBSettings] Error:', error);
    return res.status(500).json({ message: 'Error updating Protected B settings' });
  }
};

const INVALID_CONTENT_SAFETY_THRESHOLDS = {
  error_code: 'INVALID_CONTENT_SAFETY_THRESHOLDS',
  message:
    'Content Safety thresholds must set a filter strength from 1 to 7 for every category in both classifications / Les seuils de Sécurité du contenu doivent définir une intensité de filtrage de 1 à 7 pour chaque catégorie des deux classifications',
};

const CONTENT_SAFETY_THRESHOLDS_CONFLICT_RESPONSE = {
  error_code: CONTENT_SAFETY_THRESHOLDS_CONFLICT,
  message:
    'Another administrator changed the Content Safety thresholds. Reload them and try again. / Un autre administrateur a modifié les seuils de Sécurité du contenu. Rechargez-les et réessayez.',
};

const buildContentSafetyThresholdsResponse = async (config) => ({
  thresholds: config.thresholds,
  updatedAt: config.updatedAt,
  updatedBy: config.updatedBy,
  ...(await getUpdatedByMetadata(config.updatedBy)),
});

const getContentSafetyThresholds = async (_req, res) => {
  try {
    const config = await getContentSafetyThresholdsConfig();
    return res.status(200).json(await buildContentSafetyThresholdsResponse(config));
  } catch (error) {
    logger.error('[ProtectedBAdminController.getContentSafetyThresholds] Error:', error);
    return res.status(500).json({
      message:
        'Error fetching Content Safety thresholds / Erreur lors du chargement des seuils de Sécurité du contenu',
    });
  }
};

/** Records old and new values; thresholds are policy settings, never user content or secrets. */
const auditContentSafetyThresholdsChange = (req, previous, next) => {
  const changes = getContentSafetyThresholdChanges(previous, next);
  try {
    trackAuditEvent(req, {
      eventName: 'audit.admin.content_safety_thresholds_changed',
      category: 'admin',
      outcome: 'success',
      metadata: {
        action: 'content_safety_thresholds_update',
        // Normalized: unsaved cells read as `medium`, which is what Nova enforced before this save.
        previousThresholds: previous,
        thresholds: next,
        changedCells: changes.map(
          ({ classification, category }) => `${classification}.${category}`,
        ),
        loosened: changes.some(isContentSafetyThresholdLoosened),
      },
    });
  } catch (auditError) {
    logger.error(
      '[ProtectedBAdminController.updateContentSafetyThresholds] Failed to record audit event',
      auditError,
    );
  }
};

const updateContentSafetyThresholds = async (req, res) => {
  const parsed = adminUpdateContentSafetyThresholdsRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json(INVALID_CONTENT_SAFETY_THRESHOLDS);
  }

  const { thresholds, expectedUpdatedAt } = parsed.data;
  try {
    const previous = await getContentSafetyThresholdsConfig();
    // Fail fast on a stale page; the conditional write below also guards the race window.
    if (previous.updatedAt !== expectedUpdatedAt) {
      return res.status(409).json(CONTENT_SAFETY_THRESHOLDS_CONFLICT_RESPONSE);
    }
    const updated = await upsertContentSafetyThresholdsConfig({
      thresholds,
      updatedBy: req.user?._id,
      expectedUpdatedAt,
    });
    auditContentSafetyThresholdsChange(req, previous.thresholds, updated.thresholds);
    return res.status(200).json(await buildContentSafetyThresholdsResponse(updated));
  } catch (error) {
    if (error instanceof ContentSafetyThresholdsConflictError) {
      return res.status(409).json(CONTENT_SAFETY_THRESHOLDS_CONFLICT_RESPONSE);
    }
    logger.error('[ProtectedBAdminController.updateContentSafetyThresholds] Error:', error);
    return res.status(500).json({
      message:
        'Error updating Content Safety thresholds / Erreur lors de la mise à jour des seuils de Sécurité du contenu',
    });
  }
};

const INVALID_JAILBREAK_POLICY = {
  error_code: 'INVALID_JAILBREAK_POLICY',
  message:
    'The jailbreak policy must set standard or strict for both classifications / La politique de détection du débridage doit définir standard ou stricte pour les deux classifications',
};

const JAILBREAK_POLICY_CONFLICT_RESPONSE = {
  error_code: JAILBREAK_POLICY_CONFLICT,
  message:
    'Another administrator changed the jailbreak policy. Reload it and try again. / Un autre administrateur a modifié la politique de détection du débridage. Rechargez-la et réessayez.',
};

const buildJailbreakPolicyResponse = async (config) => ({
  policy: config.policy,
  updatedAt: config.updatedAt,
  updatedBy: config.updatedBy,
  ...(await getUpdatedByMetadata(config.updatedBy)),
});

const getJailbreakPolicy = async (_req, res) => {
  try {
    const config = await getJailbreakPolicyConfig();
    return res.status(200).json(await buildJailbreakPolicyResponse(config));
  } catch (error) {
    logger.error('[ProtectedBAdminController.getJailbreakPolicy] Error:', error);
    return res.status(500).json({
      message:
        'Error fetching the jailbreak policy / Erreur lors du chargement de la politique de détection du débridage',
    });
  }
};

/** Records old and new levels; the policy is a setting, never user content or a secret. */
const auditJailbreakPolicyChange = (req, previous, next) => {
  const changes = getJailbreakPolicyChanges(previous, next);
  try {
    trackAuditEvent(req, {
      eventName: 'audit.admin.jailbreak_policy_changed',
      category: 'admin',
      outcome: 'success',
      metadata: {
        action: 'jailbreak_policy_update',
        // Normalized: an unsaved classification reads as `standard`, what Nova enforced before.
        previousPolicy: previous,
        policy: next,
        changedClassifications: changes.map(({ classification }) => classification),
        loosened: changes.some(isJailbreakPolicyLoosened),
      },
    });
  } catch (auditError) {
    logger.error(
      '[ProtectedBAdminController.updateJailbreakPolicy] Failed to record audit event',
      auditError,
    );
  }
};

const updateJailbreakPolicy = async (req, res) => {
  const parsed = adminUpdateJailbreakPolicyRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json(INVALID_JAILBREAK_POLICY);
  }

  const { policy, expectedUpdatedAt } = parsed.data;
  try {
    const previous = await getJailbreakPolicyConfig();
    // Fail fast on a stale page; the conditional write below also guards the race window.
    if (previous.updatedAt !== expectedUpdatedAt) {
      return res.status(409).json(JAILBREAK_POLICY_CONFLICT_RESPONSE);
    }
    const updated = await upsertJailbreakPolicyConfig({
      policy,
      updatedBy: req.user?._id,
      expectedUpdatedAt,
    });
    auditJailbreakPolicyChange(req, previous.policy, updated.policy);
    return res.status(200).json(await buildJailbreakPolicyResponse(updated));
  } catch (error) {
    if (error instanceof JailbreakPolicyConflictError) {
      return res.status(409).json(JAILBREAK_POLICY_CONFLICT_RESPONSE);
    }
    logger.error('[ProtectedBAdminController.updateJailbreakPolicy] Error:', error);
    return res.status(500).json({
      message:
        'Error updating the jailbreak policy / Erreur lors de la mise à jour de la politique de détection du débridage',
    });
  }
};

const INVALID_GUARDRAILS_ENABLEMENT = {
  error_code: 'INVALID_GUARDRAILS_ENABLEMENT',
  message:
    'Guardrail screening must be set on (true) or off (false) for both classifications / Le filtrage des garde-fous doit être activé (true) ou désactivé (false) pour les deux classifications',
};

const GUARDRAILS_ENABLEMENT_CONFLICT_RESPONSE = {
  error_code: GUARDRAILS_ENABLEMENT_CONFLICT,
  message:
    'Another administrator changed guardrail screening. Reload it and try again. / Un autre administrateur a modifié le filtrage des garde-fous. Rechargez-le et réessayez.',
};

const buildGuardrailsEnablementResponse = async (config) => ({
  enabled: config.enabled,
  updatedAt: config.updatedAt,
  updatedBy: config.updatedBy,
  ...(await getUpdatedByMetadata(config.updatedBy)),
});

const getGuardrailsEnablement = async (_req, res) => {
  try {
    const config = await getGuardrailsEnablementConfig();
    return res.status(200).json(await buildGuardrailsEnablementResponse(config));
  } catch (error) {
    logger.error('[ProtectedBAdminController.getGuardrailsEnablement] Error:', error);
    return res.status(500).json({
      message:
        'Error fetching guardrail screening / Erreur lors du chargement du filtrage des garde-fous',
    });
  }
};

/** Records only the switch states; never user content, prompts or secrets. */
const auditGuardrailsEnablementChange = (req, previous, next) => {
  const changes = getGuardrailsEnablementChanges(previous, next);
  try {
    trackAuditEvent(req, {
      eventName: 'audit.admin.guardrails_enablement_changed',
      category: 'admin',
      outcome: 'success',
      metadata: {
        action: 'guardrails_enablement_update',
        // Normalized: an unsaved classification reads as on, what Nova enforced before this save.
        previousEnabled: previous,
        enabled: next,
        changedClassifications: changes.map(({ classification }) => classification),
        disabled: changes.some(isGuardrailsEnablementDisabled),
      },
    });
  } catch (auditError) {
    logger.error(
      '[ProtectedBAdminController.updateGuardrailsEnablement] Failed to record audit event',
      auditError,
    );
  }
};

const updateGuardrailsEnablement = async (req, res) => {
  const parsed = adminUpdateGuardrailsEnablementRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json(INVALID_GUARDRAILS_ENABLEMENT);
  }

  const { enabled, expectedUpdatedAt } = parsed.data;
  try {
    const previous = await getGuardrailsEnablementConfig();
    // Fail fast on a stale page; the conditional write below also guards the race window.
    if (previous.updatedAt !== expectedUpdatedAt) {
      return res.status(409).json(GUARDRAILS_ENABLEMENT_CONFLICT_RESPONSE);
    }
    const updated = await upsertGuardrailsEnablementConfig({
      enabled,
      updatedBy: req.user?._id,
      expectedUpdatedAt,
    });
    auditGuardrailsEnablementChange(req, previous.enabled, updated.enabled);
    return res.status(200).json(await buildGuardrailsEnablementResponse(updated));
  } catch (error) {
    if (error instanceof GuardrailsEnablementConflictError) {
      return res.status(409).json(GUARDRAILS_ENABLEMENT_CONFLICT_RESPONSE);
    }
    logger.error('[ProtectedBAdminController.updateGuardrailsEnablement] Error:', error);
    return res.status(500).json({
      message:
        'Error updating guardrail screening / Erreur lors de la mise à jour du filtrage des garde-fous',
    });
  }
};

const INVALID_GUARDRAIL_REVIEWER_MODELS = {
  error_code: 'INVALID_GUARDRAIL_REVIEWER_MODELS',
  message:
    'Guardrail reviewer models must set a model identifier or none (null) for both classifications / Les modèles de révision des garde-fous doivent définir un identifiant de modèle ou aucun (null) pour les deux classifications',
};

const GUARDRAIL_REVIEWER_MODELS_CONFLICT_RESPONSE = {
  error_code: GUARDRAIL_REVIEWER_MODELS_CONFLICT,
  message:
    'Another administrator changed the guardrail reviewer models. Reload them and try again. / Un autre administrateur a modifié les modèles de révision des garde-fous. Rechargez-les et réessayez.',
};

const GUARDRAIL_REVIEWER_CATALOGUE_UNAVAILABLE = {
  error_code: NOVA_MODEL_CATALOGUE_UNAVAILABLE,
  message:
    'Unable to verify the selected models against configured models. You can still change a choice to None while keeping a model that is already saved, or try again later. / Impossible de vérifier les modèles choisis par rapport aux modèles configurés. Vous pouvez quand même remplacer un choix par Aucun tout en conservant un modèle déjà enregistré, ou réessayer plus tard.',
};

const GUARDRAIL_REVIEWER_OPTIONS_UNAVAILABLE_MESSAGE =
  'Unable to load the models Nova accepts as reviewers. You can still change a choice to None while keeping a model that is already saved. / Impossible de charger les modèles que Nova accepte comme modèles de révision. Vous pouvez quand même remplacer un choix par Aucun tout en conservant un modèle déjà enregistré.';

const GUARDRAIL_REVIEWER_MODEL_NOT_ELIGIBLE_MESSAGE =
  'A selected model is not one Nova currently accepts as a reviewer for its classification / Un modèle choisi n’est pas un modèle que Nova accepte actuellement comme modèle de révision pour sa classification';

const EMPTY_REVIEWER_OPTIONS = Object.freeze({ unclassified: [], protected_b: [] });

/**
 * Relays Nova's own non-success status (403, 429, 5xx...) so the admin sees why eligibility is
 * unknown. A transport or contract failure, or a status that is not an HTTP error, reads as 502.
 * Nova refusing the Admin Center's proxy identity (401) is relayed as 403: the browser treats a
 * 401 from this API as the admin's own session expiring and would refresh it and retry, or bounce
 * to the sign-in page, for a failure that is between the two services. Only the status crosses
 * this boundary; Nova's response body is never forwarded.
 */
const getCatalogueErrorStatus = (error) => {
  if (error.status === 401) {
    return 403;
  }
  return Number.isInteger(error.status) && error.status >= 400 && error.status <= 599
    ? error.status
    : 502;
};

const buildGuardrailReviewerModelsSaved = async (config) => ({
  models: config.models,
  updatedAt: config.updatedAt,
  updatedBy: config.updatedBy,
  ...(await getUpdatedByMetadata(config.updatedBy)),
});

const buildGuardrailReviewerModelsResponse = async (config, { options, catalogueAvailable }) => ({
  models: config.models,
  options,
  catalogueAvailable,
  updatedAt: config.updatedAt,
  updatedBy: config.updatedBy,
  ...(await getUpdatedByMetadata(config.updatedBy)),
});

/**
 * When Nova cannot report eligibility the read fails with Nova's status, but still returns the
 * locally saved choices and version (never Nova data) so an admin can clear them during an outage.
 */
const getGuardrailReviewerModels = async (req, res) => {
  try {
    const [config, options] = await Promise.all([
      getGuardrailReviewerModelsConfig(),
      getGuardrailReviewerModelOptions(req).catch((error) => {
        if (error instanceof NovaModelCatalogueError) {
          return error;
        }
        throw error;
      }),
    ]);
    if (options instanceof NovaModelCatalogueError) {
      return res.status(getCatalogueErrorStatus(options)).json({
        error_code: NOVA_MODEL_CATALOGUE_UNAVAILABLE,
        message: GUARDRAIL_REVIEWER_OPTIONS_UNAVAILABLE_MESSAGE,
        saved: await buildGuardrailReviewerModelsSaved(config),
      });
    }
    return res
      .status(200)
      .json(
        await buildGuardrailReviewerModelsResponse(config, { options, catalogueAvailable: true }),
      );
  } catch (error) {
    logger.error('[ProtectedBAdminController.getGuardrailReviewerModels] Error:', error);
    return res.status(500).json({
      message:
        'Error fetching guardrail reviewer models / Erreur lors du chargement des modèles de révision des garde-fous',
    });
  }
};

/** Records only catalogue model identifiers per classification; never content or secrets. */
const auditGuardrailReviewerModelsChange = (req, previous, next) => {
  const changes = getGuardrailReviewerModelChanges(previous, next);
  try {
    trackAuditEvent(req, {
      eventName: 'audit.admin.guardrail_reviewer_models_changed',
      category: 'admin',
      outcome: 'success',
      metadata: {
        action: 'guardrail_reviewer_models_update',
        // Normalized: an unsaved classification reads as `null` (no reviewer; block kept).
        previousModels: previous,
        models: next,
        changedClassifications: changes.map(({ classification }) => classification),
      },
    });
  } catch (auditError) {
    logger.error(
      '[ProtectedBAdminController.updateGuardrailReviewerModels] Failed to record audit event',
      auditError,
    );
  }
};

/**
 * Every non-null choice is checked server-side against its own classification's current options,
 * including a choice the admin did not change, so a model that became ineligible is never
 * re-saved. A save of None for both classifications (keep every block) never contacts Nova.
 * When Nova cannot report eligibility, a save that only removes choices (each remaining non-null
 * choice is exactly the already-saved ID, under the same optimistic concurrency) is still accepted
 * so a reviewer can be withdrawn during an outage; any new non-null choice fails closed with Nova's
 * status. Both unverified saves report `catalogueAvailable: false` because eligibility was not read.
 */
/** True when `next` clears at least one saved choice and keeps every other choice unchanged. */
const isGuardrailReviewerRemovalOnly = (previous, next) => {
  const changes = getGuardrailReviewerModelChanges(previous, next);
  return changes.length > 0 && changes.every(({ classification }) => next[classification] == null);
};

const updateGuardrailReviewerModels = async (req, res) => {
  const parsed = adminUpdateGuardrailReviewerModelsRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json(INVALID_GUARDRAIL_REVIEWER_MODELS);
  }

  const { models, expectedUpdatedAt } = parsed.data;
  try {
    const previous = await getGuardrailReviewerModelsConfig();
    // Fail fast on a stale page; the conditional write below also guards the race window.
    if (previous.updatedAt !== expectedUpdatedAt) {
      return res.status(409).json(GUARDRAIL_REVIEWER_MODELS_CONFLICT_RESPONSE);
    }
    const hasChoice = guardrailReviewerModelClassifications.some(
      (classification) => models[classification] != null,
    );
    let eligibility = { options: EMPTY_REVIEWER_OPTIONS, catalogueAvailable: false };
    if (hasChoice) {
      try {
        eligibility = {
          options: await getGuardrailReviewerModelOptions(req),
          catalogueAvailable: true,
        };
      } catch (error) {
        if (!(error instanceof NovaModelCatalogueError)) {
          throw error;
        }
        // Without eligibility, only withdrawing a saved reviewer is safe: it can only keep more
        // blocks. Anything else (a new or changed ID, or no change at all) fails closed with
        // Nova's own status; nothing is written.
        if (!isGuardrailReviewerRemovalOnly(previous.models, models)) {
          return res
            .status(getCatalogueErrorStatus(error))
            .json(GUARDRAIL_REVIEWER_CATALOGUE_UNAVAILABLE);
        }
      }
    }
    if (eligibility.catalogueAvailable) {
      const ineligible = getIneligibleGuardrailReviewerClassifications(models, eligibility.options);
      if (ineligible.length > 0) {
        return res.status(400).json({
          error_code: GUARDRAIL_REVIEWER_MODEL_NOT_ELIGIBLE,
          message: GUARDRAIL_REVIEWER_MODEL_NOT_ELIGIBLE_MESSAGE,
          classifications: ineligible,
        });
      }
    }
    const updated = await upsertGuardrailReviewerModelsConfig({
      models,
      updatedBy: req.user?._id,
      expectedUpdatedAt,
    });
    auditGuardrailReviewerModelsChange(req, previous.models, updated.models);
    return res.status(200).json(await buildGuardrailReviewerModelsResponse(updated, eligibility));
  } catch (error) {
    if (error instanceof GuardrailReviewerModelsConflictError) {
      return res.status(409).json(GUARDRAIL_REVIEWER_MODELS_CONFLICT_RESPONSE);
    }
    logger.error('[ProtectedBAdminController.updateGuardrailReviewerModels] Error:', error);
    return res.status(500).json({
      message:
        'Error updating guardrail reviewer models / Erreur lors de la mise à jour des modèles de révision des garde-fous',
    });
  }
};

module.exports = {
  getGuardrailReviewerModels,
  updateGuardrailReviewerModels,
  getGuardrailsEnablement,
  updateGuardrailsEnablement,
  getJailbreakPolicy,
  updateJailbreakPolicy,
  getContentSafetyThresholds,
  getProtectedBSettings,
  updateContentSafetyThresholds,
  updateProtectedBSettings,
};
