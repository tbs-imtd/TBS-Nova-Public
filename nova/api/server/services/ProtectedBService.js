const {
  AGENT_BUILDER_CLARIFICATION_TOOL,
  AGENT_BUILDER_PLAN_TOOL,
  CacheKeys,
  Constants,
  Tools,
  AgentCapabilities,
  EModelEndpoint,
  normalizeEndpointName,
  actionDelimiter,
  classificationExemptToolIds,
} = require('librechat-data-provider');
const { getLogStores } = require('~/cache');
const ProtectedBConfig = require('~/models/ProtectedBConfig');
const { getModelsConfig } = require('~/server/controllers/ModelController');
const { getAppConfig, getCachedTools } = require('~/server/services/Config');

const SETTINGS_CACHE_KEY = 'protected_b_settings';
const DEFAULT_AGENT_ID = 'agent_NOVA_PROTECTED_B_v1_2026';
const ALLOWED_CLASSIFICATIONS = new Set(['unclassified', 'protected_b']);
const CLASSIFICATION_VALUES = ['protected_b', 'unclassified'];
const CLASSIFIED_M365_SERVER_TOOL_ID = `${Constants.mcp_all}${Constants.mcp_delimiter}classified-m365`;
const CHAT_WORK_POLICY_TOOLS = [
  Tools.file_search,
  Tools.execute_code,
  AgentCapabilities.artifacts,
  AgentCapabilities.skills,
  CLASSIFIED_M365_SERVER_TOOL_ID,
];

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

const buildChatWorkClassificationPolicies = (policies = {}) => {
  const normalizedPolicies = normalizePolicies(policies);

  return normalizePolicies({
    ...normalizedPolicies,
    protected_b: {
      ...normalizedPolicies.protected_b,
      allowedTools: [
        ...normalizedPolicies.protected_b.allowedTools,
        ...CHAT_WORK_POLICY_TOOLS,
      ].filter((tool) => tool !== Tools.web_search),
    },
    unclassified: {
      ...normalizedPolicies.unclassified,
      allowedTools: [
        ...normalizedPolicies.unclassified.allowedTools,
        ...CHAT_WORK_POLICY_TOOLS,
        Tools.web_search,
      ],
    },
  });
};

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
    // The stored Admin Center Content Safety setting, unchanged. Validated (and invalid values
    // logged) only by its one consumer, the guardrail threshold lookup
    // (GuardrailThresholdsService), so the many reads of this config per request log nothing.
    contentSafetyThresholds: doc?.contentSafetyThresholds ?? null,
    // Likewise the Admin Center jailbreak policy, validated only by its guardrail lookup.
    jailbreakPolicy: doc?.jailbreakPolicy ?? null,
    // Likewise the Admin Center per-classification screening switch, resolved only by its
    // guardrail lookup (only a stored literal `false` turns screening off).
    guardrailsEnabledByClassification: doc?.guardrailsEnabledByClassification ?? null,
    // Likewise the Admin Center reviewer model per classification (catalogue entry ids),
    // validated and authorized only by GuardrailReviewerService at the time of a hit.
    guardrailReviewerModels: doc?.guardrailReviewerModels ?? null,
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

const getConfiguredModelEndpointSet = (appConfig) => {
  const configuredEndpoints = appConfig?.endpoints;
  if (!configuredEndpoints || typeof configuredEndpoints !== 'object') {
    return null;
  }

  const endpoints = Object.entries(configuredEndpoints).reduce((acc, [endpoint, config]) => {
    if (
      config == null ||
      endpoint === EModelEndpoint.custom ||
      endpoint === EModelEndpoint.agents ||
      endpoint === EModelEndpoint.assistants ||
      endpoint === EModelEndpoint.azureAssistants
    ) {
      return acc;
    }

    acc.add(endpoint);
    return acc;
  }, new Set());

  const customEndpoints = configuredEndpoints[EModelEndpoint.custom];
  if (Array.isArray(customEndpoints)) {
    for (const endpoint of customEndpoints) {
      if (typeof endpoint?.name !== 'string' || endpoint.name.trim() === '') {
        continue;
      }

      endpoints.add(normalizeEndpointName(endpoint.name));
    }
  }

  return endpoints.size > 0 ? endpoints : null;
};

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

const upsertClassificationPoliciesConfig = async ({ policies, updatedBy }) => {
  const normalizedPolicies = normalizePolicies(policies);
  const updated = await ProtectedBConfig.findOneAndUpdate(
    { singletonKey: 'default' },
    {
      // Policy-only write: the Admin-owned `cabinetConfidenceCaveatEnabled` flag must survive.
      $set: {
        policies: normalizedPolicies,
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

const getProtectedBSelectableModels = async (req) => {
  const appConfig = req?.config ?? (await getAppConfig({ role: req?.user?.role }));
  const configuredModelEndpoints = getConfiguredModelEndpointSet(appConfig);
  const modelsConfig = (await getModelsConfig(req)) ?? {};

  return Object.entries(modelsConfig).reduce((acc, [endpoint, models]) => {
    if (
      endpoint === EModelEndpoint.agents ||
      endpoint === EModelEndpoint.assistants ||
      endpoint === EModelEndpoint.azureAssistants ||
      (configuredModelEndpoints && !configuredModelEndpoints.has(endpoint)) ||
      !Array.isArray(models) ||
      models.length === 0
    ) {
      return acc;
    }

    acc[endpoint] = models.filter((model) => typeof model === 'string');
    return acc;
  }, {});
};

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

const isAllowedMCPServerTool = (allowedTools, tool) => {
  const delimiterIndex = tool.lastIndexOf(Constants.mcp_delimiter);
  if (delimiterIndex < 1) {
    return false;
  }

  const serverName = tool.slice(delimiterIndex + Constants.mcp_delimiter.length);
  if (!serverName || serverName === Constants.mcp_all) {
    return false;
  }

  return allowedTools.has(`${Constants.mcp_all}${Constants.mcp_delimiter}${serverName}`);
};

const filterClassificationTools = (policy, tools) => {
  const normalizedTools = normalizeToolList(tools);
  if (!policy?.enabled) {
    return [];
  }

  const allowedTools = new Set(policy.allowedTools ?? []);
  return normalizedTools.filter((tool) => {
    if (isAllowedMCPServerTool(allowedTools, tool)) {
      return true;
    }

    if (tool.includes(actionDelimiter)) {
      return policy.allowActions === true;
    }

    if (
      tool === AGENT_BUILDER_CLARIFICATION_TOOL ||
      tool === AGENT_BUILDER_PLAN_TOOL ||
      classificationExemptToolIds.has(tool)
    ) {
      return true;
    }

    return allowedTools.has(tool);
  });
};

const filterClassificationMCPServers = (policy, servers) => {
  if (!policy?.enabled || !Array.isArray(servers)) {
    return [];
  }

  const allowedServers = new Set();
  for (const tool of policy.allowedTools ?? []) {
    if (typeof tool !== 'string') {
      continue;
    }
    const delimiterIndex = tool.lastIndexOf(Constants.mcp_delimiter);
    if (delimiterIndex < 1) {
      continue;
    }
    const serverName = tool.slice(delimiterIndex + Constants.mcp_delimiter.length);
    if (serverName && serverName !== Constants.mcp_all) {
      allowedServers.add(serverName);
    }
  }

  return servers.filter(
    (server) =>
      typeof server === 'string' && server !== Constants.mcp_all && allowedServers.has(server),
  );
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

const getDisallowedClassificationTools = (policy, tools) => {
  const allowedTools = new Set(filterClassificationTools(policy, tools));
  return normalizeToolList(tools).filter((tool) => !allowedTools.has(tool));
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
    const disallowedTools = getDisallowedClassificationTools(policy, agent.tools ?? []);
    return {
      ok: false,
      status: 403,
      message: `This tool set is not permitted for ${classificationLabel}`,
      code: 'classification_tool_not_permitted',
      classification,
      disallowedTools,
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
    if (Array.isArray(body.ephemeralAgent.mcp)) {
      body.ephemeralAgent.mcp = filterClassificationMCPServers(policy, body.ephemeralAgent.mcp);
    }
    delete body.ephemeralAgent.dataClassification;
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
  CLASSIFICATION_VALUES,
  DEFAULT_AGENT_ID,
  buildChatWorkClassificationPolicies,
  filterClassificationTools,
  filterClassificationMCPServers,
  filterProtectedBTools,
  filterUnclassifiedTools,
  formatProtectedBConfig,
  getClassificationPoliciesConfig,
  getClassificationPolicy,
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
  upsertProtectedBConfig,
  validateClassificationAgent,
  validateProtectedBAgent,
};
