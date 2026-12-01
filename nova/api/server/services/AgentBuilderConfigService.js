const {
  AGENT_BUILDER_CLARIFICATION_TOOL,
  AGENT_BUILDER_PLAN_TOOL,
  AGENT_BUILDER_ICON_KEYS,
  AGENT_BUILDER_CAPABILITY_MANIFEST_V1_VERSION,
  AGENT_DRAFT_BUNDLE_V1_VERSION,
  AGENT_DRAFT_V1_EXAMPLE,
  AGENT_DRAFT_V1_MAX_RECURSION_LIMIT,
  AGENT_DRAFT_V1_VERSION,
  AgentCapabilities,
  CacheKeys,
  Constants,
  SystemRoles,
  Tools,
  ResourceType,
  Permissions,
  PermissionBits,
  PermissionTypes,
  EModelEndpoint,
  agentDraftBundleV1Schema,
  agentBuilderCapabilityManifestV1Schema,
  agentBuilderDraftResolutionResultV1Schema,
  isAssistantsEndpoint,
  normalizeSystemRole,
  normalizeAgentMaxOutputTokens,
} = require('librechat-data-provider');
const { checkAccess } = require('@librechat/api');
const { getLogStores } = require('~/cache');
const db = require('~/models');
const { getAllCategories } = require('~/models');
const { getListAgentsByAccess } = require('~/models/Agent');
const AgentBuilderConfig = require('~/models/AgentBuilderConfig');
const { getAppConfig } = require('~/server/services/Config/app');
const {
  loadConfigModels,
  loadDefaultModels,
  filterModelsConfigByEnabledEndpoints,
} = require('~/server/services/Config');
const { findAccessibleResources } = require('~/server/services/PermissionService');
const { resolveAllMcpConfigs, userCanUseMCPServers } = require('~/server/services/MCP');
const {
  getEffectiveModelAssignment,
  getAvailableModelAssignment,
  getModelAssignmentParameters,
} = require('~/server/services/ModelPolicyService');
const {
  getClassificationPoliciesConfig,
  getClassificationPolicy,
  isAllowedClassificationModel,
  isAllowedClassificationToolSet,
} = require('~/server/services/ProtectedBService');

const DEFAULT_AGENT_BUILDER_SETTINGS = Object.freeze({
  builderProvider: '',
  builderModel: '',
  runtimeProvider: '',
  runtimeModel: '',
  translationProvider: '',
  translationModel: '',
  showModelPickerToAdmins: false,
});

const MAX_AGENT_BUILDER_CATALOG_ITEMS = 40;
const MAX_AGENT_BUILDER_SKILL_CATALOG_PAGES = 10;
const AGENT_BUILDER_SKILL_CATALOG_PAGE_SIZE = 100;
const MAX_AGENT_BUILDER_PROMPT_MANIFEST_CHARS = 45_000;
const MAX_CATALOG_DESCRIPTION_CHARS = 240;
const MAX_AGENT_BUILDER_CATALOG_SEARCH_RESULTS = 20;
const requestModelsConfigCache = new WeakMap();

const GOVERNED_AGENT_BUILDER_PROMPT = `You are an agent builder assistant. This is a placeholder: replace it with the agent-builder instructions approved for your organization.`;

const normalizeClassification = (classification) =>
  classification === 'protected_b' ? 'protected_b' : 'unclassified';

const toCatalogRef = (kind, value) => `${kind}:${encodeURIComponent(value)}`;

const fromCatalogRef = (kind, ref) => {
  const prefix = `${kind}:`;
  if (typeof ref !== 'string' || !ref.startsWith(prefix)) {
    return null;
  }

  try {
    return decodeURIComponent(ref.slice(prefix.length));
  } catch (_error) {
    return null;
  }
};

const normalizeCatalogText = (value, max = MAX_CATALOG_DESCRIPTION_CHARS) => {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalized = value.trim().replace(/\s+/g, ' ');
  return normalized ? normalized.slice(0, max) : undefined;
};

const sortCatalogItems = (items) => items.sort((left, right) => left.ref.localeCompare(right.ref));

const boundCatalog = (items) => {
  const sorted = sortCatalogItems(items);
  const included = sorted.slice(0, MAX_AGENT_BUILDER_CATALOG_ITEMS);
  return {
    items: included,
    status: {
      available_count: sorted.length,
      included_count: included.length,
      truncated: included.length < sorted.length,
      count_is_exact: true,
    },
  };
};

const updateCatalogStatus = (manifest, key) => {
  const status = manifest.catalog_status[key];
  status.included_count = manifest[key].length;
  status.truncated = status.included_count < status.available_count;
};

const getPromptManifest = (manifest) => {
  const { builder_models: _builderModels, ...promptManifest } = manifest;
  return promptManifest;
};

const enforceManifestPromptBudget = (manifest) => {
  const catalogKeys = ['subagents', 'skills', 'mcp_tools', 'tools', 'icons', 'categories'];
  while (
    JSON.stringify(getPromptManifest(manifest)).length > MAX_AGENT_BUILDER_PROMPT_MANIFEST_CHARS
  ) {
    const key = catalogKeys.find((candidate) => manifest[candidate].length > 0);
    if (!key) {
      break;
    }
    manifest[key].pop();
    updateCatalogStatus(manifest, key);
  }
  return manifest;
};

const getPromptExampleRelationship = (capabilities) => {
  const endpoints = {
    from: { kind: 'draft', ref: 'primary' },
    to: { kind: 'draft', ref: 'specialist' },
  };
  if (capabilities.subagents) {
    return { ...endpoints, edge_type: 'subagent' };
  }
  if (capabilities.routed_relationships) {
    return { ...endpoints, edge_type: 'handoff' };
  }
  if (capabilities.chain) {
    return { ...endpoints, edge_type: 'chain', order: 0 };
  }
  return null;
};

const buildGovernedAgentBuilderPrompt = (manifest) => {
  const boundedManifest = agentBuilderCapabilityManifestV1Schema.parse(
    enforceManifestPromptBudget(structuredClone(manifest)),
  );
  const singleDraftExample = {
    ...AGENT_DRAFT_V1_EXAMPLE,
    direct: {
      ...AGENT_DRAFT_V1_EXAMPLE.direct,
      data_classification: boundedManifest.data_classification,
      capabilities: {
        ...AGENT_DRAFT_V1_EXAMPLE.direct.capabilities,
        web_search: boundedManifest.capabilities.web_search,
      },
    },
  };
  const rootDraftExample = structuredClone(singleDraftExample);
  const childDraftExample = structuredClone(singleDraftExample);
  childDraftExample.draft_key = 'specialist';
  const exampleRelationship = getPromptExampleRelationship(boundedManifest.capabilities);
  if (exampleRelationship) {
    rootDraftExample.transactional.relationship_intent = 'bundle';
    childDraftExample.transactional.relationship_intent = 'bundle';
  }
  const bundleExample = {
    schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
    data_classification: boundedManifest.data_classification,
    root_draft_key: 'primary',
    drafts: [rootDraftExample, childDraftExample],
    relationships: exampleRelationship ? [exampleRelationship] : [],
  };
  return `${GOVERNED_AGENT_BUILDER_PROMPT}

The following capability manifest is permission-filtered for this request and classification.
Catalog refs are opaque. For a requested resource omitted from a truncated catalog, use the
reserved search selector described above so Nova can present permission-filtered matches;
never guess an omitted resource ref.

\`\`\`json
${JSON.stringify(getPromptManifest(boundedManifest))}
\`\`\`

Single-agent ${AGENT_DRAFT_V1_VERSION} example:
\`\`\`json
${JSON.stringify(singleDraftExample)}
\`\`\`

Multi-agent ${AGENT_DRAFT_BUNDLE_V1_VERSION} structural example:
\`\`\`json
${JSON.stringify(bundleExample)}
\`\`\``;
};

const getConfigStore = () => getLogStores(CacheKeys.CONFIG_STORE);
const getAppConfigStore = () => getLogStores(CacheKeys.APP_CONFIG);

const normalizeString = (value) => {
  if (typeof value !== 'string') {
    return '';
  }

  return value.trim();
};

const normalizeAgentBuilderDefaults = (doc) => ({
  builderProvider: normalizeString(doc?.builderProvider),
  builderModel: normalizeString(doc?.builderModel),
  runtimeProvider: normalizeString(doc?.runtimeProvider),
  runtimeModel: normalizeString(doc?.runtimeModel),
  translationProvider: normalizeString(doc?.translationProvider),
  translationModel: normalizeString(doc?.translationModel),
  showModelPickerToAdmins: doc?.showModelPickerToAdmins === true,
});

const staticModelsFromAppConfig = (appConfig) => {
  const modelsConfig = {};
  const azureConfig = appConfig?.endpoints?.[EModelEndpoint.azureOpenAI];
  if (Array.isArray(azureConfig?.modelNames) && azureConfig.modelNames.length > 0) {
    modelsConfig[EModelEndpoint.azureOpenAI] = azureConfig.modelNames;
  }

  const bedrockConfig = appConfig?.endpoints?.[EModelEndpoint.bedrock];
  if (Array.isArray(bedrockConfig?.models) && bedrockConfig.models.length > 0) {
    modelsConfig[EModelEndpoint.bedrock] = bedrockConfig.models;
  }

  const customEndpoints = Array.isArray(appConfig?.endpoints?.[EModelEndpoint.custom])
    ? appConfig.endpoints[EModelEndpoint.custom]
    : [];

  for (const endpoint of customEndpoints) {
    const endpointName = normalizeString(endpoint?.name);
    const defaultModels = Array.isArray(endpoint?.models?.default)
      ? endpoint.models.default
          .map((model) => (typeof model === 'string' ? model : model?.name))
          .filter((model) => typeof model === 'string' && model.trim() !== '')
      : [];

    if (endpointName && defaultModels.length > 0) {
      modelsConfig[endpointName] = defaultModels;
    }
  }

  return modelsConfig;
};

const getModelsConfigForRequest = async (req, appConfig) => {
  if (!req?.user?.id) {
    return staticModelsFromAppConfig(appConfig);
  }

  let modelsConfigPromise = requestModelsConfigCache.get(req);
  if (!modelsConfigPromise) {
    const scopedRequest = req.config === appConfig ? req : { ...req, config: appConfig };
    modelsConfigPromise = Promise.allSettled([
      loadDefaultModels(scopedRequest),
      loadConfigModels(scopedRequest),
    ]).then((results) =>
      results.reduce(
        (modelsConfig, result) =>
          result.status === 'fulfilled' ? { ...modelsConfig, ...result.value } : modelsConfig,
        {},
      ),
    );
    requestModelsConfigCache.set(req, modelsConfigPromise);
  }

  const modelsConfig = filterModelsConfigByEnabledEndpoints(await modelsConfigPromise);
  return Object.keys(modelsConfig).length > 0 ? modelsConfig : staticModelsFromAppConfig(appConfig);
};

const getAllowedProviders = (appConfig) => {
  const configured = appConfig?.endpoints?.[EModelEndpoint.agents]?.allowedProviders;
  if (!Array.isArray(configured) || configured.length === 0) {
    return null;
  }

  return new Set(configured.map((provider) => normalizeString(provider)).filter(Boolean));
};

const getAvailableProviderModels = ({ appConfig, modelsConfig }) => {
  const allowedProviders = getAllowedProviders(appConfig);
  const providerEntries = [];

  for (const [provider, models] of Object.entries(modelsConfig ?? {})) {
    if (provider === EModelEndpoint.agents || isAssistantsEndpoint(provider)) {
      continue;
    }
    if (allowedProviders && !allowedProviders.has(provider)) {
      continue;
    }

    const filteredModels = Array.isArray(models)
      ? models.filter((model) => typeof model === 'string' && model.trim() !== '')
      : [];

    if (filteredModels.length === 0) {
      continue;
    }

    providerEntries.push({ provider, models: filteredModels });
  }

  providerEntries.sort((left, right) => left.provider.localeCompare(right.provider));
  return providerEntries;
};

const filterProviderModelsForClassification = ({
  availableProviderModels,
  policy,
  classification,
}) =>
  availableProviderModels.reduce((entries, entry) => {
    const models = entry.models.filter((model) =>
      isAllowedClassificationModel(policy, entry.provider, model, classification),
    );
    if (models.length > 0) {
      entries.push({ provider: entry.provider, models });
    }
    return entries;
  }, []);

const createClassificationModelError = (classification) => {
  const error = new Error(
    `No Agent Builder model is configured for data classification "${classification}"`,
  );
  error.code = 'AGENT_BUILDER_MODEL_UNAVAILABLE_FOR_CLASSIFICATION';
  error.statusCode = 409;
  return error;
};

const resolveProviderModel = ({ configuredProvider, configuredModel, availableProviderModels }) => {
  const fallbackEntry = availableProviderModels[0];
  if (!fallbackEntry) {
    return {
      provider: configuredProvider,
      model: configuredModel,
      providerFallback: false,
      modelFallback: false,
    };
  }

  const matchingProviderEntry = availableProviderModels.find(
    (entry) => entry.provider === configuredProvider,
  );
  const resolvedProviderEntry = matchingProviderEntry ?? fallbackEntry;
  const providerFallback = resolvedProviderEntry.provider !== configuredProvider;

  const resolvedModel =
    configuredModel && resolvedProviderEntry.models.includes(configuredModel)
      ? configuredModel
      : resolvedProviderEntry.models[0];

  return {
    provider: resolvedProviderEntry.provider,
    model: resolvedModel,
    providerFallback,
    modelFallback: resolvedModel !== configuredModel,
  };
};

const resolveClassificationCompatibleModel = ({
  configuredProvider,
  configuredModel,
  availableProviderModels,
  policy,
  classification,
}) => {
  const compatibleProviderModels = filterProviderModelsForClassification({
    availableProviderModels,
    policy,
    classification,
  });
  if (compatibleProviderModels.length === 0) {
    throw createClassificationModelError(classification);
  }
  return resolveProviderModel({
    configuredProvider,
    configuredModel,
    availableProviderModels: compatibleProviderModels,
  });
};

const invalidateAgentBuilderConfigCache = async () => {
  const configStore = getConfigStore();
  const appConfigStore = getAppConfigStore();

  await Promise.allSettled([
    configStore.delete(CacheKeys.STARTUP_CONFIG),
    typeof appConfigStore.clear === 'function' ? appConfigStore.clear() : Promise.resolve(false),
  ]);
};

const getPersistedAgentBuilderDefaults = async () => {
  const doc = await AgentBuilderConfig.findOne({ singletonKey: 'default' }).lean();
  return normalizeAgentBuilderDefaults(doc);
};

const getModelPolicyAgentBuilderDefaults = async ({ req, appConfig, allowUnavailable = false }) => {
  if (!appConfig?.config?.modelPolicy) {
    return null;
  }

  const resolveAssignment = allowUnavailable
    ? getAvailableModelAssignment
    : getEffectiveModelAssignment;
  const [builder, runtime, translation] = await Promise.all([
    resolveAssignment({ req, appConfig, assignmentKey: 'agent_builder_describe' }),
    resolveAssignment({
      req,
      appConfig,
      assignmentKey: 'agent_builder_runtime',
      fallbackAssignmentKey: 'work_default',
    }),
    resolveAssignment({ req, appConfig, assignmentKey: 'agent_translation' }),
  ]);

  return {
    builderProvider: builder?.model.endpoint,
    builderModel: builder?.model.model,
    runtimeProvider: runtime?.model.endpoint,
    runtimeModel: runtime?.model.model,
    translationProvider: translation?.model.endpoint,
    translationModel: translation?.model.model,
    showModelPickerToAdmins: false,
    builderProviderFallback: false,
    builderModelFallback: false,
    runtimeProviderFallback: false,
    runtimeModelFallback: false,
    translationProviderFallback: false,
    translationModelFallback: false,
    builderReasoningEffort: builder?.assignment.preset.reasoningEffort,
    runtimeReasoningEffort: runtime?.assignment.preset.reasoningEffort,
    runtimeAllowUserReasoningOverride: runtime?.assignment.preset.allowUserReasoningOverride,
    translationReasoningEffort: translation?.assignment.preset.reasoningEffort,
    builderAssignment: builder,
  };
};

const getResolvedAgentBuilderDefaults = async ({ req, allowUnavailable = false }) => {
  const [persistedSettings, appConfig] = await Promise.all([
    getPersistedAgentBuilderDefaults(),
    req?.config
      ? Promise.resolve(req.config)
      : getAppConfig({
          role: req?.user?.role,
          userId: req?.user?.id,
          tenantId: req?.user?.tenantId,
        }),
  ]);
  const modelPolicyDefaults = await getModelPolicyAgentBuilderDefaults({
    req,
    appConfig,
    allowUnavailable,
  });
  if (modelPolicyDefaults) {
    const { builderAssignment: _builderAssignment, ...defaults } = modelPolicyDefaults;
    return defaults;
  }
  const modelsConfig = await getModelsConfigForRequest(req, appConfig);
  const availableProviderModels = getAvailableProviderModels({ appConfig, modelsConfig });

  const resolvedBuilder = resolveProviderModel({
    configuredProvider: persistedSettings.builderProvider,
    configuredModel: persistedSettings.builderModel,
    availableProviderModels,
  });
  const resolvedRuntime = resolveProviderModel({
    configuredProvider: persistedSettings.runtimeProvider,
    configuredModel: persistedSettings.runtimeModel,
    availableProviderModels,
  });
  const hasConfiguredTranslationDefaults =
    persistedSettings.translationProvider !== '' || persistedSettings.translationModel !== '';
  const resolvedTranslation = hasConfiguredTranslationDefaults
    ? resolveProviderModel({
        configuredProvider: persistedSettings.translationProvider,
        configuredModel: persistedSettings.translationModel,
        availableProviderModels,
      })
    : {
        provider: '',
        model: '',
        providerFallback: false,
        modelFallback: false,
      };

  return {
    builderProvider: resolvedBuilder.provider,
    builderModel: resolvedBuilder.model,
    runtimeProvider: resolvedRuntime.provider,
    runtimeModel: resolvedRuntime.model,
    translationProvider: resolvedTranslation.provider,
    translationModel: resolvedTranslation.model,
    showModelPickerToAdmins: persistedSettings.showModelPickerToAdmins,
    builderProviderFallback: resolvedBuilder.providerFallback,
    builderModelFallback: resolvedBuilder.modelFallback,
    runtimeProviderFallback: resolvedRuntime.providerFallback,
    runtimeModelFallback: resolvedRuntime.modelFallback,
    translationProviderFallback: resolvedTranslation.providerFallback,
    translationModelFallback: resolvedTranslation.modelFallback,
  };
};

const getClassificationResolutionContext = async ({ req, classification }) => {
  const normalizedClassification = normalizeClassification(classification);
  const [persistedSettings, appConfig, policiesConfig] = await Promise.all([
    getPersistedAgentBuilderDefaults(),
    req?.config
      ? Promise.resolve(req.config)
      : getAppConfig({
          role: req?.user?.role,
          userId: req?.user?.id,
          tenantId: req?.user?.tenantId,
        }),
    getClassificationPoliciesConfig(),
  ]);
  const modelPolicyDefaults = await getModelPolicyAgentBuilderDefaults({ req, appConfig });
  const modelsConfig = await getModelsConfigForRequest(req, appConfig);
  const availableProviderModels = getAvailableProviderModels({ appConfig, modelsConfig });
  const policy = getClassificationPolicy(policiesConfig, normalizedClassification);

  return {
    classification: normalizedClassification,
    persistedSettings: modelPolicyDefaults ?? persistedSettings,
    appConfig,
    availableProviderModels,
    policy,
  };
};

const getResolvedAgentBuilderTranslationDefaults = async ({ req, classification }) => {
  const context = await getClassificationResolutionContext({ req, classification });
  const hasConfiguredTranslationDefaults =
    context.persistedSettings.translationProvider !== '' ||
    context.persistedSettings.translationModel !== '';

  if (!hasConfiguredTranslationDefaults) {
    return {
      translationProvider: '',
      translationModel: '',
      translationProviderFallback: false,
      translationModelFallback: false,
    };
  }

  const resolved = resolveClassificationCompatibleModel({
    configuredProvider: context.persistedSettings.translationProvider,
    configuredModel: context.persistedSettings.translationModel,
    availableProviderModels: context.availableProviderModels,
    policy: context.policy,
    classification: context.classification,
  });

  return {
    translationProvider: resolved.provider,
    translationModel: resolved.model,
    translationProviderFallback: resolved.providerFallback,
    translationModelFallback: resolved.modelFallback,
  };
};

const getManifestRuntimeDefaults = (context) => {
  const resolved = resolveClassificationCompatibleModel({
    configuredProvider: context.persistedSettings.runtimeProvider,
    configuredModel: context.persistedSettings.runtimeModel,
    availableProviderModels: context.availableProviderModels,
    policy: context.policy,
    classification: context.classification,
  });
  return { provider: resolved.provider, model: resolved.model };
};

const getManifestMaxRecursionLimit = (context) => {
  const configuredLimit = context.appConfig?.endpoints?.[EModelEndpoint.agents]?.maxRecursionLimit;
  if (!Number.isInteger(configuredLimit) || configuredLimit <= 0) {
    return AGENT_DRAFT_V1_MAX_RECURSION_LIMIT;
  }
  return Math.min(configuredLimit, AGENT_DRAFT_V1_MAX_RECURSION_LIMIT);
};

const assertManifestBuilderModelAvailable = (context) => {
  resolveClassificationCompatibleModel({
    configuredProvider: context.persistedSettings.builderProvider,
    configuredModel: context.persistedSettings.builderModel,
    availableProviderModels: context.availableProviderModels,
    policy: context.policy,
    classification: context.classification,
  });
};

const checkUsePermission = ({ req, permissionType }) =>
  checkAccess({
    req,
    user: req.user,
    permissionType,
    permissions: [Permissions.USE],
    getRoleByName: db.getRoleByName,
  });

const getManifestCapabilities = async (context, req) => {
  const configuredCapabilities = new Set(
    context.appConfig?.endpoints?.[EModelEndpoint.agents]?.capabilities ?? [],
  );
  const [canRunCode, canSearchWeb, canSearchFiles, canUseSkills] = await Promise.all([
    configuredCapabilities.has(AgentCapabilities.execute_code)
      ? checkUsePermission({ req, permissionType: PermissionTypes.RUN_CODE })
      : false,
    configuredCapabilities.has(AgentCapabilities.web_search)
      ? checkUsePermission({ req, permissionType: PermissionTypes.WEB_SEARCH })
      : false,
    configuredCapabilities.has(AgentCapabilities.file_search)
      ? checkUsePermission({ req, permissionType: PermissionTypes.FILE_SEARCH })
      : false,
    configuredCapabilities.has(AgentCapabilities.skills)
      ? checkUsePermission({ req, permissionType: PermissionTypes.SKILLS })
      : false,
  ]);
  const permissionByCapability = {
    [AgentCapabilities.execute_code]: canRunCode,
    [AgentCapabilities.web_search]: canSearchWeb,
    [AgentCapabilities.file_search]: canSearchFiles,
    [AgentCapabilities.skills]: canUseSkills,
  };
  const isAvailable = (capability) =>
    configuredCapabilities.has(capability) &&
    (permissionByCapability[capability] ?? true) &&
    isAllowedClassificationToolSet(context.policy, [capability]);
  const artifactsAvailable = isAvailable(AgentCapabilities.artifacts);

  return {
    execute_code: isAvailable(AgentCapabilities.execute_code),
    web_search: isAvailable(AgentCapabilities.web_search),
    file_search: isAvailable(AgentCapabilities.file_search),
    artifact_modes: artifactsAvailable
      ? ['disabled', 'default', 'shadcnui', 'custom']
      : ['disabled'],
    end_after_tools: configuredCapabilities.has(AgentCapabilities.end_after_tools),
    hide_sequential_outputs: configuredCapabilities.has(AgentCapabilities.hide_sequential_outputs),
    tools: configuredCapabilities.has(AgentCapabilities.tools),
    actions:
      configuredCapabilities.has(AgentCapabilities.actions) && context.policy.allowActions === true,
    deferred_tools: configuredCapabilities.has(AgentCapabilities.deferred_tools),
    programmatic_tools: configuredCapabilities.has(AgentCapabilities.programmatic_tools),
    skills: isAvailable(AgentCapabilities.skills),
    subagents: configuredCapabilities.has(AgentCapabilities.subagents),
    chain: configuredCapabilities.has(AgentCapabilities.chain),
    routed_relationships: true,
  };
};

const createCatalogItem = ({ ref, label, description, ...rest }) => ({
  ref,
  label: normalizeCatalogText(label, 200) ?? ref,
  ...(normalizeCatalogText(description) ? { description: normalizeCatalogText(description) } : {}),
  ...rest,
});

const buildCategoryCatalog = async () => {
  const categories = await getAllCategories();
  return categories
    .filter((category) => category?.isActive !== false && typeof category?.value === 'string')
    .map((category) =>
      createCatalogItem({
        ref: toCatalogRef('category', category.value),
        label: category.label ?? category.value,
        description: category.description,
      }),
    );
};

const buildIconCatalog = () =>
  AGENT_BUILDER_ICON_KEYS.map((key) =>
    createCatalogItem({
      ref: toCatalogRef('icon', key),
      label: key.replaceAll('-', ' '),
    }),
  );

const getToolDescription = (definition) =>
  definition?.function?.description ?? definition?.description;

const buildToolCatalog = () => [];

const getMCPToolNames = (serverName, config) => {
  if (typeof config?.tools === 'string') {
    return config.tools
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean);
  }
  const suffix = `${Constants.mcp_delimiter}${serverName}`;
  return Object.keys(config?.availableTools ?? {}).map((key) =>
    key.endsWith(suffix) ? key.slice(0, -suffix.length) : key,
  );
};

const buildMCPToolCatalog = async ({ req, policy }) => {
  if (!(await userCanUseMCPServers(req?.user))) {
    return [];
  }

  const configs = await resolveAllMcpConfigs(req.user.id, req.user);
  return Object.entries(configs).flatMap(([serverName, config]) =>
    getMCPToolNames(serverName, config).reduce((items, toolName) => {
      const canonicalTool = `${toolName}${Constants.mcp_delimiter}${serverName}`;
      if (!isAllowedClassificationToolSet(policy, [canonicalTool])) {
        return items;
      }
      const availableDefinition = config?.availableTools?.[canonicalTool];
      const serverRef = toCatalogRef('mcp-server', serverName);
      const toolRef = `mcp:${encodeURIComponent(serverName)}:${encodeURIComponent(toolName)}`;
      items.push(
        createCatalogItem({
          ref: toolRef,
          server_ref: serverRef,
          tool_ref: toolRef,
          label: availableDefinition?.function?.name ?? toolName,
          description: getToolDescription(availableDefinition) ?? config?.description,
        }),
      );
      return items;
    }, []),
  );
};

const buildSkillCatalog = async ({ req, policy, executeCodeAvailable }) => {
  const accessibleIds = await findAccessibleResources({
    userId: req.user.id,
    role: req.user.role,
    resourceType: ResourceType.SKILL,
    requiredPermissions: PermissionBits.VIEW,
  });
  if (accessibleIds.length === 0) {
    return { items: [], availableCount: 0, countIsExact: true };
  }

  const executeCodeAllowed =
    executeCodeAvailable === true && isAllowedClassificationToolSet(policy, [Tools.execute_code]);
  const items = [];
  let cursor = null;
  let countIsExact = false;
  let pageCount = 0;

  while (pageCount < MAX_AGENT_BUILDER_SKILL_CATALOG_PAGES) {
    const result = await db.listSkillsByAccess({
      accessibleIds,
      limit: AGENT_BUILDER_SKILL_CATALOG_PAGE_SIZE,
      cursor,
    });
    pageCount += 1;

    for (const skill of result.skills) {
      if (
        skill.disableModelInvocation === true ||
        (skill.requiredCapabilities?.includes('execute_code') && !executeCodeAllowed) ||
        !isAllowedClassificationToolSet(policy, skill.allowedTools ?? [])
      ) {
        continue;
      }
      items.push(
        createCatalogItem({
          ref: toCatalogRef('skill', skill._id.toString()),
          label: skill.displayTitle ?? skill.name,
          description: skill.description,
          required_capabilities: skill.requiredCapabilities ?? [],
        }),
      );
    }

    if (!result.has_more) {
      countIsExact = true;
      break;
    }
    if (!result.after || result.after === cursor) {
      break;
    }
    cursor = result.after;
  }

  return { items, availableCount: items.length, countIsExact };
};

const buildSubagentCatalog = async ({ req, classification }) => {
  const accessibleIds = await findAccessibleResources({
    userId: req.user.id,
    role: req.user.role,
    resourceType: ResourceType.AGENT,
    requiredPermissions: PermissionBits.VIEW,
  });
  if (accessibleIds.length === 0) {
    return { items: [], availableCount: 0 };
  }

  const result = await getListAgentsByAccess({
    accessibleIds,
    otherParams: {
      dataClassification: classification,
      'governance.status': { $nin: ['archived', 'disabled', 'deleted'] },
    },
    limit: 100,
    page: 1,
  });
  const items = (result.data ?? []).map((agent) =>
    createCatalogItem({
      ref: toCatalogRef('agent', agent.id),
      label: agent.name_en ?? agent.name ?? agent.id,
      description: agent.description_en ?? agent.description,
      data_classification: classification,
    }),
  );
  return {
    items,
    availableCount: result.pagination?.totalItems ?? items.length,
  };
};

const catalogItemMatchesSearch = (item, query) => {
  const normalizedQuery = query.toLocaleLowerCase();
  return [item.ref, item.label, item.description].some(
    (value) => typeof value === 'string' && value.toLocaleLowerCase().includes(normalizedQuery),
  );
};

const boundCatalogSearchResults = ({ items, query, limit, truncated = false }) => {
  const matchingItems = sortCatalogItems(
    items.filter((item) => catalogItemMatchesSearch(item, query)),
  );
  return {
    items: matchingItems.slice(0, limit),
    truncated: truncated || matchingItems.length > limit,
  };
};

const searchSkillCatalog = async ({ req, policy, executeCodeAvailable, query, limit }) => {
  const accessibleIds = await findAccessibleResources({
    userId: req.user.id,
    role: req.user.role,
    resourceType: ResourceType.SKILL,
    requiredPermissions: PermissionBits.VIEW,
  });
  if (accessibleIds.length === 0) {
    return { items: [], truncated: false };
  }

  const executeCodeAllowed =
    executeCodeAvailable === true && isAllowedClassificationToolSet(policy, [Tools.execute_code]);
  const items = [];
  let cursor = null;
  let pageCount = 0;
  let hasMore = false;

  while (pageCount < MAX_AGENT_BUILDER_SKILL_CATALOG_PAGES && items.length <= limit) {
    const result = await db.listSkillsByAccess({
      accessibleIds,
      search: query,
      limit: AGENT_BUILDER_SKILL_CATALOG_PAGE_SIZE,
      cursor,
    });
    pageCount += 1;

    for (const skill of result.skills) {
      if (
        skill.disableModelInvocation === true ||
        (skill.requiredCapabilities?.includes('execute_code') && !executeCodeAllowed) ||
        !isAllowedClassificationToolSet(policy, skill.allowedTools ?? [])
      ) {
        continue;
      }
      items.push(
        createCatalogItem({
          ref: toCatalogRef('skill', skill._id.toString()),
          label: skill.displayTitle ?? skill.name,
          description: skill.description,
          required_capabilities: skill.requiredCapabilities ?? [],
        }),
      );
      if (items.length > limit) {
        break;
      }
    }

    hasMore = result.has_more === true;
    if (!hasMore || !result.after || result.after === cursor) {
      break;
    }
    cursor = result.after;
  }

  return {
    items: sortCatalogItems(items).slice(0, limit),
    truncated: hasMore || items.length > limit,
  };
};

const escapeCatalogSearchRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const searchSubagentCatalog = async ({ req, classification, query, limit }) => {
  const accessibleIds = await findAccessibleResources({
    userId: req.user.id,
    role: req.user.role,
    resourceType: ResourceType.AGENT,
    requiredPermissions: PermissionBits.VIEW,
  });
  if (accessibleIds.length === 0) {
    return { items: [], truncated: false };
  }

  const searchPattern = new RegExp(escapeCatalogSearchRegex(query), 'i');
  const result = await getListAgentsByAccess({
    accessibleIds,
    otherParams: {
      dataClassification: classification,
      'governance.status': { $nin: ['archived', 'disabled', 'deleted'] },
      $or: [
        { name: searchPattern },
        { name_en: searchPattern },
        { name_fr: searchPattern },
        { description: searchPattern },
        { description_en: searchPattern },
        { description_fr: searchPattern },
      ],
    },
    limit,
    page: 1,
  });
  const items = (result.data ?? []).map((agent) =>
    createCatalogItem({
      ref: toCatalogRef('agent', agent.id),
      label: agent.name_en ?? agent.name ?? agent.id,
      description: agent.description_en ?? agent.description,
      data_classification: classification,
    }),
  );
  return {
    items: sortCatalogItems(items),
    truncated: (result.pagination?.totalItems ?? items.length) > items.length,
  };
};

const searchAgentBuilderCatalog = async ({
  req,
  classification,
  kind,
  query,
  limit = MAX_AGENT_BUILDER_CATALOG_SEARCH_RESULTS,
}) => {
  if (!req?.user?.id) {
    throw new Error('Authenticated user is required to search Agent Builder catalogs');
  }

  const normalizedQuery = normalizeString(query);
  if (!normalizedQuery) {
    return {
      data_classification: normalizeClassification(classification),
      kind,
      query: normalizedQuery,
      items: [],
      truncated: false,
    };
  }

  const boundedLimit = Math.min(
    Math.max(1, Number.parseInt(limit, 10) || MAX_AGENT_BUILDER_CATALOG_SEARCH_RESULTS),
    MAX_AGENT_BUILDER_CATALOG_SEARCH_RESULTS,
  );
  const context = await getClassificationResolutionContext({ req, classification });
  assertManifestBuilderModelAvailable(context);
  const capabilities = await getManifestCapabilities(context, req);
  let result = { items: [], truncated: false };

  if (kind === 'category') {
    result = boundCatalogSearchResults({
      items: await buildCategoryCatalog(),
      query: normalizedQuery,
      limit: boundedLimit,
    });
  } else if (kind === 'icon') {
    result = boundCatalogSearchResults({
      items: buildIconCatalog(),
      query: normalizedQuery,
      limit: boundedLimit,
    });
  } else if (kind === 'tool' && capabilities.tools) {
    result = boundCatalogSearchResults({
      items: buildToolCatalog(),
      query: normalizedQuery,
      limit: boundedLimit,
    });
  } else if (kind === 'mcp_tool' && capabilities.tools) {
    result = boundCatalogSearchResults({
      items: await buildMCPToolCatalog({ req, policy: context.policy }),
      query: normalizedQuery,
      limit: boundedLimit,
    });
  } else if (kind === 'skill' && capabilities.skills) {
    result = await searchSkillCatalog({
      req,
      policy: context.policy,
      executeCodeAvailable: capabilities.execute_code,
      query: normalizedQuery,
      limit: boundedLimit,
    });
  } else if (
    kind === 'subagent' &&
    (capabilities.subagents || capabilities.routed_relationships || capabilities.chain)
  ) {
    result = await searchSubagentCatalog({
      req,
      classification: context.classification,
      query: normalizedQuery,
      limit: boundedLimit,
    });
  }

  return {
    data_classification: context.classification,
    kind,
    query: normalizedQuery,
    items: result.items,
    truncated: result.truncated,
  };
};

const getRequestedCatalogReferences = (bundle) => {
  const references = {
    categories: new Set(),
    icons: new Set(),
    tools: new Set(),
    mcp_tools: new Set(),
    skills: new Set(),
    subagents: new Set(),
  };

  for (const draft of bundle.drafts) {
    if (draft.catalog.category?.ref) {
      references.categories.add(draft.catalog.category.ref);
    }
    if (draft.direct.visual_identity.icon_ref) {
      references.icons.add(draft.direct.visual_identity.icon_ref);
    }
    for (const reference of draft.catalog.tool_refs) {
      references.tools.add(reference.ref);
    }
    for (const reference of draft.catalog.mcp_tool_refs) {
      references.mcp_tools.add(`${reference.server_ref}|${reference.tool_ref}`);
    }
    for (const reference of draft.catalog.skills.refs) {
      references.skills.add(reference.ref);
    }
    for (const reference of draft.catalog.subagents.refs) {
      references.subagents.add(reference.ref);
    }
  }

  for (const relationship of bundle.relationships) {
    if (relationship.to.kind === 'existing_agent') {
      references.subagents.add(relationship.to.ref);
    }
  }

  return references;
};

const buildRequestedSkillCatalog = async ({ req, policy, executeCodeAvailable, requestedRefs }) => {
  const requestedIds = new Set(
    [...requestedRefs].map((ref) => fromCatalogRef('skill', ref)).filter(Boolean),
  );
  if (requestedIds.size === 0) {
    return [];
  }

  const accessibleIds = await findAccessibleResources({
    userId: req.user.id,
    role: req.user.role,
    resourceType: ResourceType.SKILL,
    requiredPermissions: PermissionBits.VIEW,
  });
  const requestedAccessibleIds = accessibleIds.filter((id) => requestedIds.has(id.toString()));
  if (requestedAccessibleIds.length === 0) {
    return [];
  }

  const executeCodeAllowed =
    executeCodeAvailable === true && isAllowedClassificationToolSet(policy, [Tools.execute_code]);
  const result = await db.listSkillsByAccess({
    accessibleIds: requestedAccessibleIds,
    limit: Math.min(requestedAccessibleIds.length, 100),
    cursor: null,
  });
  return result.skills.reduce((items, skill) => {
    if (
      skill.disableModelInvocation === true ||
      (skill.requiredCapabilities?.includes('execute_code') && !executeCodeAllowed) ||
      !isAllowedClassificationToolSet(policy, skill.allowedTools ?? [])
    ) {
      return items;
    }
    items.push(
      createCatalogItem({
        ref: toCatalogRef('skill', skill._id.toString()),
        label: skill.displayTitle ?? skill.name,
        description: skill.description,
        required_capabilities: skill.requiredCapabilities ?? [],
      }),
    );
    return items;
  }, []);
};

const buildRequestedSubagentCatalog = async ({ req, classification, requestedRefs }) => {
  const requestedIds = [...requestedRefs]
    .map((ref) => fromCatalogRef('agent', ref))
    .filter(Boolean);
  if (requestedIds.length === 0) {
    return [];
  }

  const accessibleIds = await findAccessibleResources({
    userId: req.user.id,
    role: req.user.role,
    resourceType: ResourceType.AGENT,
    requiredPermissions: PermissionBits.VIEW,
  });
  if (accessibleIds.length === 0) {
    return [];
  }

  const result = await getListAgentsByAccess({
    accessibleIds,
    otherParams: {
      id: { $in: requestedIds },
      dataClassification: classification,
      'governance.status': { $nin: ['archived', 'disabled', 'deleted'] },
    },
    limit: Math.min(requestedIds.length, 100),
    page: 1,
  });
  return (result.data ?? []).map((agent) =>
    createCatalogItem({
      ref: toCatalogRef('agent', agent.id),
      label: agent.name_en ?? agent.name ?? agent.id,
      description: agent.description_en ?? agent.description,
      data_classification: classification,
    }),
  );
};

const mergeRequestedCatalogItems = ({
  currentItems,
  requestedItems,
  requestedKeys,
  key,
  limit,
}) => {
  const requestedByKey = new Map(
    requestedItems.filter((item) => requestedKeys.has(key(item))).map((item) => [key(item), item]),
  );
  const merged = sortCatalogItems([...requestedByKey.values()]).slice(0, limit);
  const seen = new Set(merged.map(key));
  for (const item of currentItems) {
    if (merged.length >= limit) {
      break;
    }
    const itemKey = key(item);
    if (seen.has(itemKey)) {
      continue;
    }
    seen.add(itemKey);
    merged.push(item);
  }
  return sortCatalogItems(merged);
};

const hydrateAgentBuilderManifestForBundle = async ({ req, bundle, manifest }) => {
  const parsedBundle = agentDraftBundleV1Schema.parse(bundle);
  const parsedManifest = agentBuilderCapabilityManifestV1Schema.parse(manifest);
  const requested = getRequestedCatalogReferences(parsedBundle);
  const missing = {
    categories: new Set(
      [...requested.categories].filter(
        (ref) => !parsedManifest.categories.some((item) => item.ref === ref),
      ),
    ),
    icons: new Set(
      [...requested.icons].filter((ref) => !parsedManifest.icons.some((item) => item.ref === ref)),
    ),
    tools: new Set(
      [...requested.tools].filter((ref) => !parsedManifest.tools.some((item) => item.ref === ref)),
    ),
    mcp_tools: new Set(
      [...requested.mcp_tools].filter(
        (ref) =>
          !parsedManifest.mcp_tools.some((item) => `${item.server_ref}|${item.tool_ref}` === ref),
      ),
    ),
    skills: new Set(
      [...requested.skills].filter(
        (ref) => !parsedManifest.skills.some((item) => item.ref === ref),
      ),
    ),
    subagents: new Set(
      [...requested.subagents].filter(
        (ref) => !parsedManifest.subagents.some((item) => item.ref === ref),
      ),
    ),
  };
  if (Object.values(missing).every((refs) => refs.size === 0)) {
    return {
      manifest: parsedManifest,
      exactCatalogKeys: new Set(),
    };
  }

  const context = await getClassificationResolutionContext({
    req,
    classification: parsedManifest.data_classification,
  });
  const capabilities = parsedManifest.capabilities;
  const [categories, tools, mcpTools, skills, subagents] = await Promise.all([
    missing.categories.size > 0 ? buildCategoryCatalog() : [],
    missing.tools.size > 0 && capabilities.tools ? buildToolCatalog() : [],
    missing.mcp_tools.size > 0 && capabilities.tools
      ? buildMCPToolCatalog({ req, policy: context.policy })
      : [],
    missing.skills.size > 0 && capabilities.skills
      ? buildRequestedSkillCatalog({
          req,
          policy: context.policy,
          executeCodeAvailable: capabilities.execute_code,
          requestedRefs: missing.skills,
        })
      : [],
    missing.subagents.size > 0 &&
    (capabilities.subagents || capabilities.routed_relationships || capabilities.chain)
      ? buildRequestedSubagentCatalog({
          req,
          classification: parsedManifest.data_classification,
          requestedRefs: missing.subagents,
        })
      : [],
  ]);
  const hydrated = structuredClone(parsedManifest);
  const assignCatalog = (catalogKey, items) => {
    hydrated[catalogKey] = items;
    hydrated.catalog_status[catalogKey].included_count = items.length;
  };

  assignCatalog(
    'categories',
    mergeRequestedCatalogItems({
      currentItems: parsedManifest.categories,
      requestedItems: categories,
      requestedKeys: requested.categories,
      key: (item) => item.ref,
      limit: 100,
    }),
  );
  assignCatalog(
    'icons',
    mergeRequestedCatalogItems({
      currentItems: parsedManifest.icons,
      requestedItems: buildIconCatalog(),
      requestedKeys: requested.icons,
      key: (item) => item.ref,
      limit: 100,
    }),
  );
  assignCatalog(
    'tools',
    mergeRequestedCatalogItems({
      currentItems: parsedManifest.tools,
      requestedItems: tools,
      requestedKeys: requested.tools,
      key: (item) => item.ref,
      limit: 200,
    }),
  );
  assignCatalog(
    'mcp_tools',
    mergeRequestedCatalogItems({
      currentItems: parsedManifest.mcp_tools,
      requestedItems: mcpTools,
      requestedKeys: requested.mcp_tools,
      key: (item) => `${item.server_ref}|${item.tool_ref}`,
      limit: 200,
    }),
  );
  assignCatalog(
    'skills',
    mergeRequestedCatalogItems({
      currentItems: parsedManifest.skills,
      requestedItems: skills,
      requestedKeys: requested.skills,
      key: (item) => item.ref,
      limit: 100,
    }),
  );
  assignCatalog(
    'subagents',
    mergeRequestedCatalogItems({
      currentItems: parsedManifest.subagents,
      requestedItems: subagents,
      requestedKeys: requested.subagents,
      key: (item) => item.ref,
      limit: 100,
    }),
  );

  return {
    manifest: agentBuilderCapabilityManifestV1Schema.parse(hydrated),
    exactCatalogKeys: new Set(
      Object.entries(missing)
        .filter(([, refs]) => refs.size > 0)
        .map(([catalogKey]) => catalogKey),
    ),
  };
};

const applyAvailableCount = (catalog, availableCount, countIsExact = true) => ({
  ...catalog,
  status: {
    available_count: Math.max(availableCount, catalog.items.length),
    included_count: catalog.items.length,
    truncated: !countIsExact || availableCount > catalog.items.length,
    count_is_exact: countIsExact,
  },
});

const buildAgentBuilderCapabilityManifest = async ({ req, classification }) => {
  if (!req?.user?.id) {
    throw new Error('Authenticated user is required to build the Agent Builder manifest');
  }

  const context = await getClassificationResolutionContext({ req, classification });
  assertManifestBuilderModelAvailable(context);
  const manifestCapabilities = await getManifestCapabilities(context, req);
  const [categories, tools, mcpTools, skillsResult, subagentsResult] = await Promise.all([
    buildCategoryCatalog(),
    manifestCapabilities.tools ? buildToolCatalog() : [],
    manifestCapabilities.tools ? buildMCPToolCatalog({ req, policy: context.policy }) : [],
    manifestCapabilities.skills
      ? buildSkillCatalog({
          req,
          policy: context.policy,
          executeCodeAvailable: manifestCapabilities.execute_code,
        })
      : { items: [], availableCount: 0, countIsExact: true },
    manifestCapabilities.subagents ||
    manifestCapabilities.routed_relationships ||
    manifestCapabilities.chain
      ? buildSubagentCatalog({ req, classification: context.classification })
      : { items: [], availableCount: 0 },
  ]);
  const boundedCategories = boundCatalog(categories);
  const boundedIcons = boundCatalog(buildIconCatalog());
  const boundedTools = boundCatalog(tools);
  const boundedMCPTools = boundCatalog(mcpTools);
  const boundedSkills = applyAvailableCount(
    boundCatalog(skillsResult.items),
    skillsResult.availableCount,
    skillsResult.countIsExact,
  );
  const boundedSubagents = applyAvailableCount(
    boundCatalog(subagentsResult.items),
    subagentsResult.availableCount,
  );

  const manifest = {
    schema_version: AGENT_BUILDER_CAPABILITY_MANIFEST_V1_VERSION,
    data_classification: context.classification,
    runtime_defaults: getManifestRuntimeDefaults(context),
    builder_models: filterProviderModelsForClassification({
      availableProviderModels: context.availableProviderModels,
      policy: context.policy,
      classification: context.classification,
    }).map((entry) => ({
      provider: entry.provider,
      models: entry.models.slice(0, 200),
    })),
    capabilities: manifestCapabilities,
    categories: boundedCategories.items,
    icons: boundedIcons.items,
    tools: boundedTools.items,
    mcp_tools: boundedMCPTools.items,
    skills: boundedSkills.items,
    subagents: boundedSubagents.items,
    catalog_status: {
      categories: boundedCategories.status,
      icons: boundedIcons.status,
      tools: boundedTools.status,
      mcp_tools: boundedMCPTools.status,
      skills: boundedSkills.status,
      subagents: boundedSubagents.status,
    },
    constraints: {
      graph_creation_supported:
        manifestCapabilities.routed_relationships ||
        manifestCapabilities.subagents ||
        manifestCapabilities.chain,
      post_create_resources_supported: true,
      max_recursion_limit: getManifestMaxRecursionLimit(context),
      notes: [
        'Provider and model are governed defaults and are not authored by the model.',
        'Image uploads, resource attachment, action authentication, sharing, and publication occur after creation.',
        'A catalog count with count_is_exact false is a scanned lower bound; truncated remains true so unresolved refs require search.',
      ],
    },
  };

  return agentBuilderCapabilityManifestV1Schema.parse(enforceManifestPromptBudget(manifest));
};

const resolutionIssue = ({ code, path, message }) => ({
  code,
  severity: 'error',
  path,
  message,
  requires_user_action: true,
});

const getMissingResolutionStatus = ({
  manifest,
  catalogKey,
  ref,
  exactCatalogKeys,
  searchSelector = false,
}) => {
  if (searchSelector || ref.startsWith('search:')) {
    return 'requires_catalog_search';
  }
  if (exactCatalogKeys.has(catalogKey)) {
    return 'unresolved';
  }
  return manifest.catalog_status[catalogKey].truncated ? 'requires_catalog_search' : 'unresolved';
};

const addMissingReference = ({
  manifest,
  resolutions,
  issues,
  kind,
  ref,
  label,
  catalogKey,
  path,
  exactCatalogKeys,
  searchSelector,
}) => {
  const status = getMissingResolutionStatus({
    manifest,
    catalogKey,
    ref,
    exactCatalogKeys,
    searchSelector,
  });
  resolutions.push({
    kind,
    ref,
    status,
    path,
    ...(label ? { label } : {}),
    reason:
      status === 'requires_catalog_search'
        ? 'The permission-filtered prompt catalog was truncated; search or select this resource explicitly.'
        : 'The reference is not present in the permission- and classification-filtered catalog.',
  });
  issues.push(
    resolutionIssue({
      code:
        status === 'requires_catalog_search'
          ? 'AGENT_BUILDER_CATALOG_SEARCH_REQUIRED'
          : 'AGENT_BUILDER_REFERENCE_UNRESOLVED',
      path,
      message:
        status === 'requires_catalog_search'
          ? `Catalog search is required to resolve ${ref}`
          : `Reference is unavailable: ${ref}`,
    }),
  );
};

const addResolvedReference = ({ resolutions, kind, ref, resolvedRef, label }) => {
  resolutions.push({
    kind,
    ref,
    status: 'resolved',
    resolved_ref: resolvedRef,
    ...(label ? { label } : {}),
  });
};

const addCapabilityBlockedReference = ({ resolutions, issues, kind, ref, path, message }) => {
  resolutions.push({
    kind,
    ref,
    status: 'capability_blocked',
    reason: message,
  });
  issues.push(
    resolutionIssue({
      code: 'AGENT_BUILDER_CAPABILITY_UNAVAILABLE',
      path,
      message,
    }),
  );
};

const validateToolOptionsCapabilities = ({ options, capabilities, issues, path }) => {
  let valid = true;
  if (options?.defer_loading === true && capabilities.deferred_tools !== true) {
    issues.push(
      resolutionIssue({
        code: 'AGENT_BUILDER_TOOL_OPTION_CAPABILITY_UNAVAILABLE',
        path: `${path}.defer_loading`,
        message: 'Deferred tool loading is unavailable for this endpoint.',
      }),
    );
    valid = false;
  }
  if (
    options?.allowed_callers?.includes('code_execution') &&
    capabilities.programmatic_tools !== true
  ) {
    issues.push(
      resolutionIssue({
        code: 'AGENT_BUILDER_TOOL_OPTION_CAPABILITY_UNAVAILABLE',
        path: `${path}.allowed_callers`,
        message: 'Code-execution tool callers are unavailable for this endpoint.',
      }),
    );
    valid = false;
  }
  return valid;
};

const resolveSimpleCatalogReference = ({
  manifest,
  resolutions,
  issues,
  kind,
  reference,
  catalogKey,
  prefix,
  path,
  exactCatalogKeys,
}) => {
  const item = manifest[catalogKey].find((candidate) => candidate.ref === reference.ref);
  if (!item) {
    addMissingReference({
      manifest,
      resolutions,
      issues,
      kind,
      ref: reference.ref,
      label: reference.label,
      catalogKey,
      path,
      exactCatalogKeys,
    });
    return null;
  }

  const resolvedRef = fromCatalogRef(prefix, item.ref);
  if (!resolvedRef) {
    issues.push(
      resolutionIssue({
        code: 'AGENT_BUILDER_MANIFEST_REF_INVALID',
        path,
        message: `The server manifest contains an invalid ${kind} reference`,
      }),
    );
    return null;
  }

  addResolvedReference({
    resolutions,
    kind,
    ref: reference.ref,
    resolvedRef,
    label: item.label,
  });
  return { item, resolvedRef };
};

const parseMCPToolRef = (ref) => {
  if (typeof ref !== 'string' || !ref.startsWith('mcp:')) {
    return null;
  }
  const separator = ref.indexOf(':', 4);
  if (separator === -1) {
    return null;
  }
  try {
    return {
      serverName: decodeURIComponent(ref.slice(4, separator)),
      toolName: decodeURIComponent(ref.slice(separator + 1)),
    };
  } catch (_error) {
    return null;
  }
};

const resolveMCPReference = ({
  manifest,
  resolutions,
  issues,
  reference,
  path,
  exactCatalogKeys,
}) => {
  const item = manifest.mcp_tools.find(
    (candidate) =>
      candidate.server_ref === reference.server_ref && candidate.tool_ref === reference.tool_ref,
  );
  const combinedRef = `${reference.server_ref}|${reference.tool_ref}`.slice(0, 400);
  if (!item) {
    addMissingReference({
      manifest,
      resolutions,
      issues,
      kind: 'mcp_tool',
      ref: combinedRef,
      label: reference.label,
      catalogKey: 'mcp_tools',
      path,
      exactCatalogKeys,
      searchSelector:
        reference.server_ref.startsWith('search:') || reference.tool_ref.startsWith('search:'),
    });
    return null;
  }

  const parsed = parseMCPToolRef(item.tool_ref);
  const serverName = fromCatalogRef('mcp-server', item.server_ref);
  if (!parsed || !serverName || parsed.serverName !== serverName) {
    issues.push(
      resolutionIssue({
        code: 'AGENT_BUILDER_MANIFEST_REF_INVALID',
        path,
        message: 'The server manifest contains an invalid MCP tool reference',
      }),
    );
    return null;
  }

  const resolvedRef = `${parsed.toolName}${Constants.mcp_delimiter}${serverName}`;
  addResolvedReference({
    resolutions,
    kind: 'mcp_tool',
    ref: combinedRef,
    resolvedRef,
    label: item.label,
  });
  return { item, resolvedRef };
};

const getRelationshipCapability = (edgeType) => {
  if (edgeType === 'subagent') {
    return 'subagents';
  }
  if (edgeType === 'chain') {
    return 'chain';
  }
  return 'routed_relationships';
};

const resolveAgentDraftBundle = ({ bundle, manifest, exactCatalogKeys = new Set() }) => {
  const parsedBundle = agentDraftBundleV1Schema.parse(bundle);
  const parsedManifest = agentBuilderCapabilityManifestV1Schema.parse(manifest);
  const resolutions = [];
  const issues = [];
  const resolvedDrafts = [];

  if (parsedBundle.data_classification !== parsedManifest.data_classification) {
    issues.push(
      resolutionIssue({
        code: 'AGENT_BUILDER_CLASSIFICATION_MISMATCH',
        path: 'data_classification',
        message: 'The draft bundle classification does not match the governed manifest.',
      }),
    );
  }

  for (let draftIndex = 0; draftIndex < parsedBundle.drafts.length; draftIndex += 1) {
    const draft = parsedBundle.drafts[draftIndex];
    const basePath = `drafts.${draftIndex}`;
    for (const capability of ['execute_code', 'web_search', 'file_search']) {
      if (
        draft.direct.capabilities[capability] === true &&
        parsedManifest.capabilities[capability] !== true
      ) {
        issues.push(
          resolutionIssue({
            code: 'AGENT_BUILDER_CAPABILITY_UNAVAILABLE',
            path: `${basePath}.direct.capabilities.${capability}`,
            message: `${capability} is unavailable for this endpoint or classification.`,
          }),
        );
      }
    }
    if (!parsedManifest.capabilities.artifact_modes.includes(draft.direct.capabilities.artifacts)) {
      issues.push(
        resolutionIssue({
          code: 'AGENT_BUILDER_CAPABILITY_UNAVAILABLE',
          path: `${basePath}.direct.capabilities.artifacts`,
          message: `Artifact mode ${draft.direct.capabilities.artifacts} is unavailable.`,
        }),
      );
    }
    for (const capability of ['end_after_tools', 'hide_sequential_outputs']) {
      if (
        draft.direct.capabilities[capability] === true &&
        parsedManifest.capabilities[capability] !== true
      ) {
        issues.push(
          resolutionIssue({
            code: 'AGENT_BUILDER_CAPABILITY_UNAVAILABLE',
            path: `${basePath}.direct.capabilities.${capability}`,
            message: `${capability} is unavailable for this endpoint.`,
          }),
        );
      }
    }
    if (draft.catalog.skills.mode !== 'disabled' && parsedManifest.capabilities.skills !== true) {
      issues.push(
        resolutionIssue({
          code: 'AGENT_BUILDER_CAPABILITY_UNAVAILABLE',
          path: `${basePath}.catalog.skills.mode`,
          message: 'Skills are unavailable for this user, endpoint, or classification.',
        }),
      );
    }
    if (
      draft.catalog.subagents.enabled === true &&
      parsedManifest.capabilities.subagents !== true
    ) {
      issues.push(
        resolutionIssue({
          code: 'AGENT_BUILDER_CAPABILITY_UNAVAILABLE',
          path: `${basePath}.catalog.subagents.enabled`,
          message: 'Subagents are unavailable for this endpoint or classification.',
        }),
      );
    }
    if (
      draft.direct.recursion_limit != null &&
      draft.direct.recursion_limit > parsedManifest.constraints.max_recursion_limit
    ) {
      issues.push(
        resolutionIssue({
          code: 'AGENT_BUILDER_RECURSION_LIMIT_EXCEEDED',
          path: `${basePath}.direct.recursion_limit`,
          message: `Recursion limit exceeds the governed maximum of ${parsedManifest.constraints.max_recursion_limit}.`,
        }),
      );
    }
    const categoryResolution =
      draft.catalog.category == null
        ? { resolvedRef: 'general' }
        : resolveSimpleCatalogReference({
            manifest: parsedManifest,
            resolutions,
            issues,
            kind: 'category',
            reference: draft.catalog.category,
            catalogKey: 'categories',
            prefix: 'category',
            path: `${basePath}.catalog.category`,
            exactCatalogKeys,
          });

    let iconKey = '';
    if (draft.direct.visual_identity.mode === 'icon') {
      const iconResolution = resolveSimpleCatalogReference({
        manifest: parsedManifest,
        resolutions,
        issues,
        kind: 'icon',
        reference: { ref: draft.direct.visual_identity.icon_ref },
        catalogKey: 'icons',
        prefix: 'icon',
        path: `${basePath}.direct.visual_identity.icon_ref`,
        exactCatalogKeys,
      });
      iconKey = iconResolution?.resolvedRef ?? '';
    }

    const tools = [];
    const toolOptions = {};
    for (let toolIndex = 0; toolIndex < draft.catalog.tool_refs.length; toolIndex += 1) {
      const reference = draft.catalog.tool_refs[toolIndex];
      const capability = reference.kind === 'action' ? 'actions' : 'tools';
      if (parsedManifest.capabilities[capability] !== true) {
        addCapabilityBlockedReference({
          resolutions,
          issues,
          kind: 'tool',
          ref: reference.ref,
          path: `${basePath}.catalog.tool_refs.${toolIndex}`,
          message: `${reference.kind} tools are unavailable for this endpoint or classification.`,
        });
        continue;
      }
      const resolution = resolveSimpleCatalogReference({
        manifest: parsedManifest,
        resolutions,
        issues,
        kind: 'tool',
        reference,
        catalogKey: 'tools',
        prefix: 'tool',
        path: `${basePath}.catalog.tool_refs.${toolIndex}`,
        exactCatalogKeys,
      });
      if (!resolution) {
        continue;
      }
      if (resolution.item.kind !== reference.kind) {
        issues.push(
          resolutionIssue({
            code: 'AGENT_BUILDER_TOOL_KIND_MISMATCH',
            path: `${basePath}.catalog.tool_refs.${toolIndex}.kind`,
            message: `Tool kind does not match the governed manifest for ${reference.ref}`,
          }),
        );
        continue;
      }
      tools.push(resolution.resolvedRef);
    }

    for (let mcpIndex = 0; mcpIndex < draft.catalog.mcp_tool_refs.length; mcpIndex += 1) {
      const reference = draft.catalog.mcp_tool_refs[mcpIndex];
      if (parsedManifest.capabilities.tools !== true) {
        addCapabilityBlockedReference({
          resolutions,
          issues,
          kind: 'mcp_tool',
          ref: `${reference.server_ref}|${reference.tool_ref}`.slice(0, 400),
          path: `${basePath}.catalog.mcp_tool_refs.${mcpIndex}`,
          message: 'MCP tools are unavailable because agent tools are disabled.',
        });
        continue;
      }
      const resolution = resolveMCPReference({
        manifest: parsedManifest,
        resolutions,
        issues,
        reference,
        path: `${basePath}.catalog.mcp_tool_refs.${mcpIndex}`,
        exactCatalogKeys,
      });
      if (!resolution) {
        continue;
      }
      tools.push(resolution.resolvedRef);
      if (
        reference.options &&
        validateToolOptionsCapabilities({
          options: reference.options,
          capabilities: parsedManifest.capabilities,
          issues,
          path: `${basePath}.catalog.mcp_tool_refs.${mcpIndex}.options`,
        })
      ) {
        toolOptions[resolution.resolvedRef] = reference.options;
      }
    }

    const skillIds = [];
    if (draft.catalog.skills.mode === 'selected' && parsedManifest.capabilities.skills === true) {
      for (let skillIndex = 0; skillIndex < draft.catalog.skills.refs.length; skillIndex += 1) {
        const reference = draft.catalog.skills.refs[skillIndex];
        const resolution = resolveSimpleCatalogReference({
          manifest: parsedManifest,
          resolutions,
          issues,
          kind: 'skill',
          reference,
          catalogKey: 'skills',
          prefix: 'skill',
          path: `${basePath}.catalog.skills.refs.${skillIndex}`,
          exactCatalogKeys,
        });
        if (!resolution) {
          continue;
        }
        if (
          resolution.item.required_capabilities.includes('execute_code') &&
          !draft.direct.capabilities.execute_code
        ) {
          resolutions.pop();
          resolutions.push({
            kind: 'skill',
            ref: reference.ref,
            status: 'capability_blocked',
            resolved_ref: resolution.resolvedRef,
            label: resolution.item.label,
            reason: 'This skill requires execute_code.',
          });
          issues.push(
            resolutionIssue({
              code: 'AGENT_BUILDER_SKILL_CAPABILITY_REQUIRED',
              path: `${basePath}.catalog.skills.refs.${skillIndex}`,
              message: `${resolution.item.label} requires execute_code`,
            }),
          );
          continue;
        }
        skillIds.push(resolution.resolvedRef);
      }
    }

    const existingSubagentIds = [];
    for (
      let subagentIndex = 0;
      parsedManifest.capabilities.subagents === true &&
      subagentIndex < draft.catalog.subagents.refs.length;
      subagentIndex += 1
    ) {
      const reference = draft.catalog.subagents.refs[subagentIndex];
      const resolution = resolveSimpleCatalogReference({
        manifest: parsedManifest,
        resolutions,
        issues,
        kind: 'subagent',
        reference,
        catalogKey: 'subagents',
        prefix: 'agent',
        path: `${basePath}.catalog.subagents.refs.${subagentIndex}`,
        exactCatalogKeys,
      });
      if (resolution) {
        existingSubagentIds.push(resolution.resolvedRef);
      }
    }

    for (
      let actionIndex = 0;
      actionIndex < draft.post_create.action_setup_requests.length;
      actionIndex += 1
    ) {
      const request = draft.post_create.action_setup_requests[actionIndex];
      if (parsedManifest.capabilities.actions !== true) {
        issues.push(
          resolutionIssue({
            code: 'AGENT_BUILDER_CAPABILITY_UNAVAILABLE',
            path: `${basePath}.post_create.action_setup_requests.${actionIndex}`,
            message: `Action setup is unavailable for ${request.name} at this endpoint or classification.`,
          }),
        );
      }
    }

    resolvedDrafts.push({
      draft_key: draft.draft_key,
      ...draft.direct.identity,
      instructions: draft.direct.instructions,
      conversation_starters: draft.direct.conversation_starters,
      conversation_starters_fr: draft.direct.conversation_starters_fr,
      dataClassification: draft.direct.data_classification,
      category: categoryResolution?.resolvedRef ?? 'general',
      provider: parsedManifest.runtime_defaults.provider,
      model: parsedManifest.runtime_defaults.model,
      execute_code: draft.direct.capabilities.execute_code,
      web_search: draft.direct.capabilities.web_search,
      file_search: draft.direct.capabilities.file_search,
      artifacts:
        draft.direct.capabilities.artifacts === 'disabled'
          ? ''
          : draft.direct.capabilities.artifacts,
      end_after_tools: draft.direct.capabilities.end_after_tools,
      hide_sequential_outputs: draft.direct.capabilities.hide_sequential_outputs,
      visualMode: draft.direct.visual_identity.mode,
      iconKey,
      reasoning_effort: draft.direct.reasoning.effort,
      allow_reasoning_effort_override: draft.direct.reasoning.allow_user_override,
      model_parameters: normalizeAgentMaxOutputTokens(draft.direct.model_parameters),
      recursion_limit: draft.direct.recursion_limit,
      support_contact: draft.direct.support_contact,
      tools,
      tool_options: toolOptions,
      skills_enabled: draft.catalog.skills.mode !== 'disabled',
      skills: draft.catalog.skills.mode === 'selected' ? skillIds : null,
      subagents: {
        enabled: draft.catalog.subagents.enabled,
        allowSelf: draft.catalog.subagents.allow_self,
        agent_ids: existingSubagentIds,
      },
    });
  }

  const draftKeys = new Set(parsedBundle.drafts.map((draft) => draft.draft_key));
  const resolvedRelationships = [];
  for (
    let relationshipIndex = 0;
    relationshipIndex < parsedBundle.relationships.length;
    relationshipIndex += 1
  ) {
    const relationship = parsedBundle.relationships[relationshipIndex];
    const path = `relationships.${relationshipIndex}`;
    if (relationship.from.kind !== 'draft' || !draftKeys.has(relationship.from.ref)) {
      issues.push(
        resolutionIssue({
          code: 'AGENT_BUILDER_RELATIONSHIP_SOURCE_INVALID',
          path: `${path}.from`,
          message: 'Cluster relationship sources must reference a draft in this bundle.',
        }),
      );
      continue;
    }
    const relationshipCapability = getRelationshipCapability(relationship.edge_type);
    if (parsedManifest.capabilities[relationshipCapability] !== true) {
      issues.push(
        resolutionIssue({
          code: 'AGENT_BUILDER_RELATIONSHIP_CAPABILITY_UNAVAILABLE',
          path: `${path}.edge_type`,
          message: `${relationship.edge_type} relationships are unavailable for this endpoint or classification.`,
        }),
      );
      continue;
    }

    let toRef = relationship.to.ref;
    if (relationship.to.kind === 'existing_agent') {
      const resolution = resolveSimpleCatalogReference({
        manifest: parsedManifest,
        resolutions,
        issues,
        kind: 'subagent',
        reference: { ref: relationship.to.ref },
        catalogKey: 'subagents',
        prefix: 'agent',
        path: `${path}.to`,
        exactCatalogKeys,
      });
      if (!resolution) {
        continue;
      }
      toRef = resolution.resolvedRef;
    }

    resolvedRelationships.push({
      from_draft_key: relationship.from.ref,
      to_kind: relationship.to.kind,
      to_ref: toRef,
      edge_type: relationship.edge_type,
      ...(relationship.description ? { description: relationship.description } : {}),
      ...(relationship.prompt ? { prompt: relationship.prompt } : {}),
      ...(relationship.prompt_key ? { promptKey: relationship.prompt_key } : {}),
      ...(relationship.exclude_results != null
        ? { excludeResults: relationship.exclude_results }
        : {}),
      ...(relationship.order != null ? { order: relationship.order } : {}),
    });
  }

  const status = issues.some((issue) => issue.severity === 'error') ? 'blocked' : 'resolved';
  return agentBuilderDraftResolutionResultV1Schema.parse({
    status,
    bundle: parsedBundle,
    resolutions,
    issues,
    resolved:
      status === 'resolved'
        ? {
            data_classification: parsedBundle.data_classification,
            root_draft_key: parsedBundle.root_draft_key,
            runtime_defaults: parsedManifest.runtime_defaults,
            drafts: resolvedDrafts,
            relationships: resolvedRelationships,
          }
        : null,
  });
};

const resolveAgentBuilderRequestConfig = async ({ req, requestedProvider, requestedModel }) => {
  const userRole = normalizeSystemRole(req?.user?.role) ?? req?.user?.role;
  const classification = normalizeClassification(req?.body?.dataClassification);
  const isGovernedBuilderRequest = req?.body?.builder === true;
  const [persistedSettings, appConfig] = await Promise.all([
    getPersistedAgentBuilderDefaults(),
    req?.config
      ? Promise.resolve(req.config)
      : getAppConfig({
          role: req?.user?.role,
          userId: req?.user?.id,
          tenantId: req?.user?.tenantId,
        }),
  ]);
  const modelPolicyDefaults = await getModelPolicyAgentBuilderDefaults({ req, appConfig });
  const modelsConfig = await getModelsConfigForRequest(req, appConfig);
  const availableProviderModels = getAvailableProviderModels({ appConfig, modelsConfig });
  const defaults = await getResolvedAgentBuilderDefaults({ req });
  const policy = isGovernedBuilderRequest
    ? getClassificationPolicy(await getClassificationPoliciesConfig(), classification)
    : null;
  const selectableProviderModels = isGovernedBuilderRequest
    ? filterProviderModelsForClassification({
        availableProviderModels,
        policy,
        classification,
      })
    : availableProviderModels;
  if (isGovernedBuilderRequest && !modelPolicyDefaults && selectableProviderModels.length === 0) {
    throw createClassificationModelError(classification);
  }
  const canOverride =
    !modelPolicyDefaults &&
    userRole === SystemRoles.ADMIN &&
    persistedSettings.showModelPickerToAdmins === true;

  const matchingProviderEntry = selectableProviderModels.find(
    (entry) => entry.provider === requestedProvider,
  );
  const hasValidRequestedModel =
    matchingProviderEntry != null &&
    typeof requestedModel === 'string' &&
    matchingProviderEntry.models.includes(requestedModel);

  if (
    modelPolicyDefaults &&
    !modelPolicyDefaults.builderAssignment.model.capabilities.classifications.includes(
      classification,
    )
  ) {
    throw createClassificationModelError(classification);
  }

  let resolvedBuilder;
  if (modelPolicyDefaults) {
    resolvedBuilder = {
      provider: modelPolicyDefaults.builderProvider,
      model: modelPolicyDefaults.builderModel,
    };
  } else if (isGovernedBuilderRequest) {
    resolvedBuilder = resolveClassificationCompatibleModel({
      configuredProvider: persistedSettings.builderProvider,
      configuredModel: persistedSettings.builderModel,
      availableProviderModels,
      policy,
      classification,
    });
  } else {
    resolvedBuilder = {
      provider: defaults.builderProvider,
      model: defaults.builderModel,
    };
  }
  const provider =
    canOverride && matchingProviderEntry && hasValidRequestedModel
      ? matchingProviderEntry.provider
      : resolvedBuilder.provider;
  const model =
    canOverride && matchingProviderEntry && hasValidRequestedModel
      ? requestedModel
      : resolvedBuilder.model;
  const manifest =
    isGovernedBuilderRequest && req?.user?.id
      ? await buildAgentBuilderCapabilityManifest({ req, classification })
      : null;

  return {
    provider,
    model,
    prompt: manifest ? buildGovernedAgentBuilderPrompt(manifest) : GOVERNED_AGENT_BUILDER_PROMPT,
    manifest,
    classification,
    overridden: canOverride && matchingProviderEntry != null && hasValidRequestedModel,
    defaults,
    modelParameters: modelPolicyDefaults
      ? getModelAssignmentParameters(modelPolicyDefaults.builderAssignment)
      : undefined,
  };
};

const upsertAgentBuilderDefaults = async ({
  builderProvider,
  builderModel,
  runtimeProvider,
  runtimeModel,
  translationProvider,
  translationModel,
  showModelPickerToAdmins,
  updatedBy,
}) => {
  const updated = await AgentBuilderConfig.findOneAndUpdate(
    { singletonKey: 'default' },
    {
      $set: {
        builderProvider: normalizeString(builderProvider),
        builderModel: normalizeString(builderModel),
        runtimeProvider: normalizeString(runtimeProvider),
        runtimeModel: normalizeString(runtimeModel),
        translationProvider: normalizeString(translationProvider),
        translationModel: normalizeString(translationModel),
        showModelPickerToAdmins: showModelPickerToAdmins === true,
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

  await invalidateAgentBuilderConfigCache();
  return normalizeAgentBuilderDefaults(updated);
};

module.exports = {
  DEFAULT_AGENT_BUILDER_SETTINGS,
  GOVERNED_AGENT_BUILDER_PROMPT,
  buildAgentBuilderCapabilityManifest,
  buildGovernedAgentBuilderPrompt,
  getPersistedAgentBuilderDefaults,
  getResolvedAgentBuilderDefaults,
  getResolvedAgentBuilderTranslationDefaults,
  hydrateAgentBuilderManifestForBundle,
  resolveAgentDraftBundle,
  resolveAgentBuilderRequestConfig,
  searchAgentBuilderCatalog,
  upsertAgentBuilderDefaults,
  invalidateAgentBuilderConfigCache,
};
