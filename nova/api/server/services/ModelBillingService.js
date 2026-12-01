const { CacheKeys, EModelEndpoint, Time } = require('librechat-data-provider');
const { getLogStores } = require('~/cache');
const { getValueKey } = require('~/models/tx');
const ModelBillingConfig = require('~/models/ModelBillingConfig');
const { getEffectiveModelBillingPolicy } = require('./ModelPolicyService');

const SETTINGS_CACHE_KEY = 'model_billing_settings';
const DEFAULT_PTU_CREDIT_MULTIPLIER = 0.1;
const DEFAULT_SCOPED_ENDPOINTS = [EModelEndpoint.azureOpenAI];
const BILLING_ENDPOINT_ALIASES = Object.freeze({
  [EModelEndpoint.assistants]: EModelEndpoint.openAI,
  [EModelEndpoint.azureAssistants]: EModelEndpoint.azureOpenAI,
});
const BILLING_PROVIDER_ALIASES = Object.freeze({
  azure: EModelEndpoint.azureOpenAI,
  openai: EModelEndpoint.openAI,
});

const defaultPolicy = Object.freeze({
  source: 'legacy',
  policyVersion: null,
  catalogueVersion: null,
  assignmentRole: undefined,
  modelId: undefined,
  pricing: undefined,
  isPtuBacked: false,
  userMultiplier: 1,
  finopsMultiplier: 1,
});

const getConfigStore = () => getLogStores(CacheKeys.CONFIG_STORE);

const normalizeScopedEndpoints = (value) => {
  if (!Array.isArray(value) || value.length === 0) {
    return [...DEFAULT_SCOPED_ENDPOINTS];
  }

  const endpoints = value.filter((item) => typeof item === 'string' && item.trim() !== '');
  return endpoints.length > 0 ? endpoints : [...DEFAULT_SCOPED_ENDPOINTS];
};

const normalizeModelKey = (value) => {
  if (typeof value !== 'string') {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

const normalizeBillingModelKey = (value) => {
  const normalizedModel = normalizeModelKey(value);
  if (!normalizedModel) {
    return null;
  }

  return getValueKey(normalizedModel) ?? normalizedModel;
};

const normalizeBillingEndpoint = ({ endpoint, provider }) => {
  const normalizedProvider = typeof provider === 'string' ? provider.trim() : '';
  const normalizedProviderEndpoint =
    BILLING_PROVIDER_ALIASES[normalizedProvider.toLowerCase()] ?? normalizedProvider;
  const endpointToNormalize =
    endpoint === EModelEndpoint.agents && normalizedProviderEndpoint
      ? normalizedProviderEndpoint
      : endpoint;

  return BILLING_ENDPOINT_ALIASES[endpointToNormalize] ?? endpointToNormalize;
};

const normalizeBillingEntry = (entry) => {
  if (!entry || typeof entry !== 'object') {
    return null;
  }

  const modelKey = normalizeModelKey(entry.modelKey);
  const creditMultiplier = Number(entry.creditMultiplier);

  if (
    !modelKey ||
    !Number.isFinite(creditMultiplier) ||
    creditMultiplier < 0 ||
    creditMultiplier > 1
  ) {
    return null;
  }

  return {
    modelKey,
    creditMultiplier,
  };
};

const normalizeBillingEntries = (entries, legacyDoc) => {
  const seen = new Map();
  const addEntry = (entry) => {
    const normalizedEntry = normalizeBillingEntry(entry);
    if (!normalizedEntry) {
      return;
    }

    const dedupeKey =
      normalizeBillingModelKey(normalizedEntry.modelKey) ?? normalizedEntry.modelKey;
    seen.set(dedupeKey, normalizedEntry);
  };

  if (Array.isArray(entries)) {
    entries.forEach(addEntry);
  }

  if (seen.size === 0) {
    addEntry({
      modelKey: legacyDoc?.ptuModelKey,
      creditMultiplier: legacyDoc?.ptuCreditMultiplier,
    });
  }

  return Array.from(seen.values());
};

const formatModelBillingSettings = (doc) => {
  const ptuBillingEntries = normalizeBillingEntries(doc?.ptuBillingEntries, doc);

  return {
    ptuBillingEntries,
    ptuCreditMultiplier: ptuBillingEntries[0]?.creditMultiplier ?? DEFAULT_PTU_CREDIT_MULTIPLIER,
    ptuModelKey: ptuBillingEntries[0]?.modelKey ?? null,
    scopedEndpoints: normalizeScopedEndpoints(doc?.scopedEndpoints),
  };
};

const getModelBillingSettings = async () => {
  const cache = getConfigStore();
  const cached = await cache.get(SETTINGS_CACHE_KEY);
  if (cached) {
    return cached;
  }

  const doc = await ModelBillingConfig.findOne({ singletonKey: 'default' }).lean();
  const settings = formatModelBillingSettings(doc);
  await cache.set(SETTINGS_CACHE_KEY, settings, Time.FIVE_MINUTES);
  return settings;
};

const getAssignmentRoleForContext = (context) => {
  if (context === 'title') {
    return 'title_generation';
  }
  if (context === 'memory') {
    return 'memory_agent';
  }
  return undefined;
};

const getModelPolicyAppConfig = async ({ req, appConfig }) => {
  if (appConfig ?? req?.config) {
    return appConfig ?? req.config;
  }

  const { getAppConfig } = require('~/server/services/Config/app');
  return getAppConfig({ baseOnly: true });
};

const resolvePublishedModelBillingPolicy = async (params) => {
  const appConfig = await getModelPolicyAppConfig(params);
  return getEffectiveModelBillingPolicy({
    ...params,
    appConfig,
    assignmentRole: params.assignmentRole ?? getAssignmentRoleForContext(params.context),
  });
};

const resolveLegacyModelBillingPolicy = async ({ endpoint, model, provider }) => {
  const billableEndpoint = normalizeBillingEndpoint({ endpoint, provider });
  const normalizedModel = normalizeModelKey(model);

  if (!billableEndpoint || !normalizedModel) {
    return defaultPolicy;
  }

  const settings = await getModelBillingSettings();
  if (!settings.scopedEndpoints.includes(billableEndpoint)) {
    return defaultPolicy;
  }

  const matchingEntry = settings.ptuBillingEntries.find(
    (entry) => normalizeModelKey(entry.modelKey) === normalizedModel,
  );

  if (!matchingEntry) {
    return defaultPolicy;
  }

  return {
    ...defaultPolicy,
    isPtuBacked: true,
    userMultiplier: 0,
    finopsMultiplier: 0,
  };
};

const resolveModelBillingPolicy = async (params) => {
  const publishedPolicy = await resolvePublishedModelBillingPolicy(params);
  if (publishedPolicy) {
    return publishedPolicy;
  }
  return resolveLegacyModelBillingPolicy(params);
};

const upsertModelBillingSettings = async ({ ptuBillingEntries, updatedBy }) => {
  const normalizedEntries = normalizeBillingEntries(ptuBillingEntries);
  const firstEntry = normalizedEntries[0] ?? null;
  const updated = await ModelBillingConfig.findOneAndUpdate(
    { singletonKey: 'default' },
    {
      $set: {
        ptuBillingEntries: normalizedEntries,
        ptuCreditMultiplier: firstEntry?.creditMultiplier ?? DEFAULT_PTU_CREDIT_MULTIPLIER,
        ptuModelKey: firstEntry?.modelKey ?? null,
        scopedEndpoints: [...DEFAULT_SCOPED_ENDPOINTS],
        updatedBy,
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

  await invalidateModelBillingCache();
  return formatModelBillingSettings(updated);
};

const invalidateModelBillingCache = async () => {
  const cache = getConfigStore();
  await cache.delete(SETTINGS_CACHE_KEY);
};

module.exports = {
  DEFAULT_PTU_CREDIT_MULTIPLIER,
  DEFAULT_SCOPED_ENDPOINTS,
  formatModelBillingSettings,
  getModelBillingSettings,
  normalizeBillingEndpoint,
  normalizeBillingEntries,
  normalizeBillingEntry,
  normalizeBillingModelKey,
  resolveLegacyModelBillingPolicy,
  resolveModelBillingPolicy,
  resolvePublishedModelBillingPolicy,
  upsertModelBillingSettings,
  invalidateModelBillingCache,
};
