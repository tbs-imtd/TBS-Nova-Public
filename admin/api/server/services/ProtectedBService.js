const {
  CacheKeys,
  Tools,
  AgentCapabilities,
  EModelEndpoint,
  actionDelimiter,
  classificationExemptToolIds,
  jailbreakPolicySchema,
  normalizeJailbreakPolicy,
  guardrailsEnabledByClassificationSchema,
  normalizeGuardrailsEnabledByClassification,
  guardrailReviewerModelsSchema,
  normalizeGuardrailReviewerModels,
  guardrailReviewerModelClassifications,
  contentSafetyThresholdsSchema,
  normalizeContentSafetyThresholds,
} = require('librechat-data-provider');
const { getLogStores } = require('~/cache');
const ProtectedBConfig = require('~/models/ProtectedBConfig');
const {
  getConfiguredNovaModels,
  getNovaGuardrailReviewerOptions,
} = require('~/server/services/NovaModelCatalogueService');
const { getAppConfig, getCachedTools } = require('~/server/services/Config');

const SETTINGS_CACHE_KEY = 'protected_b_settings';
const DEFAULT_AGENT_ID = 'agent_NOVA_PROTECTED_B_v1_2026';
const ALLOWED_CLASSIFICATIONS = new Set(['unclassified', 'protected_b']);
const CLASSIFICATION_VALUES = ['protected_b', 'unclassified'];

const getConfigStore = () => getLogStores(CacheKeys.CONFIG_STORE);
const getAppConfigStore = () => getLogStores(CacheKeys.APP_CONFIG);

const normalizeToolList = (tools) => {
  if (!Array.isArray(tools)) {
    return [];
  }

  return [...new Set(tools.filter((tool) => typeof tool === 'string'))];
};

const normalizeAllowedModels = (allowedModels) => {
  const source =
    allowedModels instanceof Map ? Object.fromEntries(allowedModels) : (allowedModels ?? null);
  if (!source || typeof source !== 'object') {
    return {};
  }

  return Object.entries(source).reduce((acc, [endpoint, models]) => {
    if (!Array.isArray(models)) {
      return acc;
    }

    const normalizedModels = [...new Set(models.filter((model) => typeof model === 'string'))];
    acc[endpoint] = normalizedModels;
    return acc;
  }, {});
};

const normalizePolicy = (policy, classification) => {
  const hasDefaultAgentId =
    typeof policy?.defaultAgentId === 'string' && policy.defaultAgentId.trim() !== '';
  let normalizedDefaultAgentId = null;

  if (classification === 'protected_b') {
    normalizedDefaultAgentId = hasDefaultAgentId ? policy.defaultAgentId : DEFAULT_AGENT_ID;
  } else if (hasDefaultAgentId) {
    normalizedDefaultAgentId = policy.defaultAgentId;
  }

  return {
    enabled: classification === 'unclassified' ? true : policy?.enabled === true,
    allowedModels: normalizeAllowedModels(policy?.allowedModels),
    allowedTools: normalizeToolList(policy?.allowedTools).filter(
      (tool) => classification !== 'protected_b' || tool !== Tools.web_search,
    ),
    allowActions: policy?.allowActions === true,
    defaultAgentId: normalizedDefaultAgentId,
  };
};

const normalizePolicies = (policies = {}) =>
  CLASSIFICATION_VALUES.reduce((acc, classification) => {
    acc[classification] = normalizePolicy(policies?.[classification], classification);
    return acc;
  }, {});

const formatProtectedBConfig = (doc) => {
  const legacyProtectedBPolicy = {
    enabled: doc?.enabled,
    allowedModels: doc?.allowedModels,
    allowedTools: doc?.allowedTools,
    allowActions: doc?.allowActions,
    defaultAgentId: doc?.defaultAgentId,
  };
  const storedPolicies =
    doc?.policies instanceof Map ? Object.fromEntries(doc.policies) : (doc?.policies ?? {});

  const policies = normalizePolicies({
    ...storedPolicies,
    protected_b: {
      ...legacyProtectedBPolicy,
      ...(storedPolicies?.protected_b ?? {}),
    },
  });

  return {
    policies,
    cabinetConfidenceCaveatEnabled: doc?.cabinetConfidenceCaveatEnabled === true,
    updatedAt: doc?.updatedAt?.toISOString?.() ?? null,
    updatedBy: doc?.updatedBy ? String(doc.updatedBy) : null,
  };
};

const getClassificationPolicy = (config, classification = 'unclassified') =>
  normalizePolicy(config?.policies?.[classification], classification);

const isProtectedBDefaultAgentId = (config, agentId) =>
  typeof agentId === 'string' &&
  agentId !== '' &&
  agentId === getClassificationPolicy(config, 'protected_b').defaultAgentId;

const isClassificationActionsAllowed = (config, classification = 'unclassified') =>
  getClassificationPolicy(config, classification).allowActions === true;

const invalidateProtectedBCache = async () => {
  const configStore = getConfigStore();
  const appConfigStore = getAppConfigStore();

  await Promise.allSettled([
    configStore.delete(SETTINGS_CACHE_KEY),
    configStore.delete(CacheKeys.STARTUP_CONFIG),
    typeof appConfigStore.clear === 'function' ? appConfigStore.clear() : Promise.resolve(false),
  ]);
};

const getClassificationPoliciesConfig = async () => {
  const doc = await ProtectedBConfig.findOne({ singletonKey: 'default' }).lean();
  return formatProtectedBConfig(doc);
};

const getProtectedBConfig = async () =>
  getClassificationPolicy(await getClassificationPoliciesConfig(), 'protected_b');

/** Omitting `cabinetConfidenceCaveatEnabled` (or passing a non-boolean) preserves the stored value. */
const upsertClassificationPoliciesConfig = async ({
  policies,
  updatedBy,
  cabinetConfidenceCaveatEnabled,
}) => {
  const normalizedPolicies = normalizePolicies(policies);
  const updated = await ProtectedBConfig.findOneAndUpdate(
    { singletonKey: 'default' },
    {
      $set: {
        policies: normalizedPolicies,
        updatedBy,
        ...(typeof cabinetConfidenceCaveatEnabled === 'boolean'
          ? { cabinetConfidenceCaveatEnabled }
          : {}),
      },
      $setOnInsert: {
        singletonKey: 'default',
      },
    },
    {
      new: true,
      upsert: true,
      runValidators: true,
    },
  ).lean();

  await invalidateProtectedBCache();
  return formatProtectedBConfig(updated);
};

const upsertProtectedBConfig = async ({
  enabled,
  allowedModels,
  allowedTools,
  defaultAgentId,
  updatedBy,
}) => {
  const existing = await getClassificationPoliciesConfig();
  return upsertClassificationPoliciesConfig({
    policies: {
      ...existing.policies,
      protected_b: {
        ...existing.policies?.protected_b,
        enabled,
        allowedModels,
        allowedTools,
        defaultAgentId,
      },
    },
    updatedBy,
  });
};

const CONTENT_SAFETY_THRESHOLD_FIELDS =
  'contentSafetyThresholds contentSafetyThresholdsUpdatedAt contentSafetyThresholdsUpdatedBy';

const formatContentSafetyThresholdsConfig = (doc) => ({
  thresholds: normalizeContentSafetyThresholds(doc?.contentSafetyThresholds),
  updatedAt: doc?.contentSafetyThresholdsUpdatedAt?.toISOString?.() ?? null,
  updatedBy: doc?.contentSafetyThresholdsUpdatedBy
    ? String(doc.contentSafetyThresholdsUpdatedBy)
    : null,
});

const getContentSafetyThresholdsConfig = async () => {
  const doc = await ProtectedBConfig.findOne({ singletonKey: 'default' })
    .select(CONTENT_SAFETY_THRESHOLD_FIELDS)
    .lean();
  return formatContentSafetyThresholdsConfig(doc);
};

class ContentSafetyThresholdsConflictError extends Error {
  constructor() {
    super('Content Safety thresholds changed since they were loaded');
    this.name = 'ContentSafetyThresholdsConflictError';
  }
}

/**
 * Writes only the Content Safety thresholds and their own attribution, so classification
 * policies, the caveat flag and the policies' `updatedAt`/`updatedBy` are never touched.
 * The write is conditional on `expectedUpdatedAt` (the version the admin loaded, `null` before
 * the first save) and throws `ContentSafetyThresholdsConflictError` when another write landed
 * first. Throws a ZodError for anything outside the shared contract.
 */
const upsertContentSafetyThresholdsConfig = async ({
  thresholds,
  updatedBy,
  expectedUpdatedAt,
}) => {
  const validated = contentSafetyThresholdsSchema.parse(thresholds);
  const expectedDate = expectedUpdatedAt == null ? null : new Date(expectedUpdatedAt);
  if (expectedDate != null && Number.isNaN(expectedDate.getTime())) {
    throw new ContentSafetyThresholdsConflictError();
  }

  let updated;
  try {
    updated = await ProtectedBConfig.findOneAndUpdate(
      // `null` also matches a singleton that predates the field.
      { singletonKey: 'default', contentSafetyThresholdsUpdatedAt: expectedDate },
      {
        $set: {
          contentSafetyThresholds: validated,
          contentSafetyThresholdsUpdatedAt: new Date(),
          contentSafetyThresholdsUpdatedBy: updatedBy,
        },
        $setOnInsert: {
          singletonKey: 'default',
        },
      },
      {
        new: true,
        // Only a first-ever save may create the singleton; a stale version never does.
        upsert: expectedDate == null,
        runValidators: true,
        timestamps: false,
      },
    )
      .select(CONTENT_SAFETY_THRESHOLD_FIELDS)
      .lean();
  } catch (error) {
    // A first-ever save racing a newer save: the upsert hits the unique singleton key.
    if (error?.code === 11000) {
      throw new ContentSafetyThresholdsConflictError();
    }
    throw error;
  }

  if (!updated) {
    throw new ContentSafetyThresholdsConflictError();
  }
  return formatContentSafetyThresholdsConfig(updated);
};

const JAILBREAK_POLICY_FIELDS = 'jailbreakPolicy jailbreakPolicyUpdatedAt jailbreakPolicyUpdatedBy';

const formatJailbreakPolicyConfig = (doc) => ({
  policy: normalizeJailbreakPolicy(doc?.jailbreakPolicy),
  updatedAt: doc?.jailbreakPolicyUpdatedAt?.toISOString?.() ?? null,
  updatedBy: doc?.jailbreakPolicyUpdatedBy ? String(doc.jailbreakPolicyUpdatedBy) : null,
});

const getJailbreakPolicyConfig = async () => {
  const doc = await ProtectedBConfig.findOne({ singletonKey: 'default' })
    .select(JAILBREAK_POLICY_FIELDS)
    .lean();
  return formatJailbreakPolicyConfig(doc);
};

class JailbreakPolicyConflictError extends Error {
  constructor() {
    super('Jailbreak policy changed since it was loaded');
    this.name = 'JailbreakPolicyConflictError';
  }
}

/**
 * Writes only the jailbreak policy and its own attribution, so classification policies, the
 * Content Safety thresholds and every other attribution are never touched. Conditional on
 * `expectedUpdatedAt` (the version the admin loaded, `null` before the first save); throws
 * `JailbreakPolicyConflictError` when another write landed first and a ZodError for anything
 * outside the shared contract.
 */
const upsertJailbreakPolicyConfig = async ({ policy, updatedBy, expectedUpdatedAt }) => {
  const validated = jailbreakPolicySchema.parse(policy);
  const expectedDate = expectedUpdatedAt == null ? null : new Date(expectedUpdatedAt);
  if (expectedDate != null && Number.isNaN(expectedDate.getTime())) {
    throw new JailbreakPolicyConflictError();
  }

  let updated;
  try {
    updated = await ProtectedBConfig.findOneAndUpdate(
      // `null` also matches a singleton that predates the field.
      { singletonKey: 'default', jailbreakPolicyUpdatedAt: expectedDate },
      {
        $set: {
          jailbreakPolicy: validated,
          jailbreakPolicyUpdatedAt: new Date(),
          jailbreakPolicyUpdatedBy: updatedBy,
        },
        $setOnInsert: {
          singletonKey: 'default',
        },
      },
      {
        new: true,
        // Only a first-ever save may create the singleton; a stale version never does.
        upsert: expectedDate == null,
        runValidators: true,
        timestamps: false,
      },
    )
      .select(JAILBREAK_POLICY_FIELDS)
      .lean();
  } catch (error) {
    // A first-ever save racing a newer save: the upsert hits the unique singleton key.
    if (error?.code === 11000) {
      throw new JailbreakPolicyConflictError();
    }
    throw error;
  }

  if (!updated) {
    throw new JailbreakPolicyConflictError();
  }
  return formatJailbreakPolicyConfig(updated);
};

const GUARDRAILS_ENABLEMENT_FIELDS =
  'guardrailsEnabledByClassification guardrailsEnabledByClassificationUpdatedAt guardrailsEnabledByClassificationUpdatedBy';

const formatGuardrailsEnablementConfig = (doc) => ({
  enabled: normalizeGuardrailsEnabledByClassification(doc?.guardrailsEnabledByClassification),
  updatedAt: doc?.guardrailsEnabledByClassificationUpdatedAt?.toISOString?.() ?? null,
  updatedBy: doc?.guardrailsEnabledByClassificationUpdatedBy
    ? String(doc.guardrailsEnabledByClassificationUpdatedBy)
    : null,
});

const getGuardrailsEnablementConfig = async () => {
  const doc = await ProtectedBConfig.findOne({ singletonKey: 'default' })
    .select(GUARDRAILS_ENABLEMENT_FIELDS)
    .lean();
  return formatGuardrailsEnablementConfig(doc);
};

class GuardrailsEnablementConflictError extends Error {
  constructor() {
    super('Guardrail screening switches changed since they were loaded');
    this.name = 'GuardrailsEnablementConflictError';
  }
}

/**
 * Writes only the screening switches and their own attribution, so the Content Safety
 * thresholds, jailbreak policy, classification policies and every other attribution are kept
 * as saved. Conditional on `expectedUpdatedAt` (the version the admin loaded, `null` before the
 * first save); throws `GuardrailsEnablementConflictError` when another write landed first and a
 * ZodError for anything other than two strict booleans.
 */
const upsertGuardrailsEnablementConfig = async ({ enabled, updatedBy, expectedUpdatedAt }) => {
  const validated = guardrailsEnabledByClassificationSchema.parse(enabled);
  const expectedDate = expectedUpdatedAt == null ? null : new Date(expectedUpdatedAt);
  if (expectedDate != null && Number.isNaN(expectedDate.getTime())) {
    throw new GuardrailsEnablementConflictError();
  }

  let updated;
  try {
    updated = await ProtectedBConfig.findOneAndUpdate(
      // `null` also matches a singleton that predates the field.
      { singletonKey: 'default', guardrailsEnabledByClassificationUpdatedAt: expectedDate },
      {
        $set: {
          guardrailsEnabledByClassification: validated,
          guardrailsEnabledByClassificationUpdatedAt: new Date(),
          guardrailsEnabledByClassificationUpdatedBy: updatedBy,
        },
        $setOnInsert: {
          singletonKey: 'default',
        },
      },
      {
        new: true,
        // Only a first-ever save may create the singleton; a stale version never does.
        upsert: expectedDate == null,
        runValidators: true,
        timestamps: false,
      },
    )
      .select(GUARDRAILS_ENABLEMENT_FIELDS)
      .lean();
  } catch (error) {
    // A first-ever save racing a newer save: the upsert hits the unique singleton key.
    if (error?.code === 11000) {
      throw new GuardrailsEnablementConflictError();
    }
    throw error;
  }

  if (!updated) {
    throw new GuardrailsEnablementConflictError();
  }
  return formatGuardrailsEnablementConfig(updated);
};

const GUARDRAIL_REVIEWER_MODEL_FIELDS =
  'guardrailReviewerModels guardrailReviewerModelsUpdatedAt guardrailReviewerModelsUpdatedBy';

const formatGuardrailReviewerModelsConfig = (doc) => ({
  models: normalizeGuardrailReviewerModels(doc?.guardrailReviewerModels),
  updatedAt: doc?.guardrailReviewerModelsUpdatedAt?.toISOString?.() ?? null,
  updatedBy: doc?.guardrailReviewerModelsUpdatedBy
    ? String(doc.guardrailReviewerModelsUpdatedBy)
    : null,
});

const getGuardrailReviewerModelsConfig = async () => {
  const doc = await ProtectedBConfig.findOne({ singletonKey: 'default' })
    .select(GUARDRAIL_REVIEWER_MODEL_FIELDS)
    .lean();
  return formatGuardrailReviewerModelsConfig(doc);
};

class GuardrailReviewerModelsConflictError extends Error {
  constructor() {
    super('Guardrail reviewer models changed since they were loaded');
    this.name = 'GuardrailReviewerModelsConflictError';
  }
}

/**
 * Models eligible to review a guardrail block, per classification, exactly as Nova's runtime
 * reviewer check decides them (see `getNovaGuardrailReviewerOptions`). The Admin Center lists and
 * accepts only these, so a saved choice is one Nova will run. Throws `NovaModelCatalogueError`
 * when Nova cannot say.
 */
const getGuardrailReviewerModelOptions = (req) => getNovaGuardrailReviewerOptions(req);

/** Classifications whose non-null choice is absent from that same classification's options. */
const getIneligibleGuardrailReviewerClassifications = (models, options) =>
  guardrailReviewerModelClassifications.filter((classification) => {
    const modelId = models[classification];
    return (
      modelId != null && !(options[classification] ?? []).some((option) => option.id === modelId)
    );
  });

/**
 * Writes only the reviewer models and their own attribution, so every other guardrail setting,
 * classification policy and attribution is kept as saved. Callers must check eligibility first.
 * Conditional on `expectedUpdatedAt` (the version the admin loaded, `null` before the first save);
 * throws `GuardrailReviewerModelsConflictError` when another write landed first and a ZodError for
 * anything outside the shared contract.
 */
const upsertGuardrailReviewerModelsConfig = async ({ models, updatedBy, expectedUpdatedAt }) => {
  const validated = guardrailReviewerModelsSchema.parse(models);
  const expectedDate = expectedUpdatedAt == null ? null : new Date(expectedUpdatedAt);
  if (expectedDate != null && Number.isNaN(expectedDate.getTime())) {
    throw new GuardrailReviewerModelsConflictError();
  }

  let updated;
  try {
    updated = await ProtectedBConfig.findOneAndUpdate(
      // `null` also matches a singleton that predates the field.
      { singletonKey: 'default', guardrailReviewerModelsUpdatedAt: expectedDate },
      {
        $set: {
          guardrailReviewerModels: validated,
          guardrailReviewerModelsUpdatedAt: new Date(),
          guardrailReviewerModelsUpdatedBy: updatedBy,
        },
        $setOnInsert: {
          singletonKey: 'default',
        },
      },
      {
        new: true,
        // Only a first-ever save may create the singleton; a stale version never does.
        upsert: expectedDate == null,
        runValidators: true,
        timestamps: false,
      },
    )
      .select(GUARDRAIL_REVIEWER_MODEL_FIELDS)
      .lean();
  } catch (error) {
    // A first-ever save racing a newer save: the upsert hits the unique singleton key.
    if (error?.code === 11000) {
      throw new GuardrailReviewerModelsConflictError();
    }
    throw error;
  }

  if (!updated) {
    throw new GuardrailReviewerModelsConflictError();
  }
  return formatGuardrailReviewerModelsConfig(updated);
};

const getProtectedBSelectableModels = getConfiguredNovaModels;

const getProtectedBSelectableTools = async (req) => {
  const appConfig = req?.config ?? (await getAppConfig({ role: req?.user?.role }));
  const configuredTools = appConfig?.availableTools ?? (await getCachedTools()) ?? {};
  const toolIds = new Set(Object.keys(configuredTools));
  const capabilityTools = appConfig?.endpoints?.[EModelEndpoint.agents]?.capabilities ?? [];

  if (capabilityTools.includes(Tools.execute_code)) {
    toolIds.add(Tools.execute_code);
  }
  if (capabilityTools.includes(Tools.file_search)) {
    toolIds.add(Tools.file_search);
  }
  if (capabilityTools.includes(Tools.web_search)) {
    toolIds.add(Tools.web_search);
  }
  if (capabilityTools.includes(AgentCapabilities.skills)) {
    toolIds.add(AgentCapabilities.skills);
  }
  if (capabilityTools.includes(AgentCapabilities.subagents)) {
    toolIds.add(AgentCapabilities.subagents);
  }

  return [...toolIds].sort();
};

const isProtectedBClassification = (value) => value === 'protected_b';

const isClassificationMode = (value) =>
  value === 'auto' || value === 'unclassified' || value === 'protected_b';

const normalizeConversationClassification = (conversation = {}) => {
  const value = conversation?.dataClassification;
  return ALLOWED_CLASSIFICATIONS.has(value) ? value : 'unclassified';
};

const resolveConversationClassificationState = ({
  body = {},
  conversation = null,
  agent = null,
  protectedBConfig = null,
  allowRequestedProtectedB = true,
} = {}) => {
  const existingClassification = normalizeConversationClassification(conversation);
  if (existingClassification === 'protected_b') {
    return {
      classificationMode: isClassificationMode(conversation?.classificationMode)
        ? conversation.classificationMode
        : 'protected_b',
      dataClassification: 'protected_b',
    };
  }

  if (
    isProtectedBClassification(agent?.dataClassification) ||
    isProtectedBDefaultAgentId(
      { policies: { protected_b: protectedBConfig } },
      body?.agent_id ?? agent?.id ?? conversation?.agent_id,
    )
  ) {
    return {
      classificationMode: 'protected_b',
      dataClassification: 'protected_b',
    };
  }

  const requestedMode = isClassificationMode(body?.classificationMode)
    ? body.classificationMode
    : 'auto';

  if (!allowRequestedProtectedB) {
    return {
      classificationMode: requestedMode === 'unclassified' ? 'unclassified' : 'auto',
      dataClassification: 'unclassified',
    };
  }

  let requestedClassification = 'unclassified';
  if (isProtectedBClassification(body?.dataClassification) || requestedMode === 'protected_b') {
    requestedClassification = 'protected_b';
  }

  return {
    classificationMode: requestedMode,
    dataClassification: requestedClassification,
  };
};

const isAllowedClassificationModel = (policy, endpoint, model, classification = 'protected_b') => {
  if (!policy?.enabled || !endpoint || !model) {
    return false;
  }

  if (
    classification === 'unclassified' &&
    !Object.prototype.hasOwnProperty.call(policy.allowedModels ?? {}, endpoint)
  ) {
    return true;
  }

  const allowedModels = policy.allowedModels?.[endpoint];
  return Array.isArray(allowedModels) && allowedModels.includes(model);
};

const filterClassificationTools = (policy, tools) => {
  const normalizedTools = normalizeToolList(tools);
  if (!policy?.enabled) {
    return [];
  }

  const allowedTools = new Set(policy.allowedTools ?? []);
  return normalizedTools.filter((tool) => {
    if (tool.includes(actionDelimiter)) {
      return policy.allowActions === true;
    }

    if (classificationExemptToolIds.has(tool)) {
      return true;
    }

    return allowedTools.has(tool);
  });
};

const filterProtectedBTools = (config, tools) =>
  filterClassificationTools(
    config?.policies ? getClassificationPolicy(config, 'protected_b') : config,
    tools,
  );

const filterUnclassifiedTools = (config, tools) =>
  filterClassificationTools(
    config?.policies ? getClassificationPolicy(config, 'unclassified') : config,
    tools,
  );

const isAllowedClassificationToolSet = (policy, tools) => {
  const normalizedTools = filterClassificationTools(policy, tools);
  const originalTools = Array.isArray(tools)
    ? tools.filter((tool) => typeof tool === 'string')
    : [];
  return normalizedTools.length === originalTools.length;
};

const isAllowedProtectedBModel = (config, endpoint, model) =>
  isAllowedClassificationModel(
    config?.policies ? getClassificationPolicy(config, 'protected_b') : config,
    endpoint,
    model,
    'protected_b',
  );

const isAllowedProtectedBToolSet = (config, tools) =>
  isAllowedClassificationToolSet(
    config?.policies ? getClassificationPolicy(config, 'protected_b') : config,
    tools,
  );

const isAllowedUnclassifiedToolSet = (config, tools) =>
  isAllowedClassificationToolSet(
    config?.policies ? getClassificationPolicy(config, 'unclassified') : config,
    tools,
  );

const getResolvedClassificationPolicy = (configOrPolicy, classification = 'unclassified') =>
  configOrPolicy?.policies
    ? getClassificationPolicy(configOrPolicy, classification)
    : normalizePolicy(configOrPolicy, classification);

const validateClassificationAgent = (config, classification = 'unclassified', agent = {}) => {
  const policy = getResolvedClassificationPolicy(config, classification);
  const classificationLabel = classification === 'protected_b' ? 'Protected B' : 'Unclassified';

  if (agent?.dataClassification !== classification) {
    return {
      ok: false,
      status: 403,
      message: `${classificationLabel} requests require a ${classificationLabel} agent`,
    };
  }

  if (!policy.enabled) {
    return {
      ok: false,
      status: 403,
      message: `${classificationLabel} is currently disabled`,
    };
  }

  if (!isAllowedClassificationModel(policy, agent.provider, agent.model, classification)) {
    return {
      ok: false,
      status: 403,
      message: `This model is not permitted for ${classificationLabel}`,
    };
  }

  if (!isAllowedClassificationToolSet(policy, agent.tools ?? [])) {
    return {
      ok: false,
      status: 403,
      message: `This tool set is not permitted for ${classificationLabel}`,
    };
  }

  return { ok: true };
};

const validateProtectedBAgent = (config, agent = {}) =>
  validateClassificationAgent(config, 'protected_b', {
    ...agent,
    dataClassification: 'protected_b',
  });

const sanitizeClassificationRequestBody = (policy, body = {}) => {
  if (body.web_search === true && !(policy?.allowedTools ?? []).includes(Tools.web_search)) {
    body.web_search = false;
  }

  if (body.model_parameters && typeof body.model_parameters === 'object') {
    if (!(policy?.allowedTools ?? []).includes(Tools.web_search)) {
      body.model_parameters.web_search = false;
    }
  }

  if (body.ephemeralAgent && typeof body.ephemeralAgent === 'object') {
    if (!(policy?.allowedTools ?? []).includes(Tools.web_search)) {
      body.ephemeralAgent.web_search = false;
    }
    if (Array.isArray(body.ephemeralAgent.tools)) {
      body.ephemeralAgent.tools = filterClassificationTools(policy, body.ephemeralAgent.tools);
    }
  }

  if (Array.isArray(body.tools)) {
    body.tools = filterClassificationTools(policy, body.tools);
  }
};

const sanitizeProtectedBRequestBody = (config, body = {}) =>
  sanitizeClassificationRequestBody(
    config?.policies ? getClassificationPolicy(config, 'protected_b') : config,
    body,
  );

const sanitizeUnclassifiedRequestBody = (config, body = {}) =>
  sanitizeClassificationRequestBody(
    config?.policies ? getClassificationPolicy(config, 'unclassified') : config,
    body,
  );

module.exports = {
  ContentSafetyThresholdsConflictError,
  JailbreakPolicyConflictError,
  GuardrailsEnablementConflictError,
  GuardrailReviewerModelsConflictError,
  CLASSIFICATION_VALUES,
  DEFAULT_AGENT_ID,
  filterClassificationTools,
  filterProtectedBTools,
  filterUnclassifiedTools,
  formatProtectedBConfig,
  getClassificationPoliciesConfig,
  getClassificationPolicy,
  getContentSafetyThresholdsConfig,
  getGuardrailsEnablementConfig,
  getGuardrailReviewerModelOptions,
  getGuardrailReviewerModelsConfig,
  getIneligibleGuardrailReviewerClassifications,
  getJailbreakPolicyConfig,
  getProtectedBConfig,
  getProtectedBSelectableModels,
  getProtectedBSelectableTools,
  invalidateProtectedBCache,
  isAllowedClassificationModel,
  isAllowedClassificationToolSet,
  isAllowedProtectedBModel,
  isAllowedProtectedBToolSet,
  isAllowedUnclassifiedToolSet,
  isClassificationActionsAllowed,
  isClassificationMode,
  isProtectedBDefaultAgentId,
  isProtectedBClassification,
  normalizeConversationClassification,
  resolveConversationClassificationState,
  sanitizeProtectedBRequestBody,
  sanitizeUnclassifiedRequestBody,
  upsertClassificationPoliciesConfig,
  upsertContentSafetyThresholdsConfig,
  upsertGuardrailsEnablementConfig,
  upsertGuardrailReviewerModelsConfig,
  upsertJailbreakPolicyConfig,
  upsertProtectedBConfig,
  validateClassificationAgent,
  validateProtectedBAgent,
};
