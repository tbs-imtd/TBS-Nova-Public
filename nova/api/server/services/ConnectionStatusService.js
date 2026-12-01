const mongoose = require('mongoose');
const fetch = require('node-fetch');
const { MeiliSearch } = require('meilisearch');
const { AzureKeyCredential, SearchClient } = require('@azure/search-documents');
const { DefaultAzureCredential, ManagedIdentityCredential } = require('@azure/identity');
const {
  isEnabled,
  ioredisClient,
  getAzureContainerClient,
  createFoundryIdentityAuth,
} = require('@librechat/api');
const { mapModelToAzureConfig } = require('librechat-data-provider');
const { logger } = require('@librechat/data-schemas');
const { getReleaseInfo } = require('~/server/utils/release');

const CHECK_TIMEOUT_MS = 5000;

const CONNECTIONS = [
  { id: 'mongodb', group: 'core', check: 'direct' },
  { id: 'redis', group: 'core', check: 'direct' },
  { id: 'meilisearch', group: 'core', check: 'direct' },
  { id: 'foundry', group: 'ai', check: 'direct' },
  { id: 'azure_ai_search', group: 'ai', check: 'direct' },
  { id: 'rag', group: 'ai', check: 'direct' },
  { id: 'postgresql', group: 'ai', check: 'via_rag' },
  { id: 'code_executor', group: 'ai', check: 'direct' },
  { id: 'blob_storage', group: 'platform', check: 'direct' },
  { id: 'entra_id', group: 'platform', check: 'direct' },
  { id: 'key_vault', group: 'platform', check: 'direct' },
];

const isConfiguredValue = (value) =>
  typeof value === 'string' && value.trim().length > 0 && !/^\$\(.+\)$/.test(value.trim());

const getConfigurationState = (values, enabled = true) => {
  if (!enabled) {
    return 'none';
  }

  const configuredCount = values.filter(isConfiguredValue).length;
  if (configuredCount === 0) {
    return 'none';
  }
  return configuredCount === values.length ? 'complete' : 'partial';
};

const appendPath = (baseUrl, path) => {
  const url = new URL(baseUrl);
  url.pathname = `${url.pathname.replace(/\/$/, '')}${path}`;
  url.search = '';
  url.hash = '';
  return url.toString();
};

const getCodeHealthUrl = (baseUrl) => {
  const url = new URL(baseUrl);
  const basePath = url.pathname.replace(/\/$/, '');
  url.pathname = basePath.endsWith('/v1') ? `${basePath}/health` : `${basePath}/v1/health`;
  url.search = '';
  url.hash = '';
  return url.toString();
};

const getOpenIdDiscoveryUrl = (issuer) => {
  const url = new URL(issuer);
  const discoveryPath = '/.well-known/openid-configuration';
  const basePath = url.pathname.replace(/\/+$/, '');
  url.pathname = basePath.endsWith(discoveryPath) ? basePath : `${basePath}${discoveryPath}`;
  url.search = '';
  url.hash = '';
  return url.toString();
};

const createHttpError = (status) => {
  const error = new Error('Connection check returned an unsuccessful response');
  error.statusCode = status;
  return error;
};

const request = async (url, options = {}, acceptedStatuses = []) => {
  const parsedUrl = new URL(url);
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new Error('Unsupported connection check protocol');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
  try {
    const response = await fetch(parsedUrl, {
      redirect: 'error',
      ...options,
      signal: controller.signal,
    });
    if (!response.ok && !acceptedStatuses.includes(response.status)) {
      throw createHttpError(response.status);
    }
    return response;
  } finally {
    clearTimeout(timer);
  }
};

const withTimeout = async (operation) => {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(operation),
      new Promise((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error('Connection check timed out');
          error.code = 'CONNECTION_CHECK_TIMEOUT';
          reject(error);
        }, CHECK_TIMEOUT_MS);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
};

const classifyError = (error) => {
  if (error?.code === 'CONNECTION_CHECK_TIMEOUT' || error?.name === 'AbortError') {
    return 'timeout';
  }
  if (error?.statusCode === 401 || error?.statusCode === 403) {
    return 'unauthorized';
  }
  return 'unreachable';
};

const createResult = (definition, status, latencyMs = null, reason = null) => ({
  ...definition,
  status,
  latencyMs,
  reason,
});

const runProbe = async (definition, configuration, probe) => {
  if (configuration === 'none') {
    return createResult(definition, 'not_configured');
  }
  if (configuration === 'partial') {
    return createResult(definition, 'failed', null, 'misconfigured');
  }

  const start = performance.now();
  try {
    await withTimeout(probe);
    return createResult(definition, 'connected', Math.round(performance.now() - start));
  } catch (error) {
    const reason = classifyError(error);
    logger.warn('[ConnectionStatusService] Connection check failed', {
      connection: definition.id,
      reason,
    });
    return createResult(definition, 'failed', Math.round(performance.now() - start), reason);
  }
};

/**
 * Foundry is probed only through a configured Entra identity group. Static Foundry keys are not
 * read from the model group or from environment fallbacks, so a key-based group reports as
 * misconfigured instead of sending an `api-key` header.
 */
const getFoundryConfig = (appConfig) => {
  const azure = appConfig?.endpoints?.azureOpenAI;
  const modelName = azure?.modelNames?.[0] ?? Object.keys(azure?.modelGroupMap ?? {})[0];
  if (!modelName) {
    return undefined;
  }
  const mapped = mapModelToAzureConfig({
    modelName,
    modelGroupMap: azure.modelGroupMap,
    groupMap: azure.groupMap,
  });
  const identity = mapped.authType === 'managedIdentity' || mapped.authType === 'azureCli';
  return { baseUrl: mapped.baseURL, authType: identity ? mapped.authType : undefined };
};

const getAzureCredential = (env) => {
  const clientId =
    env.AZURE_CLIENT_ID ??
    env.AZURE_STORAGE_MANAGED_IDENTITY_CLIENT_ID ??
    env.APPINSIGHTS_MANAGED_IDENTITY_CLIENT_ID;
  return isConfiguredValue(clientId)
    ? new ManagedIdentityCredential(clientId)
    : new DefaultAzureCredential();
};

const pingMongo = async () => {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    throw new Error('MongoDB is not connected');
  }
  await mongoose.connection.db.admin().command({ ping: 1, maxTimeMS: CHECK_TIMEOUT_MS });
};

const pingRedis = async () => {
  if (!ioredisClient) {
    throw new Error('Redis client is not initialized');
  }
  await ioredisClient.ping();
};

const pingMeilisearch = async (env) => {
  const client = new MeiliSearch({
    host: env.MEILI_HOST,
    apiKey: env.MEILI_MASTER_KEY,
  });
  const health = await client.health();
  if (health.status !== 'available') {
    throw new Error('Meilisearch is unavailable');
  }
};

const pingFoundry = async (config) => {
  const identity = createFoundryIdentityAuth({
    authType: config.authType,
    baseURL: config.baseUrl,
  });
  const response = await identity.fetch(appendPath(config.baseUrl, '/models'), {
    signal: AbortSignal.timeout(CHECK_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw createHttpError(response.status);
  }
  const body = await response.json();
  if (!Array.isArray(body?.data)) {
    throw new Error('Foundry returned an unexpected response');
  }
};

const pingAzureSearch = async (env) => {
  const credential = isEnabled(env.AZURE_AI_SEARCH_USE_ENTRA)
    ? getAzureCredential(env)
    : new AzureKeyCredential(env.AZURE_AI_SEARCH_API_KEY);
  const client = new SearchClient(
    env.AZURE_AI_SEARCH_SERVICE_ENDPOINT,
    env.AZURE_AI_SEARCH_INDEX_NAME,
    credential,
    { apiVersion: env.AZURE_AI_SEARCH_API_VERSION || undefined },
  );
  await client.getDocumentCount();
};

const pingRag = async (baseUrl) => {
  const response = await request(appendPath(baseUrl, '/health'));
  const body = await response.json();
  if (body?.status !== 'UP') {
    throw new Error('RAG returned an unexpected response');
  }
};

const pingCodeExecutor = async (baseUrl) => {
  await request(getCodeHealthUrl(baseUrl));
};

const pingBlobStorage = async () => {
  const containerClient = await getAzureContainerClient();
  if (!containerClient) {
    throw new Error('Azure Blob client is not initialized');
  }
  await containerClient.getProperties();
};

const pingEntraId = async (issuer) => {
  const response = await request(getOpenIdDiscoveryUrl(issuer));
  const body = await response.json();
  if (!isConfiguredValue(body?.issuer) || !isConfiguredValue(body?.authorization_endpoint)) {
    throw new Error('OpenID discovery returned an unexpected response');
  }
};

const pingKeyVault = async (env) => {
  if (!/^[a-zA-Z0-9-]{3,24}$/.test(env.KEYVAULT_NAME)) {
    throw new Error('Key Vault name is invalid');
  }
  const credential = getAzureCredential(env);
  const token = await credential.getToken('https://vault.azure.net/.default');
  await request(
    `https://${env.KEYVAULT_NAME}.vault.azure.net/secrets?api-version=7.4&maxresults=1`,
    { headers: { Authorization: `Bearer ${token.token}` } },
  );
};

const getSummary = (connections) =>
  connections.reduce(
    (summary, connection) => {
      summary[connection.status] += 1;
      return summary;
    },
    { connected: 0, failed: 0, not_configured: 0 },
  );

const getConnectionStatus = async (env = process.env, appConfig) => {
  const byId = new Map(CONNECTIONS.map((connection) => [connection.id, connection]));
  const ragUrl = env.RAG_API_URL ?? env.KB_RAG_API_URL;
  const foundry = getFoundryConfig(appConfig) ?? {};

  const checks = await Promise.all([
    runProbe(byId.get('mongodb'), getConfigurationState([env.MONGO_URI]), pingMongo),
    runProbe(
      byId.get('redis'),
      getConfigurationState([env.REDIS_URI], isEnabled(env.USE_REDIS)),
      pingRedis,
    ),
    runProbe(
      byId.get('meilisearch'),
      getConfigurationState([env.MEILI_HOST, env.MEILI_MASTER_KEY], isEnabled(env.SEARCH)),
      () => pingMeilisearch(env),
    ),
    runProbe(byId.get('foundry'), getConfigurationState([foundry.baseUrl, foundry.authType]), () =>
      pingFoundry(foundry),
    ),
    runProbe(
      byId.get('azure_ai_search'),
      getConfigurationState([
        env.AZURE_AI_SEARCH_SERVICE_ENDPOINT,
        env.AZURE_AI_SEARCH_INDEX_NAME,
        isEnabled(env.AZURE_AI_SEARCH_USE_ENTRA) ? 'managed_identity' : env.AZURE_AI_SEARCH_API_KEY,
      ]),
      () => pingAzureSearch(env),
    ),
    runProbe(byId.get('rag'), getConfigurationState([ragUrl]), () => pingRag(ragUrl)),
    runProbe(byId.get('code_executor'), getConfigurationState([env.LIBRECHAT_CODE_BASEURL]), () =>
      pingCodeExecutor(env.LIBRECHAT_CODE_BASEURL),
    ),
    runProbe(
      byId.get('blob_storage'),
      getConfigurationState([
        env.AZURE_STORAGE_CONNECTION_STRING ?? env.AZURE_STORAGE_ACCOUNT_NAME,
      ]),
      pingBlobStorage,
    ),
    runProbe(byId.get('entra_id'), getConfigurationState([env.OPENID_ISSUER]), () =>
      pingEntraId(env.OPENID_ISSUER),
    ),
    runProbe(byId.get('key_vault'), getConfigurationState([env.KEYVAULT_NAME]), () =>
      pingKeyVault(env),
    ),
  ]);

  const ragResult = checks.find(({ id }) => id === 'rag');
  const postgresResult = {
    ...createResult(
      byId.get('postgresql'),
      ragResult.status,
      ragResult.latencyMs,
      ragResult.reason,
    ),
  };
  const connections = CONNECTIONS.map((definition) => {
    if (definition.id === 'postgresql') {
      return postgresResult;
    }
    return checks.find(({ id }) => id === definition.id);
  });
  const summary = getSummary(connections);

  return {
    status: summary.failed > 0 ? 'attention' : 'operational',
    checkedAt: new Date().toISOString(),
    release: getReleaseInfo(),
    summary,
    connections,
  };
};

module.exports = {
  CHECK_TIMEOUT_MS,
  CONNECTIONS,
  getCodeHealthUrl,
  getConfigurationState,
  getConnectionStatus,
  getOpenIdDiscoveryUrl,
};
