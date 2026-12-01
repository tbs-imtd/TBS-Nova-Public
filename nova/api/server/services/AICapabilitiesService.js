const {
  Time,
  CacheKeys,
  SafeSearchTypes,
  SearchProviders,
  AgentCapabilities,
  defaultAgentCapabilities,
  mapModelToAzureConfig,
} = require('librechat-data-provider');
const { isEnabled } = require('@librechat/api');
const { getLogStores } = require('~/cache');
const AICapabilitiesConfig = require('~/models/AICapabilitiesConfig');

const SETTINGS_CACHE_KEY = 'ai_capabilities_settings';
const AZURE_WEB_SEARCH_PROVIDER = 'azure_web_search';
const NOVA_SEARXNG_DEEP_RESEARCH_PROVIDER = 'nova_searxng';
const AZURE_DEEP_RESEARCH_PROVIDER = 'azure_deep_research';
const DEFAULT_AZURE_DEEP_RESEARCH_DEPLOYMENT = 'o3-deep-research';
const AZURE_DEEP_RESEARCH_DEPLOYMENT_ENV_KEYS = [
  'DEEP_RESEARCH_AZURE_MODEL',
  'AZURE_DEEP_RESEARCH_MODEL',
  'AZURE_DEEP_RESEARCH_DEPLOYMENT',
  'AZURE_OPENAI_DEEP_RESEARCH_DEPLOYMENT',
];
const SEARCH_PROVIDERS = new Set([
  AZURE_WEB_SEARCH_PROVIDER,
  SearchProviders.SERPER,
  SearchProviders.SEARXNG,
]);
const DEEP_RESEARCH_PROVIDERS = new Set([
  NOVA_SEARXNG_DEEP_RESEARCH_PROVIDER,
  AZURE_DEEP_RESEARCH_PROVIDER,
  AZURE_WEB_SEARCH_PROVIDER,
]);
const WEB_SEARCH_MODES = new Set(['lite', 'default', 'advanced']);
const DEEP_RESEARCH_MODES = new Set(['lite', 'default', 'full']);
const SOURCE_PROFILES = new Set(['broad', 'canada_first']);
const REPORT_DEPTHS = new Set(['brief', 'standard', 'deep']);
const QUALITY_PRESETS = new Set(['conservative', 'balanced', 'comprehensive']);
const MODE_TO_REPORT_DEPTH = {
  lite: 'brief',
  default: 'standard',
  full: 'deep',
};
const MAX_DOMAIN_FILTER_ENTRIES = 100;
const DOMAIN_FILTER_PATTERN =
  /^(?=.{1,253}$)(?!-)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

const DEFAULT_WEB_SEARCH = {
  enabled: true,
  searchProvider: AZURE_WEB_SEARCH_PROVIDER,
  defaultMode: 'default',
  sourceProfile: 'canada_first',
  allowedDomains: [],
  blockedDomains: [],
  providerFallbackEnabled: false,
  searxngSnippetOnly: false,
  safeSearch: SafeSearchTypes.MODERATE,
  searchTimeoutMs: 7500,
  maxResults: 5,
};

const DEFAULT_DEEP_RESEARCH = {
  enabled: false,
  defaultSearchProvider: AZURE_DEEP_RESEARCH_PROVIDER,
  defaultMode: 'default',
  defaultReportDepth: 'standard',
  sourceProfile: 'canada_first',
  allowedDomains: [],
  blockedDomains: [],
  qualityPreset: 'balanced',
  maxSearchQueries: 8,
  searchResultsPerQuery: 10,
  maxCandidateSources: 50,
  maxFinalSources: 20,
  requestTimeoutMs: 900000,
};

const DEFAULT_PROTECTED_B_RESEARCH = {
  enabled: false,
};

const DEFAULT_CODE_INTERPRETER = {
  enabled: false,
  provider: 'local_code_api',
  localFallbackEnabled: false,
  maxRuntimeMs: 900000,
  maxToolCalls: 12,
};
const CLICKHOUSE_CODE_INTERPRETER_ENV = 'NOVA_ENABLE_CLICKHOUSE_CODE_INTERPRETER';
const LEGACY_LOCAL_CODE_INTERPRETER_ENV = 'NOVA_ENABLE_LOCAL_CODE_INTERPRETER';

const NUMBER_BOUNDS = {
  searchTimeoutMs: [1000, 60000],
  maxResults: [1, 20],
  maxSearchQueries: [1, 20],
  searchResultsPerQuery: [1, 20],
  maxCandidateSources: [1, 200],
  maxFinalSources: [1, 100],
  requestTimeoutMs: [60000, 1800000],
  maxRuntimeMs: [30000, 1800000],
  maxToolCalls: [1, 50],
};

const getConfigStore = () => getLogStores(CacheKeys.CONFIG_STORE);
const getAppConfigStore = () => getLogStores(CacheKeys.APP_CONFIG);

function isClickHouseCodeInterpreterEnabled() {
  return isEnabled(
    process.env[CLICKHOUSE_CODE_INTERPRETER_ENV] ?? process.env[LEGACY_LOCAL_CODE_INTERPRETER_ENV],
  );
}

function isEnvRef(value) {
  return typeof value === 'string' && /^\$\{[^}]+\}$/.test(value.trim());
}

function resolveConfiguredValue(value) {
  if (typeof value !== 'string' || value.trim() === '') {
    return null;
  }

  if (!isEnvRef(value)) {
    return value;
  }

  const key = value.trim().slice(2, -1);
  return process.env[key] || null;
}

function isRecord(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function getAzureModelNames(azureOpenAI) {
  if (Array.isArray(azureOpenAI?.modelNames)) {
    return azureOpenAI.modelNames;
  }

  if (isRecord(azureOpenAI?.modelGroupMap)) {
    return Object.keys(azureOpenAI.modelGroupMap);
  }

  return [];
}

function hasMappedAzureOpenAIEndpoint(azureOpenAI) {
  if (!isRecord(azureOpenAI?.modelGroupMap) || !isRecord(azureOpenAI?.groupMap)) {
    return false;
  }

  return getAzureModelNames(azureOpenAI).some((modelName) => {
    try {
      const { azureOptions, baseURL, authType } = mapModelToAzureConfig({
        modelName,
        modelGroupMap: azureOpenAI.modelGroupMap,
        groupMap: azureOpenAI.groupMap,
      });
      return Boolean(
        (azureOptions?.azureOpenAIApiKey ||
          authType === 'managedIdentity' ||
          authType === 'azureCli') &&
          (baseURL || azureOptions.azureOpenAIApiInstanceName),
      );
    } catch {
      return false;
    }
  });
}

function getEnvNumber(key, fallback) {
  const parsed = Number.parseInt(process.env[key], 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function getSetValue(value, allowedValues, fallback) {
  return typeof value === 'string' && allowedValues.has(value) ? value : fallback;
}

function normalizeWebSearchProvider(value, fallback = DEFAULT_WEB_SEARCH.searchProvider) {
  return value === AZURE_WEB_SEARCH_PROVIDER ? value : fallback;
}

function normalizeDeepResearchProvider(
  value,
  fallback = DEFAULT_DEEP_RESEARCH.defaultSearchProvider,
) {
  if (value === AZURE_WEB_SEARCH_PROVIDER || value === NOVA_SEARXNG_DEEP_RESEARCH_PROVIDER) {
    return AZURE_DEEP_RESEARCH_PROVIDER;
  }

  return DEEP_RESEARCH_PROVIDERS.has(value) ? value : fallback;
}

function hasResolvedAzureOpenAIEndpoint(appConfig) {
  const azureOpenAI = appConfig?.endpoints?.azureOpenAI;
  const groups = Array.isArray(azureOpenAI?.groups) ? azureOpenAI.groups : [];
  const configuredGroup = groups.some((group) => {
    const apiKey = resolveConfiguredValue(group?.apiKey);
    const baseURL = resolveConfiguredValue(group?.baseURL);
    const instanceName = resolveConfiguredValue(group?.instanceName);
    return Boolean(
      (apiKey || group.authType === 'managedIdentity' || group.authType === 'azureCli') &&
        (baseURL || instanceName),
    );
  });

  return (
    configuredGroup ||
    hasMappedAzureOpenAIEndpoint(azureOpenAI) ||
    Boolean(
      (process.env.AZURE_OPENAI_API_KEY || process.env.AZGPT54_APIKEY) &&
        (process.env.AZURE_OPENAI_ENDPOINT ||
          process.env.AZGPT54_BASEURL ||
          process.env.AZGPT54_INST_NAME),
    )
  );
}

function getConfiguredAzureDeepResearchDeployment(env = process.env) {
  for (const key of AZURE_DEEP_RESEARCH_DEPLOYMENT_ENV_KEYS) {
    if (typeof env[key] === 'string' && env[key].trim() !== '') {
      return env[key].trim();
    }
  }

  return null;
}

function boundedNumber(value, field) {
  const bounds = NUMBER_BOUNDS[field];
  const parsed = Number.parseInt(value, 10);

  if (!bounds || !Number.isFinite(parsed) || parsed < bounds[0] || parsed > bounds[1]) {
    const error = new Error(`${field} must be between ${bounds?.[0]} and ${bounds?.[1]}.`);
    error.statusCode = 400;
    throw error;
  }

  return parsed;
}

function normalizeDomainEntry(value, field) {
  if (typeof value !== 'string') {
    const error = new Error(`${field} entries must be domains.`);
    error.statusCode = 400;
    throw error;
  }

  const trimmed = value.trim().toLowerCase();
  if (!trimmed) {
    return null;
  }

  let domain = trimmed;
  try {
    const url = domain.includes('://') ? new URL(domain) : new URL(`https://${domain}`);
    domain = url.hostname.toLowerCase();
  } catch {
    domain = trimmed.split('/')[0].split(':')[0].toLowerCase();
  }
  domain = domain.replace(/^\.+|\.+$/g, '');

  if (!DOMAIN_FILTER_PATTERN.test(domain)) {
    const error = new Error(
      `${field} entries must be plain public domains, for example canada.ca.`,
    );
    error.statusCode = 400;
    throw error;
  }

  return domain;
}

function normalizeDomainList(value, field, base = []) {
  if (value === undefined) {
    return Array.isArray(base) ? [...base] : [];
  }

  if (!Array.isArray(value)) {
    const error = new Error(`${field} must be a list of domains.`);
    error.statusCode = 400;
    throw error;
  }

  const domains = [];
  const seen = new Set();
  for (const entry of value) {
    const domain = normalizeDomainEntry(entry, field);
    if (!domain || seen.has(domain)) {
      continue;
    }
    seen.add(domain);
    domains.push(domain);
  }

  if (domains.length > MAX_DOMAIN_FILTER_ENTRIES) {
    const error = new Error(`${field} supports up to ${MAX_DOMAIN_FILTER_ENTRIES} domains.`);
    error.statusCode = 400;
    throw error;
  }

  return domains;
}

function assertNoDomainFilterOverlap(allowedDomains, blockedDomains) {
  const blockedSet = new Set(blockedDomains);
  const overlap = allowedDomains.find((domain) => blockedSet.has(domain));
  if (overlap) {
    const error = new Error(`${overlap} cannot be both allowed and blocked.`);
    error.statusCode = 400;
    throw error;
  }
}

function getAppConfigWebSearchDefaults(appConfig) {
  const webSearch = appConfig?.webSearch ?? {};
  const searchProvider = normalizeWebSearchProvider(webSearch.searchProvider);

  return {
    ...DEFAULT_WEB_SEARCH,
    enabled: appConfig?.interfaceConfig?.webSearch !== false,
    searchProvider,
    defaultMode: getSetValue(
      webSearch.defaultMode,
      WEB_SEARCH_MODES,
      DEFAULT_WEB_SEARCH.defaultMode,
    ),
    sourceProfile: getSetValue(
      webSearch.sourceProfile,
      SOURCE_PROFILES,
      DEFAULT_WEB_SEARCH.sourceProfile,
    ),
    allowedDomains: normalizeDomainList(
      webSearch.allowedDomains,
      'allowedDomains',
      DEFAULT_WEB_SEARCH.allowedDomains,
    ),
    blockedDomains: normalizeDomainList(
      webSearch.blockedDomains,
      'blockedDomains',
      DEFAULT_WEB_SEARCH.blockedDomains,
    ),
    providerFallbackEnabled:
      webSearch.providerFallbackEnabled === undefined
        ? DEFAULT_WEB_SEARCH.providerFallbackEnabled
        : webSearch.providerFallbackEnabled === true,
    searxngSnippetOnly:
      webSearch.searxngSnippetOnly === undefined
        ? DEFAULT_WEB_SEARCH.searxngSnippetOnly
        : webSearch.searxngSnippetOnly === true,
    safeSearch:
      webSearch.safeSearch === SafeSearchTypes.OFF ||
      webSearch.safeSearch === SafeSearchTypes.MODERATE ||
      webSearch.safeSearch === SafeSearchTypes.STRICT
        ? webSearch.safeSearch
        : DEFAULT_WEB_SEARCH.safeSearch,
    searchTimeoutMs: getEnvNumber(
      'WEB_SEARCH_TIMEOUT_MS',
      webSearch.scraperTimeout ?? DEFAULT_WEB_SEARCH.searchTimeoutMs,
    ),
    maxResults: getEnvNumber(
      'WEB_SEARCH_MAX_RESULTS',
      webSearch.maxResults ?? DEFAULT_WEB_SEARCH.maxResults,
    ),
  };
}

function getAppConfigCodeInterpreterDefaults() {
  return {
    ...DEFAULT_CODE_INTERPRETER,
    enabled: isClickHouseCodeInterpreterEnabled(),
  };
}

function getDeepResearchDefaults(appConfig) {
  const defaultSearchProvider = normalizeDeepResearchProvider(
    process.env.DEEP_RESEARCH_DEFAULT_SEARCH_PROVIDER,
  );
  const defaultMode = getSetValue(
    process.env.DEEP_RESEARCH_DEFAULT_MODE,
    DEEP_RESEARCH_MODES,
    DEFAULT_DEEP_RESEARCH.defaultMode,
  );
  const defaultReportDepth = REPORT_DEPTHS.has(process.env.DEEP_RESEARCH_DEFAULT_REPORT_DEPTH)
    ? process.env.DEEP_RESEARCH_DEFAULT_REPORT_DEPTH
    : (MODE_TO_REPORT_DEPTH[defaultMode] ?? DEFAULT_DEEP_RESEARCH.defaultReportDepth);
  const sourceProfile = getSetValue(
    process.env.DEEP_RESEARCH_SOURCE_PROFILE,
    SOURCE_PROFILES,
    DEFAULT_DEEP_RESEARCH.sourceProfile,
  );

  return {
    ...DEFAULT_DEEP_RESEARCH,
    enabled:
      appConfig?.interfaceConfig?.deepResearch === true ||
      isEnabled(process.env.DEEP_RESEARCH_ENABLED),
    defaultSearchProvider,
    defaultMode,
    defaultReportDepth,
    sourceProfile,
    maxSearchQueries: getEnvNumber(
      'DEEP_RESEARCH_MAX_SEARCH_QUERIES',
      DEFAULT_DEEP_RESEARCH.maxSearchQueries,
    ),
    searchResultsPerQuery: getEnvNumber(
      'DEEP_RESEARCH_SEARCH_RESULTS_PER_QUERY',
      DEFAULT_DEEP_RESEARCH.searchResultsPerQuery,
    ),
    maxCandidateSources: getEnvNumber(
      'DEEP_RESEARCH_MAX_CANDIDATE_SOURCES',
      DEFAULT_DEEP_RESEARCH.maxCandidateSources,
    ),
    maxFinalSources: getEnvNumber(
      'DEEP_RESEARCH_MAX_FINAL_SOURCES',
      DEFAULT_DEEP_RESEARCH.maxFinalSources,
    ),
    requestTimeoutMs: getEnvNumber(
      'DEEP_RESEARCH_REQUEST_TIMEOUT_MS',
      DEFAULT_DEEP_RESEARCH.requestTimeoutMs,
    ),
  };
}

function getProtectedBResearchDefaults(appConfig) {
  return {
    ...DEFAULT_PROTECTED_B_RESEARCH,
    enabled:
      appConfig?.interfaceConfig?.protectedBResearch === true ||
      isEnabled(process.env.PROTECTED_B_RESEARCH_ENABLED),
  };
}

function normalizeWebSearch(input, base = DEFAULT_WEB_SEARCH) {
  const next = input ?? {};
  const searchProvider = normalizeWebSearchProvider(
    next.searchProvider ?? base.searchProvider,
    normalizeWebSearchProvider(base.searchProvider),
  );
  const defaultMode = next.defaultMode ?? base.defaultMode;
  const sourceProfile = next.sourceProfile ?? base.sourceProfile;
  const safeSearch = next.safeSearch ?? base.safeSearch;
  const allowedDomains = normalizeDomainList(
    next.allowedDomains,
    'allowedDomains',
    base.allowedDomains,
  );
  const blockedDomains = normalizeDomainList(
    next.blockedDomains,
    'blockedDomains',
    base.blockedDomains,
  );
  assertNoDomainFilterOverlap(allowedDomains, blockedDomains);

  if (!SEARCH_PROVIDERS.has(searchProvider)) {
    const error = new Error(`Unsupported web search provider: ${searchProvider}`);
    error.statusCode = 400;
    throw error;
  }

  if (!WEB_SEARCH_MODES.has(defaultMode)) {
    const error = new Error(`Unsupported web search mode: ${defaultMode}`);
    error.statusCode = 400;
    throw error;
  }

  if (!SOURCE_PROFILES.has(sourceProfile)) {
    const error = new Error(`Unsupported web search source profile: ${sourceProfile}`);
    error.statusCode = 400;
    throw error;
  }

  if (
    safeSearch !== SafeSearchTypes.OFF &&
    safeSearch !== SafeSearchTypes.MODERATE &&
    safeSearch !== SafeSearchTypes.STRICT
  ) {
    const error = new Error('safeSearch must be off, moderate, or strict.');
    error.statusCode = 400;
    throw error;
  }

  return {
    enabled: next.enabled === undefined ? base.enabled : next.enabled === true,
    searchProvider,
    defaultMode,
    sourceProfile,
    allowedDomains,
    blockedDomains,
    providerFallbackEnabled:
      next.providerFallbackEnabled === undefined
        ? base.providerFallbackEnabled
        : next.providerFallbackEnabled === true,
    searxngSnippetOnly:
      next.searxngSnippetOnly === undefined
        ? base.searxngSnippetOnly
        : next.searxngSnippetOnly === true,
    safeSearch,
    searchTimeoutMs:
      next.searchTimeoutMs === undefined
        ? base.searchTimeoutMs
        : boundedNumber(next.searchTimeoutMs, 'searchTimeoutMs'),
    maxResults:
      next.maxResults === undefined
        ? base.maxResults
        : boundedNumber(next.maxResults, 'maxResults'),
  };
}

function normalizeDeepResearch(input, base = DEFAULT_DEEP_RESEARCH) {
  const next = input ?? {};
  const defaultSearchProvider = normalizeDeepResearchProvider(
    next.defaultSearchProvider ?? base.defaultSearchProvider,
    base.defaultSearchProvider,
  );
  const defaultMode = next.defaultMode ?? base.defaultMode;
  const defaultReportDepth =
    next.defaultReportDepth ?? MODE_TO_REPORT_DEPTH[defaultMode] ?? base.defaultReportDepth;
  const sourceProfile = next.sourceProfile ?? base.sourceProfile;
  const allowedDomains = normalizeDomainList(
    next.allowedDomains,
    'allowedDomains',
    base.allowedDomains,
  );
  const blockedDomains = normalizeDomainList(
    next.blockedDomains,
    'blockedDomains',
    base.blockedDomains,
  );
  assertNoDomainFilterOverlap(allowedDomains, blockedDomains);
  const qualityPreset = next.qualityPreset ?? base.qualityPreset;

  if (!DEEP_RESEARCH_PROVIDERS.has(defaultSearchProvider)) {
    const error = new Error(`Unsupported Deep Research search provider: ${defaultSearchProvider}`);
    error.statusCode = 400;
    throw error;
  }

  if (!DEEP_RESEARCH_MODES.has(defaultMode)) {
    const error = new Error(`Unsupported Deep Research mode: ${defaultMode}`);
    error.statusCode = 400;
    throw error;
  }

  if (!REPORT_DEPTHS.has(defaultReportDepth)) {
    const error = new Error(`Unsupported Deep Research report depth: ${defaultReportDepth}`);
    error.statusCode = 400;
    throw error;
  }

  if (!SOURCE_PROFILES.has(sourceProfile)) {
    const error = new Error(`Unsupported Deep Research source profile: ${sourceProfile}`);
    error.statusCode = 400;
    throw error;
  }

  if (!QUALITY_PRESETS.has(qualityPreset)) {
    const error = new Error(`Unsupported Deep Research quality preset: ${qualityPreset}`);
    error.statusCode = 400;
    throw error;
  }

  return {
    enabled: next.enabled === undefined ? base.enabled : next.enabled === true,
    defaultSearchProvider,
    defaultMode,
    defaultReportDepth,
    sourceProfile,
    allowedDomains,
    blockedDomains,
    qualityPreset,
    maxSearchQueries:
      next.maxSearchQueries === undefined
        ? base.maxSearchQueries
        : boundedNumber(next.maxSearchQueries, 'maxSearchQueries'),
    searchResultsPerQuery:
      next.searchResultsPerQuery === undefined
        ? base.searchResultsPerQuery
        : boundedNumber(next.searchResultsPerQuery, 'searchResultsPerQuery'),
    maxCandidateSources:
      next.maxCandidateSources === undefined
        ? base.maxCandidateSources
        : boundedNumber(next.maxCandidateSources, 'maxCandidateSources'),
    maxFinalSources:
      next.maxFinalSources === undefined
        ? base.maxFinalSources
        : boundedNumber(next.maxFinalSources, 'maxFinalSources'),
    requestTimeoutMs:
      next.requestTimeoutMs === undefined
        ? base.requestTimeoutMs
        : boundedNumber(next.requestTimeoutMs, 'requestTimeoutMs'),
  };
}

function normalizeProtectedBResearch(input, base = DEFAULT_PROTECTED_B_RESEARCH) {
  const next = input ?? {};
  return {
    enabled: next.enabled === undefined ? base.enabled : next.enabled === true,
  };
}

function normalizeCodeInterpreter(input, base = DEFAULT_CODE_INTERPRETER) {
  const next = input ?? {};
  return {
    enabled: base.enabled === true,
    provider: 'local_code_api',
    localFallbackEnabled: false,
    maxRuntimeMs:
      next.maxRuntimeMs === undefined
        ? base.maxRuntimeMs
        : boundedNumber(next.maxRuntimeMs, 'maxRuntimeMs'),
    maxToolCalls:
      next.maxToolCalls === undefined
        ? base.maxToolCalls
        : boundedNumber(next.maxToolCalls, 'maxToolCalls'),
  };
}

function normalizeStoredDeepResearch(deepResearch) {
  if (!deepResearch) {
    return null;
  }

  const next = { ...deepResearch };
  next.defaultSearchProvider = normalizeDeepResearchProvider(next.defaultSearchProvider);

  return normalizeDeepResearch(next);
}

function formatDoc(doc) {
  return {
    webSearch: doc?.webSearch ? normalizeWebSearch(doc.webSearch) : null,
    deepResearch: normalizeStoredDeepResearch(doc?.deepResearch),
    protectedBResearch: doc?.protectedBResearch
      ? normalizeProtectedBResearch(doc.protectedBResearch)
      : null,
    codeInterpreter: doc?.codeInterpreter ? normalizeCodeInterpreter(doc.codeInterpreter) : null,
    updatedAt: doc?.updatedAt?.toISOString?.() ?? null,
    updatedBy: doc?.updatedBy ? String(doc.updatedBy) : null,
  };
}

function getStatus(appConfig, effective) {
  const webSearch = appConfig?.webSearch ?? {};
  const searxngInstanceUrl = resolveConfiguredValue(webSearch.searxngInstanceUrl);
  const searxngApiKey = resolveConfiguredValue(webSearch.searxngApiKey);
  const serperApiKey = resolveConfiguredValue(webSearch.serperApiKey);
  const searxngConfigured = Boolean(searxngInstanceUrl);
  const azureWebSearchConfigured = hasResolvedAzureOpenAIEndpoint(appConfig);
  const azureDeepResearchDeploymentName =
    getConfiguredAzureDeepResearchDeployment() ?? DEFAULT_AZURE_DEEP_RESEARCH_DEPLOYMENT;
  const azureDeepResearchDeploymentConfigured = Boolean(getConfiguredAzureDeepResearchDeployment());
  const azureDeepResearchEndpointConfigured = azureWebSearchConfigured;
  const azureDeepResearchConfigured = azureDeepResearchEndpointConfigured;
  const warnings = [];

  if (
    effective.webSearch.searchProvider === AZURE_WEB_SEARCH_PROVIDER &&
    !azureWebSearchConfigured
  ) {
    warnings.push('azure_web_search_missing');
  }

  if (
    effective.deepResearch.enabled &&
    effective.deepResearch.defaultSearchProvider === AZURE_DEEP_RESEARCH_PROVIDER &&
    !azureDeepResearchEndpointConfigured
  ) {
    warnings.push('azure_deep_research_missing');
  }

  if (effective.protectedBResearch.enabled && !azureDeepResearchEndpointConfigured) {
    warnings.push('protected_b_research_azure_missing');
  }

  return {
    searxngConfigured,
    searxngApiKeyConfigured: Boolean(searxngApiKey),
    serperConfigured: Boolean(serperApiKey),
    azureWebSearchConfigured,
    azureDeepResearchEndpointConfigured,
    azureDeepResearchDeploymentConfigured,
    azureDeepResearchDeploymentName,
    azureDeepResearchConfigured,
    codeInterpreterConfigured: Boolean(
      resolveConfiguredValue(process.env.LIBRECHAT_CODE_BASEURL) &&
        resolveConfiguredValue(process.env.LIBRECHAT_CODE_API_KEY ?? process.env.CODE_API_KEY),
    ),
    currentWebSearchProvider: effective.webSearch.searchProvider,
    azureWebSearchAllowed: azureWebSearchConfigured,
    azureDeepResearchAllowed: azureDeepResearchEndpointConfigured,
    currentDeepResearchProvider: effective.deepResearch.defaultSearchProvider,
    protectedBResearchAllowed: azureDeepResearchEndpointConfigured,
    currentCodeInterpreterProvider: effective.codeInterpreter.provider,
    warnings,
  };
}

function assertProviderAvailable(webSearch, status) {
  if (webSearch.searchProvider === SearchProviders.SEARXNG && !status.searxngConfigured) {
    const error = new Error('SearXNG is not configured.');
    error.statusCode = 400;
    throw error;
  }

  if (webSearch.searchProvider === SearchProviders.SERPER && !status.serperConfigured) {
    const error = new Error('Serper API key is not configured.');
    error.statusCode = 400;
    throw error;
  }
}

async function getStoredAICapabilitiesConfig() {
  const cached = await getConfigStore().get(SETTINGS_CACHE_KEY);
  if (cached) {
    return cached;
  }

  const doc = await AICapabilitiesConfig.findOne({ singletonKey: 'default' }).lean();
  const formatted = formatDoc(doc);
  await getConfigStore().set(SETTINGS_CACHE_KEY, formatted, Time.THIRTY_SECONDS);
  return formatted;
}

async function getEffectiveAICapabilitiesConfig(appConfig) {
  const stored = await getStoredAICapabilitiesConfig();
  const webBase = getAppConfigWebSearchDefaults(appConfig);
  const deepBase = getDeepResearchDefaults(appConfig);
  const codeInterpreterBase = getAppConfigCodeInterpreterDefaults();
  const effective = {
    webSearch: normalizeWebSearch(stored.webSearch, webBase),
    deepResearch: normalizeDeepResearch(stored.deepResearch, deepBase),
    protectedBResearch: normalizeProtectedBResearch(
      stored.protectedBResearch,
      getProtectedBResearchDefaults(appConfig),
    ),
    codeInterpreter: normalizeCodeInterpreter(stored.codeInterpreter, codeInterpreterBase),
    updatedAt: stored.updatedAt,
    updatedBy: stored.updatedBy,
  };

  return {
    ...effective,
    status: getStatus(appConfig, effective),
  };
}

async function invalidateAICapabilitiesCache() {
  const configStore = getConfigStore();
  const appConfigStore = getAppConfigStore();

  await Promise.allSettled([
    configStore.delete(SETTINGS_CACHE_KEY),
    configStore.delete(CacheKeys.STARTUP_CONFIG),
    typeof appConfigStore.clear === 'function' ? appConfigStore.clear() : Promise.resolve(false),
  ]);
}

async function upsertAICapabilitiesConfig({ payload, updatedBy, appConfig }) {
  const current = await getEffectiveAICapabilitiesConfig(appConfig);
  const webSearch = normalizeWebSearch(payload?.webSearch, current.webSearch);
  const deepResearch = normalizeDeepResearch(payload?.deepResearch, current.deepResearch);
  const protectedBResearch = normalizeProtectedBResearch(
    payload?.protectedBResearch,
    current.protectedBResearch,
  );
  const codeInterpreter = normalizeCodeInterpreter(undefined, current.codeInterpreter);
  const nextEffective = {
    webSearch,
    deepResearch,
    protectedBResearch,
    codeInterpreter,
    updatedAt: current.updatedAt,
    updatedBy: current.updatedBy,
  };
  const status = getStatus(appConfig, nextEffective);

  assertProviderAvailable(webSearch, status);

  if (deepResearch.maxFinalSources > deepResearch.maxCandidateSources) {
    const error = new Error('maxFinalSources cannot exceed maxCandidateSources.');
    error.statusCode = 400;
    throw error;
  }

  const updated = await AICapabilitiesConfig.findOneAndUpdate(
    { singletonKey: 'default' },
    {
      $set: {
        webSearch,
        deepResearch,
        protectedBResearch,
        codeInterpreter,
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

  await invalidateAICapabilitiesCache();
  const formatted = formatDoc(updated);
  const effective = {
    webSearch: normalizeWebSearch(formatted.webSearch, getAppConfigWebSearchDefaults(appConfig)),
    deepResearch: normalizeDeepResearch(formatted.deepResearch, getDeepResearchDefaults(appConfig)),
    protectedBResearch: normalizeProtectedBResearch(
      formatted.protectedBResearch,
      getProtectedBResearchDefaults(appConfig),
    ),
    codeInterpreter: normalizeCodeInterpreter(
      formatted.codeInterpreter,
      getAppConfigCodeInterpreterDefaults(appConfig),
    ),
    updatedAt: formatted.updatedAt,
    updatedBy: formatted.updatedBy,
  };

  return {
    ...effective,
    status: getStatus(appConfig, effective),
  };
}

async function applyAICapabilitiesOverridesToAppConfig(appConfig) {
  const effective = await getEffectiveAICapabilitiesConfig(appConfig);
  const codeInterpreterEnabled = effective.codeInterpreter.enabled;
  const webSearch = appConfig?.webSearch ?? {};
  const endpoints = appConfig?.endpoints ?? {};
  const agentsEndpoint = endpoints.agents ?? {};
  const hasExplicitAgentCapabilities = Array.isArray(agentsEndpoint.capabilities);
  const agentCapabilities = hasExplicitAgentCapabilities
    ? agentsEndpoint.capabilities
    : defaultAgentCapabilities;
  const capabilitySet = new Set(agentCapabilities);
  if (!effective.webSearch.enabled) {
    capabilitySet.delete(AgentCapabilities.web_search);
  }

  if (codeInterpreterEnabled) {
    capabilitySet.add(AgentCapabilities.execute_code);
  } else {
    capabilitySet.delete(AgentCapabilities.execute_code);
  }

  return {
    ...appConfig,
    webSearch: {
      ...webSearch,
      enabled: effective.webSearch.enabled,
      searchProvider: effective.webSearch.searchProvider,
      defaultMode: effective.webSearch.defaultMode,
      sourceProfile: effective.webSearch.sourceProfile,
      allowedDomains: effective.webSearch.allowedDomains,
      blockedDomains: effective.webSearch.blockedDomains,
      providerFallbackEnabled: effective.webSearch.providerFallbackEnabled,
      searxngSnippetOnly: effective.webSearch.searxngSnippetOnly,
      safeSearch: effective.webSearch.safeSearch,
      scraperTimeout: effective.webSearch.searchTimeoutMs,
      maxResults: effective.webSearch.maxResults,
    },
    interfaceConfig: {
      ...(appConfig?.interfaceConfig ?? {}),
      runCode: codeInterpreterEnabled,
      webSearch: effective.webSearch.enabled,
      deepResearch: effective.deepResearch.enabled,
      protectedBResearch: effective.protectedBResearch.enabled,
    },
    endpoints: {
      ...endpoints,
      agents: {
        ...agentsEndpoint,
        capabilities: Array.from(capabilitySet),
      },
    },
    aiCapabilities: effective,
  };
}

async function getEffectiveDeepResearchEnv(appConfig) {
  const effective = await getEffectiveAICapabilitiesConfig(appConfig);

  return {
    ...process.env,
    DEEP_RESEARCH_ENABLED: String(effective.deepResearch.enabled),
    DEEP_RESEARCH_DEFAULT_SEARCH_PROVIDER: effective.deepResearch.defaultSearchProvider,
    DEEP_RESEARCH_DEFAULT_MODE: effective.deepResearch.defaultMode,
    DEEP_RESEARCH_DEFAULT_REPORT_DEPTH: effective.deepResearch.defaultReportDepth,
    DEEP_RESEARCH_SOURCE_PROFILE: effective.deepResearch.sourceProfile,
    DEEP_RESEARCH_ALLOWED_DOMAINS: JSON.stringify(effective.deepResearch.allowedDomains),
    DEEP_RESEARCH_BLOCKED_DOMAINS: JSON.stringify(effective.deepResearch.blockedDomains),
    DEEP_RESEARCH_REQUEST_TIMEOUT_MS: String(effective.deepResearch.requestTimeoutMs),
    DEEP_RESEARCH_MAX_SEARCH_QUERIES: String(effective.deepResearch.maxSearchQueries),
    DEEP_RESEARCH_SEARCH_RESULTS_PER_QUERY: String(effective.deepResearch.searchResultsPerQuery),
    DEEP_RESEARCH_MAX_CANDIDATE_SOURCES: String(effective.deepResearch.maxCandidateSources),
    DEEP_RESEARCH_MAX_FINAL_SOURCES: String(effective.deepResearch.maxFinalSources),
    DEEP_RESEARCH_AZURE_DEEP_RESEARCH_ENABLED: String(effective.status.azureDeepResearchAllowed),
    PROTECTED_B_RESEARCH_ENABLED: String(effective.protectedBResearch.enabled),
  };
}

module.exports = {
  DEFAULT_DEEP_RESEARCH,
  DEFAULT_PROTECTED_B_RESEARCH,
  DEFAULT_CODE_INTERPRETER,
  DEFAULT_WEB_SEARCH,
  applyAICapabilitiesOverridesToAppConfig,
  getEffectiveAICapabilitiesConfig,
  getEffectiveDeepResearchEnv,
  isClickHouseCodeInterpreterEnabled,
  upsertAICapabilitiesConfig,
};
