const { loadCustomEndpointsConfig } = require('@librechat/api');
const {
  CacheKeys,
  EModelEndpoint,
  ReasoningEffort,
  isAgentsEndpoint,
  orderEndpointsConfig,
  defaultAgentCapabilities,
} = require('librechat-data-provider');
const loadDefaultEndpointsConfig = require('./loadDefaultEConfig');
const getLogStores = require('~/cache/getLogStores');
const { getAppConfig } = require('./app');

const azureStandardReasoningModels = new Set([
  'gpt-5.6-luna',
  'gpt-5.6-sol',
  'gpt-5.6-terra',
  'gpt-6-luna',
  'gpt-6-sol',
  'gpt-6.1-terra',
]);

/** Models that support only `low` through `xhigh` (no `none`). */
const azureNoNoneReasoningModels = new Set(['gpt-6-astra', 'gpt-6.1-sol', 'gpt-6.2-sol']);

const getAzureReasoningProfile = ({ modelName, configuredDefaultEffort }) => {
  const normalizedModel = typeof modelName === 'string' ? modelName.trim().toLowerCase() : '';
  if (!normalizedModel) {
    return null;
  }

  let supportedEfforts;
  if (normalizedModel === 'gpt-5') {
    supportedEfforts = [
      ReasoningEffort.unset,
      ReasoningEffort.minimal,
      ReasoningEffort.low,
      ReasoningEffort.medium,
      ReasoningEffort.high,
    ];
  } else if (normalizedModel === 'gpt-5.1' || normalizedModel === 'gpt-5.2') {
    supportedEfforts = [
      ReasoningEffort.unset,
      ReasoningEffort.none,
      ReasoningEffort.low,
      ReasoningEffort.medium,
      ReasoningEffort.high,
    ];
  } else if (normalizedModel === 'gpt-5.4') {
    supportedEfforts = [
      ReasoningEffort.unset,
      ReasoningEffort.low,
      ReasoningEffort.medium,
      ReasoningEffort.high,
    ];
  } else if (normalizedModel === 'gpt-5.5') {
    supportedEfforts = [
      ReasoningEffort.unset,
      ReasoningEffort.none,
      ReasoningEffort.low,
      ReasoningEffort.medium,
      ReasoningEffort.high,
      ReasoningEffort.xhigh,
    ];
  } else if (azureStandardReasoningModels.has(normalizedModel)) {
    supportedEfforts = [
      ReasoningEffort.unset,
      ReasoningEffort.none,
      ReasoningEffort.low,
      ReasoningEffort.medium,
      ReasoningEffort.high,
      ReasoningEffort.xhigh,
    ];
  } else if (azureNoNoneReasoningModels.has(normalizedModel)) {
    supportedEfforts = [
      ReasoningEffort.unset,
      ReasoningEffort.low,
      ReasoningEffort.medium,
      ReasoningEffort.high,
      ReasoningEffort.xhigh,
    ];
  } else if (normalizedModel === 'o3-mini') {
    supportedEfforts = [
      ReasoningEffort.unset,
      ReasoningEffort.low,
      ReasoningEffort.medium,
      ReasoningEffort.high,
    ];
  } else {
    return null;
  }

  let nativeDefaultEffort = ReasoningEffort.medium;
  if (normalizedModel === 'gpt-5.1' || normalizedModel === 'gpt-5.2') {
    nativeDefaultEffort = ReasoningEffort.none;
  }

  return {
    kind: 'openai',
    supportedEfforts,
    defaultBehavior: 'model_default',
    nativeDefaultEffort,
    ...(configuredDefaultEffort != null ? { configuredDefaultEffort } : {}),
  };
};

const isValidReasoningEffort = (value) =>
  typeof value === 'string' && Object.values(ReasoningEffort).includes(value);

/**
 * Reads configured default effort from either the flat Chat Completions shape
 * (`addParams.reasoning_effort`) or the nested Responses API shape
 * (`addParams.reasoning.effort`). Flat takes precedence when both are present.
 */
const getConfiguredDefaultEffort = (addParams) => {
  if (isValidReasoningEffort(addParams?.reasoning_effort)) {
    return addParams.reasoning_effort;
  }

  if (isValidReasoningEffort(addParams?.reasoning?.effort)) {
    return addParams.reasoning.effort;
  }

  return undefined;
};

const buildAzureReasoningProfiles = (azureConfig) => {
  const groups = azureConfig?.groups;
  if (!Array.isArray(groups) || groups.length === 0) {
    return undefined;
  }

  const profiles = {};

  for (const group of groups) {
    const configuredDefaultEffort = getConfiguredDefaultEffort(group?.addParams);

    for (const modelName of Object.keys(group?.models ?? {})) {
      const profile = getAzureReasoningProfile({
        modelName,
        configuredDefaultEffort,
      });
      if (profile) {
        profiles[modelName] = profile;
      }
    }
  }

  return Object.keys(profiles).length > 0 ? profiles : undefined;
};

/**
 *
 * @param {ServerRequest} req
 * @returns {Promise<TEndpointsConfig>}
 */
async function getEndpointsConfig(req) {
  const cache = getLogStores(CacheKeys.CONFIG_STORE);
  const cachedEndpointsConfig = await cache.get(CacheKeys.ENDPOINT_CONFIG);
  if (cachedEndpointsConfig) {
    if (cachedEndpointsConfig.gptPlugins) {
      await cache.delete(CacheKeys.ENDPOINT_CONFIG);
    } else {
      return cachedEndpointsConfig;
    }
  }

  const appConfig = req.config ?? (await getAppConfig({ role: req.user?.role }));
  const defaultEndpointsConfig = await loadDefaultEndpointsConfig(appConfig);
  const customEndpointsConfig = loadCustomEndpointsConfig(appConfig?.endpoints?.custom);

  /** @type {TEndpointsConfig} */
  const mergedConfig = {
    ...defaultEndpointsConfig,
    ...customEndpointsConfig,
  };

  if (appConfig.endpoints?.[EModelEndpoint.azureOpenAI]) {
    /** @type {Omit<TConfig, 'order'>} */
    mergedConfig[EModelEndpoint.azureOpenAI] = {
      userProvide: false,
      reasoningProfiles: buildAzureReasoningProfiles(
        appConfig.endpoints[EModelEndpoint.azureOpenAI],
      ),
    };
  }

  // Enable Anthropic endpoint when Vertex AI is configured in YAML
  if (appConfig.endpoints?.[EModelEndpoint.anthropic]?.vertexConfig?.enabled) {
    /** @type {Omit<TConfig, 'order'>} */
    mergedConfig[EModelEndpoint.anthropic] = {
      userProvide: false,
    };
  }

  if (appConfig.endpoints?.[EModelEndpoint.azureOpenAI]?.assistants) {
    /** @type {Omit<TConfig, 'order'>} */
    mergedConfig[EModelEndpoint.azureAssistants] = {
      userProvide: false,
    };
  }

  if (
    mergedConfig[EModelEndpoint.assistants] &&
    appConfig?.endpoints?.[EModelEndpoint.assistants]
  ) {
    const { disableBuilder, retrievalModels, capabilities, version, ..._rest } =
      appConfig.endpoints[EModelEndpoint.assistants];

    mergedConfig[EModelEndpoint.assistants] = {
      ...mergedConfig[EModelEndpoint.assistants],
      version,
      retrievalModels,
      disableBuilder,
      capabilities,
    };
  }
  if (mergedConfig[EModelEndpoint.agents] && appConfig?.endpoints?.[EModelEndpoint.agents]) {
    const { disableBuilder, capabilities, allowedProviders, ..._rest } =
      appConfig.endpoints[EModelEndpoint.agents];

    mergedConfig[EModelEndpoint.agents] = {
      ...mergedConfig[EModelEndpoint.agents],
      allowedProviders,
      disableBuilder,
      capabilities,
    };
  }

  if (
    mergedConfig[EModelEndpoint.azureAssistants] &&
    appConfig?.endpoints?.[EModelEndpoint.azureAssistants]
  ) {
    const { disableBuilder, retrievalModels, capabilities, version, ..._rest } =
      appConfig.endpoints[EModelEndpoint.azureAssistants];

    mergedConfig[EModelEndpoint.azureAssistants] = {
      ...mergedConfig[EModelEndpoint.azureAssistants],
      version,
      retrievalModels,
      disableBuilder,
      capabilities,
    };
  }

  if (mergedConfig[EModelEndpoint.bedrock] && appConfig?.endpoints?.[EModelEndpoint.bedrock]) {
    const { availableRegions } = appConfig.endpoints[EModelEndpoint.bedrock];
    mergedConfig[EModelEndpoint.bedrock] = {
      ...mergedConfig[EModelEndpoint.bedrock],
      availableRegions,
    };
  }

  const endpointsConfig = orderEndpointsConfig(mergedConfig);

  await cache.set(CacheKeys.ENDPOINT_CONFIG, endpointsConfig);
  return endpointsConfig;
}

/**
 * @param {ServerRequest} req
 * @param {import('librechat-data-provider').AgentCapabilities} capability
 * @returns {Promise<boolean>}
 */
const checkCapability = async (req, capability) => {
  const isAgents = isAgentsEndpoint(req.body?.endpointType || req.body?.endpoint);
  const endpointsConfig = await getEndpointsConfig(req);
  const capabilities =
    isAgents || endpointsConfig?.[EModelEndpoint.agents]?.capabilities != null
      ? (endpointsConfig?.[EModelEndpoint.agents]?.capabilities ?? [])
      : defaultAgentCapabilities;
  return capabilities.includes(capability);
};

module.exports = { getEndpointsConfig, checkCapability };
