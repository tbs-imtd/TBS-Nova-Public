const {
  buildDeploymentModelCatalogue,
  InvalidModelCatalogueError,
  resolveEffectiveModelAssignment,
  resolveEffectiveModelPolicy,
  setCacheValueIfAbsent,
} = require('@librechat/api');
const { logger, scopedCacheKey } = require('@librechat/data-schemas');
const {
  CacheKeys,
  Time,
  buildModelVisionMap,
  modelPolicyPublishedSchema,
} = require('librechat-data-provider');
const getLogStores = require('~/cache/getLogStores');
const { ModelPolicy } = require('~/db/models');

const requestEffectivePolicyCache = new WeakMap();
const publishedPolicyLoads = new Map();
const PUBLISHED_POLICY_CACHE_KEY = 'published-global';
const PUBLISHED_POLICY_CACHE_TTL_MS = Time.FIVE_MINUTES;
const NO_PUBLISHED_POLICY = Object.freeze({ kind: 'no_published_model_policy' });

class ModelPolicyPricingError extends Error {
  constructor(code, details) {
    super(code);
    this.name = 'ModelPolicyPricingError';
    this.code = code;
    this.details = details;
  }
}

class ModelPolicyAssignmentError extends Error {
  constructor(code, details) {
    super(code);
    this.name = 'ModelPolicyAssignmentError';
    this.code = code;
    this.details = details;
  }
}

const toTimestamp = (value) => (value instanceof Date ? value.toISOString() : value);

const normalizePublishedPolicy = (document) => {
  if (!document) {
    return null;
  }

  return {
    schemaVersion: document.schemaVersion,
    scope: document.scope,
    version: document.version,
    status: document.status,
    catalogueVersion: document.catalogueVersion,
    changeSummary: document.changeSummary,
    assignments: document.assignments,
    billing: document.billing,
    createdBy: document.createdBy,
    createdAt: toTimestamp(document.createdAt),
    updatedBy: document.updatedBy,
    updatedAt: toTimestamp(document.updatedAt),
    publishedBy: document.publishedBy,
    publishedAt: toTimestamp(document.publishedAt),
  };
};

const queryPublishedGlobalModelPolicy = async () => {
  let document;
  try {
    document = await ModelPolicy.findOne({
      'scope.kind': 'global',
      'scope.key': 'global',
      status: 'published',
    })
      .select({
        _id: 0,
        schemaVersion: 1,
        scope: 1,
        version: 1,
        status: 1,
        catalogueVersion: 1,
        changeSummary: 1,
        assignments: 1,
        billing: 1,
        createdBy: 1,
        createdAt: 1,
        updatedBy: 1,
        updatedAt: 1,
        publishedBy: 1,
        publishedAt: 1,
      })
      .lean();
  } catch (error) {
    logger.error('[modelPolicy] Failed to load the published global policy; using YAML fallbacks', {
      error,
    });
    return { cacheable: false, policy: null };
  }

  if (!document) {
    return { cacheable: true, policy: null };
  }

  const parsed = modelPolicyPublishedSchema.safeParse(normalizePublishedPolicy(document));
  if (parsed.success) {
    return { cacheable: true, policy: parsed.data };
  }
  logger.error('[modelPolicy] Ignoring malformed published global policy; using YAML fallbacks', {
    issues: parsed.error.issues.map((issue) => ({ path: issue.path, code: issue.code })),
  });
  return { cacheable: false, policy: null };
};

const readPublishedPolicyCache = async ({ cache, cacheKey }) => {
  let cached;
  try {
    cached = await cache.get(cacheKey);
  } catch (error) {
    logger.warn('[modelPolicy] Failed to read the published policy cache; querying MongoDB', {
      error,
    });
    return { hit: false, policy: null };
  }

  if (cached === undefined) {
    return { hit: false, policy: null };
  }
  if (cached?.kind === NO_PUBLISHED_POLICY.kind) {
    return { hit: true, policy: null };
  }

  const parsed = modelPolicyPublishedSchema.safeParse(cached);
  if (parsed.success) {
    return { hit: true, policy: parsed.data };
  }

  logger.warn('[modelPolicy] Ignoring malformed published policy cache entry', {
    issues: parsed.error.issues.map((issue) => ({ path: issue.path, code: issue.code })),
  });
  try {
    await cache.delete(cacheKey);
  } catch (error) {
    logger.warn('[modelPolicy] Failed to delete a malformed published policy cache entry', {
      error,
    });
  }
  return { hit: false, policy: null };
};

const loadPublishedPolicyFromDatabase = async ({ cache, cacheKey, loadState }) => {
  const { cacheable, policy } = await queryPublishedGlobalModelPolicy();
  if (!cacheable) {
    return policy;
  }
  if (loadState.invalidated) {
    const refreshed = await readPublishedPolicyCache({ cache, cacheKey });
    return refreshed.hit ? refreshed.policy : policy;
  }

  try {
    const cached = await setCacheValueIfAbsent(
      cache,
      cacheKey,
      policy ?? NO_PUBLISHED_POLICY,
      PUBLISHED_POLICY_CACHE_TTL_MS,
    );
    if (!cached) {
      const refreshed = await readPublishedPolicyCache({ cache, cacheKey });
      return refreshed.hit ? refreshed.policy : policy;
    }
  } catch (error) {
    logger.warn('[modelPolicy] Failed to write the published policy cache', { error });
  }
  return policy;
};

const loadPublishedGlobalModelPolicy = async () => {
  const cache = getLogStores(CacheKeys.MODEL_POLICY);
  const cacheKey = scopedCacheKey(PUBLISHED_POLICY_CACHE_KEY);
  const cached = await readPublishedPolicyCache({ cache, cacheKey });
  if (cached.hit) {
    return cached.policy;
  }

  const activeLoad = publishedPolicyLoads.get(cacheKey);
  if (activeLoad) {
    return activeLoad.promise;
  }

  const loadState = { invalidated: false, promise: null };
  const pending = loadPublishedPolicyFromDatabase({ cache, cacheKey, loadState });
  loadState.promise = pending;
  publishedPolicyLoads.set(cacheKey, loadState);
  try {
    return await pending;
  } finally {
    if (publishedPolicyLoads.get(cacheKey) === loadState) {
      publishedPolicyLoads.delete(cacheKey);
    }
  }
};

const cachePublishedGlobalModelPolicy = async (policy) => {
  const parsed = modelPolicyPublishedSchema.safeParse(policy);
  if (!parsed.success) {
    throw new Error('Cannot cache an invalid published model policy');
  }

  const cacheKey = scopedCacheKey(PUBLISHED_POLICY_CACHE_KEY);
  const activeLoad = publishedPolicyLoads.get(cacheKey);
  if (activeLoad) {
    activeLoad.invalidated = true;
  }
  publishedPolicyLoads.delete(cacheKey);
  await getLogStores(CacheKeys.MODEL_POLICY).set(
    cacheKey,
    parsed.data,
    PUBLISHED_POLICY_CACHE_TTL_MS,
  );
};

const buildEffectivePolicyContext = async (appConfig) => {
  const { catalogue } = buildDeploymentModelCatalogue(appConfig);
  const policy = await loadPublishedGlobalModelPolicy();
  const effectivePolicy = resolveEffectiveModelPolicy({ catalogue, policy });

  if (policy && !effectivePolicy.validation.valid) {
    logger.warn('[modelPolicy] Published global policy has unavailable entries', {
      policyVersion: policy.version,
      issueCodes: effectivePolicy.validation.issues.map((issue) => issue.code),
    });
  }

  return { catalogue, effectivePolicy };
};

const getEffectiveModelPolicyContext = ({ req, appConfig = req?.config }) => {
  if (!appConfig) {
    throw new Error('Resolved application configuration is required for model-policy resolution');
  }
  if (!req || typeof req !== 'object') {
    return buildEffectivePolicyContext(appConfig);
  }

  const cached = requestEffectivePolicyCache.get(req);
  if (cached) {
    return cached;
  }

  const pending = buildEffectivePolicyContext(appConfig);
  requestEffectivePolicyCache.set(req, pending);
  return pending;
};

const getEffectiveModelAssignment = async ({
  req,
  appConfig,
  assignmentKey,
  fallbackAssignmentKey,
}) => {
  const { catalogue, effectivePolicy } = await getEffectiveModelPolicyContext({ req, appConfig });
  const resolvedAssignmentKey =
    effectivePolicy.assignments?.[assignmentKey] == null && fallbackAssignmentKey != null
      ? fallbackAssignmentKey
      : assignmentKey;
  const resolved = resolveEffectiveModelAssignment({
    catalogue,
    effectivePolicy,
    assignmentKey: resolvedAssignmentKey,
  });
  if (effectivePolicy.source !== 'published' && resolved.model?.model === 'gpt-6-astra') {
    throw new ModelPolicyAssignmentError('MODEL_POLICY_PUBLISHED_ASSIGNMENT_REQUIRED', {
      assignmentKey: resolvedAssignmentKey,
    });
  }
  return resolved;
};

// Only configuration discovery may tolerate an unavailable assignment. Execution
// callers use getEffectiveModelAssignment and retain its fail-closed behavior.
const getAvailableModelAssignment = async (params) => {
  try {
    return await getEffectiveModelAssignment(params);
  } catch (error) {
    if (
      error instanceof InvalidModelCatalogueError ||
      error instanceof ModelPolicyAssignmentError
    ) {
      return undefined;
    }
    throw error;
  }
};

const getPublishedModelAssignment = async ({ req, appConfig, assignmentKey }) => {
  const { catalogue, effectivePolicy } = await getEffectiveModelPolicyContext({ req, appConfig });
  if (effectivePolicy.source !== 'published') {
    throw new ModelPolicyAssignmentError('MODEL_POLICY_PUBLISHED_ASSIGNMENT_REQUIRED', {
      assignmentKey,
      source: effectivePolicy.source,
      issueCodes: (effectivePolicy.validation?.issues ?? []).map((issue) => issue.code),
    });
  }

  return resolveEffectiveModelAssignment({ catalogue, effectivePolicy, assignmentKey });
};

const BILLING_ENDPOINT_ALIASES = Object.freeze({
  assistants: 'openAI',
  azureAssistants: 'azureOpenAI',
  azure: 'azureOpenAI',
  openai: 'openAI',
});

const normalizeRuntimeBillingEndpoint = ({ endpoint, provider }) => {
  const normalizedProvider =
    typeof provider === 'string'
      ? (BILLING_ENDPOINT_ALIASES[provider.toLowerCase()] ?? provider)
      : '';
  const runtimeEndpoint =
    endpoint === 'agents' && normalizedProvider ? normalizedProvider : endpoint;
  return BILLING_ENDPOINT_ALIASES[runtimeEndpoint] ?? runtimeEndpoint;
};

const getRequestAssignmentRole = ({ req, appConfig, effectivePolicy, modelId, assignmentRole }) => {
  if (assignmentRole && effectivePolicy.assignments[assignmentRole]?.modelId === modelId) {
    return assignmentRole;
  }

  const selectedSpec = req?.body?.spec ?? req?.body?.endpointOption?.spec;
  const defaults = appConfig?.modelSpecs?.interactionModeDefaults;
  if (selectedSpec === defaults?.chat) {
    return 'chat_default';
  }
  if (selectedSpec === defaults?.work) {
    return 'work_default';
  }

  const matchingAssignments = Object.entries(effectivePolicy.assignments).filter(
    ([, assignment]) => assignment.modelId === modelId,
  );
  return matchingAssignments.length === 1 ? matchingAssignments[0][0] : undefined;
};

const getEffectiveModelBillingPolicy = async ({
  req,
  appConfig = req?.config,
  assignmentRole,
  endpoint,
  model,
  provider,
}) => {
  if (!appConfig?.config?.modelPolicy) {
    return null;
  }

  const { catalogue, effectivePolicy } = await getEffectiveModelPolicyContext({ req, appConfig });
  if (effectivePolicy.source !== 'published' && model === 'gpt-6-astra') {
    throw new ModelPolicyAssignmentError('MODEL_POLICY_PUBLISHED_ASSIGNMENT_REQUIRED', {
      model,
    });
  }

  const billingEndpoint = normalizeRuntimeBillingEndpoint({ endpoint, provider });
  const catalogueModel = catalogue.models.find(
    (entry) => entry.endpoint === billingEndpoint && entry.model === model,
  );
  if (!catalogueModel || catalogueModel.availability !== 'available') {
    throw new ModelPolicyPricingError('MODEL_POLICY_MODEL_NOT_APPROVED', {
      endpoint: billingEndpoint,
      model,
      policyVersion: effectivePolicy.policyVersion,
    });
  }

  if (effectivePolicy.source !== 'published') {
    return null;
  }

  const billing = effectivePolicy.billing.find((entry) => entry.modelId === catalogueModel.id);
  if (!billing) {
    throw new ModelPolicyPricingError('MODEL_POLICY_PRICE_UNAVAILABLE', {
      modelId: catalogueModel.id,
      policyVersion: effectivePolicy.policyVersion,
    });
  }

  return {
    source: 'model_policy',
    policyVersion: effectivePolicy.policyVersion,
    catalogueVersion: effectivePolicy.catalogueVersion,
    assignmentRole: getRequestAssignmentRole({
      req,
      appConfig,
      effectivePolicy,
      modelId: catalogueModel.id,
      assignmentRole,
    }),
    modelId: catalogueModel.id,
    isPtuBacked: billing.ptuBacked,
    pricing: billing.pricing,
    userMultiplier: billing.userCreditMultiplier,
    finopsMultiplier: billing.ptuBacked ? 0 : 1,
  };
};

const getModelAssignmentParameters = ({ assignment, model }) => ({
  model: model.model,
  ...(assignment.preset.reasoningEffort !== 'auto' && {
    reasoning_effort: assignment.preset.reasoningEffort,
  }),
  ...(assignment.preset.verbosity !== 'auto' && { verbosity: assignment.preset.verbosity }),
});

const buildInteractionModeModelSpec = ({ mode, baseSpec, assignment }) => {
  const modelParameters = getModelAssignmentParameters(assignment);
  const preset = {
    ...baseSpec.preset,
    endpoint: assignment.model.endpoint,
    model: assignment.model.model,
  };
  delete preset.reasoning_effort;
  delete preset.verbosity;
  Object.assign(preset, modelParameters);

  return {
    ...baseSpec,
    name: `model-policy-${mode}-v${assignment.policyVersion}`,
    label: assignment.model.label,
    ...(assignment.model.labelFr ? { labelFr: assignment.model.labelFr } : {}),
    webSearch: assignment.model.capabilities.supportsWebSearch,
    deepResearch: assignment.model.capabilities.supportsDeepResearch,
    executeCode: mode === 'work' && assignment.model.capabilities.supportsCodeInterpreter,
    preset,
  };
};

const isModelAvailable = ({ catalogue, effectivePolicy, endpoint, model }) => {
  const entry = catalogue.models.find(
    (entry) => entry.endpoint === endpoint && entry.model === model,
  );
  return (
    entry?.availability === 'available' &&
    (effectivePolicy.source === 'published'
      ? effectivePolicy.billing.some((billing) => billing.modelId === entry.id)
      : entry.model !== 'gpt-6-astra')
  );
};

const filterAvailableModels = async ({ req, modelsConfig }) => {
  if (!req?.config?.config?.modelPolicy) {
    return modelsConfig;
  }
  const context = await getEffectiveModelPolicyContext({ req });
  return Object.fromEntries(
    Object.entries(modelsConfig).map(([endpoint, models]) => [
      endpoint,
      models.filter((model) => isModelAvailable({ ...context, endpoint, model })),
    ]),
  );
};

const applyInteractionModeModelPolicy = async ({ req, appConfig = req?.config }) => {
  if (!appConfig?.config?.modelPolicy) {
    return appConfig;
  }

  const { catalogue, effectivePolicy } = await getEffectiveModelPolicyContext({ req, appConfig });

  const modelSpecs = appConfig.modelSpecs;
  if (!Array.isArray(modelSpecs?.list) || !modelSpecs.interactionModeDefaults) {
    return appConfig;
  }

  const modes = [
    { mode: 'chat', assignmentKey: 'chat_default' },
    { mode: 'work', assignmentKey: 'work_default' },
  ];
  const generatedSpecs = [];
  const replacements = new Map();
  const interactionModeDefaults = { ...modelSpecs.interactionModeDefaults };

  for (const { mode, assignmentKey } of modes) {
    const assignment = await getAvailableModelAssignment({ req, appConfig, assignmentKey });
    if (!assignment) {
      delete interactionModeDefaults[mode];
      continue;
    }
    if (effectivePolicy.source !== 'published') {
      continue;
    }
    const exactModelSpec = modelSpecs.list.find(
      (modelSpec) =>
        modelSpec.preset?.endpoint === assignment.model.endpoint &&
        modelSpec.preset?.model === assignment.model.model,
    );
    const currentDefaultSpec = modelSpecs.list.find(
      (modelSpec) => modelSpec.name === modelSpecs.interactionModeDefaults[mode],
    );
    const baseSpec = exactModelSpec ?? currentDefaultSpec;
    if (!baseSpec) {
      delete interactionModeDefaults[mode];
      continue;
    }

    const generatedSpec = buildInteractionModeModelSpec({ mode, baseSpec, assignment });
    if (exactModelSpec) {
      const specs = replacements.get(exactModelSpec.name) ?? [];
      specs.push(generatedSpec);
      replacements.set(exactModelSpec.name, specs);
    } else {
      generatedSpecs.push(generatedSpec);
    }
    interactionModeDefaults[mode] = generatedSpec.name;
  }

  return {
    ...appConfig,
    modelSpecs: {
      ...modelSpecs,
      interactionModeDefaults,
      list: [
        ...modelSpecs.list.flatMap((modelSpec) => {
          const replacement = replacements.get(modelSpec.name);
          if (replacement) {
            return replacement;
          }
          const approved = isModelAvailable({
            catalogue,
            effectivePolicy,
            endpoint: modelSpec.preset?.endpoint,
            model: modelSpec.preset?.model,
          });
          return approved ? [modelSpec] : [];
        }),
        ...generatedSpecs,
      ],
    },
  };
};

const enforceInteractionModeReasoningPolicy = async ({ req, appConfig = req?.config }) => {
  const endpointOption = req?.body?.endpointOption;
  const modelParameters = endpointOption?.model_parameters;
  if (!appConfig?.config?.modelPolicy || !modelParameters) {
    return;
  }

  const selectedSpec = req.body.spec ?? endpointOption.spec;
  const defaults = appConfig.modelSpecs?.interactionModeDefaults;
  let assignmentKey;
  if (selectedSpec === defaults?.chat) {
    assignmentKey = 'chat_default';
  } else if (selectedSpec === defaults?.work) {
    assignmentKey = 'work_default';
  }
  if (!assignmentKey) {
    return;
  }

  const assignment = await getEffectiveModelAssignment({
    req,
    appConfig,
    assignmentKey,
  });
  req.modelPolicyBillingModel = assignment.model.model;
  if (assignment.assignment.preset.allowUserReasoningOverride) {
    return;
  }

  const nextModelParameters = { ...modelParameters };
  const reasoningEffort = assignment.assignment.preset.reasoningEffort;
  if (reasoningEffort === 'auto') {
    delete nextModelParameters.reasoning_effort;
  } else {
    nextModelParameters.reasoning_effort = reasoningEffort;
  }
  req.body.endpointOption = { ...endpointOption, model_parameters: nextModelParameters };
};

/**
 * Image-input support the client uses to refuse unsupported images before upload or send.
 * Advisory only: chat requests are re-checked server-side against the same catalogue.
 */
const getModelVisionConfig = async ({ req, appConfig = req?.config, protectedBDefaultAgentId }) => {
  if (!appConfig?.config?.modelPolicy) {
    return undefined;
  }

  const { catalogue } = await getEffectiveModelPolicyContext({ req, appConfig });
  const modelVision = { models: buildModelVisionMap(catalogue.models) };
  if (protectedBDefaultAgentId) {
    const assignment = await getAvailableModelAssignment({
      req,
      appConfig,
      assignmentKey: 'protected_b_default_agent',
    });
    if (assignment) {
      modelVision.protectedBDefaultAgent = assignment.model.capabilities.supportsVision === true;
    }
  }
  return modelVision;
};

const applyAgentBuilderTranslationModelPolicy = async ({
  req,
  appConfig = req?.config,
  agentBuilder,
}) => {
  if (!appConfig?.config?.modelPolicy) {
    return agentBuilder;
  }

  const assignment = await getAvailableModelAssignment({
    req,
    appConfig,
    assignmentKey: 'agent_translation',
  });
  if (!assignment) {
    return {
      ...(agentBuilder ?? {}),
      translationProvider: undefined,
      translationModel: undefined,
      translationProviderFallback: false,
      translationModelFallback: false,
    };
  }
  return {
    ...(agentBuilder ?? {}),
    translationProvider: assignment.model.endpoint,
    translationModel: assignment.model.model,
    translationProviderFallback: false,
    translationModelFallback: false,
  };
};

module.exports = {
  ModelPolicyAssignmentError,
  ModelPolicyPricingError,
  applyAgentBuilderTranslationModelPolicy,
  applyInteractionModeModelPolicy,
  enforceInteractionModeReasoningPolicy,
  filterAvailableModels,
  getEffectiveModelAssignment,
  getAvailableModelAssignment,
  getEffectiveModelBillingPolicy,
  getEffectiveModelPolicyContext,
  getModelAssignmentParameters,
  getModelVisionConfig,
  getPublishedModelAssignment,
  cachePublishedGlobalModelPolicy,
  loadPublishedGlobalModelPolicy,
  PUBLISHED_POLICY_CACHE_KEY,
  PUBLISHED_POLICY_CACHE_TTL_MS,
};
