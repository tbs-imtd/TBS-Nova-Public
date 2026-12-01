const mockFetch = jest.fn();
const mockMongoCommand = jest.fn();
const mockRedisPing = jest.fn();
const mockContainerProperties = jest.fn();
const mockLoggerWarn = jest.fn();
const mockIdentityFetch = jest.fn();
const mockCreateFoundryIdentityAuth = jest.fn(() => ({ fetch: mockIdentityFetch }));

jest.mock(
  'node-fetch',
  () =>
    (...args) =>
      mockFetch(...args),
);
jest.mock('mongoose', () => ({
  connection: {
    readyState: 1,
    db: { admin: () => ({ command: (...args) => mockMongoCommand(...args) }) },
  },
}));
jest.mock('meilisearch', () => ({
  MeiliSearch: jest.fn().mockImplementation(() => ({
    health: jest.fn().mockResolvedValue({ status: 'available' }),
  })),
}));
jest.mock('@azure/search-documents', () => ({
  AzureKeyCredential: jest.fn(),
  SearchClient: jest.fn().mockImplementation(() => ({
    getDocumentCount: jest.fn().mockResolvedValue(1),
  })),
}));
jest.mock('@azure/identity', () => ({
  DefaultAzureCredential: jest.fn().mockImplementation(() => ({
    getToken: jest.fn().mockResolvedValue({ token: 'token' }),
  })),
  ManagedIdentityCredential: jest.fn().mockImplementation(() => ({
    getToken: jest.fn().mockResolvedValue({ token: 'token' }),
  })),
}));
jest.mock('@librechat/api', () => ({
  createFoundryIdentityAuth: (...args) => mockCreateFoundryIdentityAuth(...args),
  isEnabled: (value) => value === true || value === 'true',
  ioredisClient: { ping: (...args) => mockRedisPing(...args) },
  getAzureContainerClient: jest.fn().mockResolvedValue({
    getProperties: (...args) => mockContainerProperties(...args),
  }),
}));
jest.mock('@librechat/data-schemas', () => ({
  logger: { warn: (...args) => mockLoggerWarn(...args) },
}));
jest.mock('~/server/utils/release', () => ({
  getReleaseInfo: () => ({ id: 'release-123', version: 'v2.0.0' }),
}));

const {
  CONNECTIONS,
  getCodeHealthUrl,
  getConfigurationState,
  getConnectionStatus,
  getOpenIdDiscoveryUrl,
} = require('./ConnectionStatusService');

const successfulResponse = (body = {}) => ({
  ok: true,
  status: 200,
  json: jest.fn().mockResolvedValue(body),
});

describe('ConnectionStatusService', () => {
  it('checks the configured Foundry identity endpoint without requiring or using environment keys', async () => {
    mockIdentityFetch.mockResolvedValue(successfulResponse({ data: [] }));
    const baseURL = 'https://example-dev.services.ai.azure.com/openai/v1';
    const result = await getConnectionStatus(
      { TBS_AI_DEV_QA_APIKEY: 'unused-key', TBS_AI_DEV_QA_BASEURL: 'https://unused.example' },
      {
        endpoints: {
          azureOpenAI: {
            modelGroupMap: { 'gpt-5': { group: 'foundry' } },
            groupMap: {
              foundry: {
                authType: 'managedIdentity',
                serverless: true,
                baseURL,
                models: { 'gpt-5': true },
              },
            },
          },
        },
      },
    );
    expect(mockCreateFoundryIdentityAuth).toHaveBeenCalledWith({
      authType: 'managedIdentity',
      baseURL,
    });
    expect(mockIdentityFetch).toHaveBeenCalledWith(
      `${baseURL}/models`,
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    expect(result.connections.find(({ id }) => id === 'foundry').status).toBe('connected');
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockMongoCommand.mockResolvedValue({ ok: 1 });
    mockRedisPing.mockResolvedValue('PONG');
    mockContainerProperties.mockResolvedValue({ etag: 'etag' });
  });

  it('builds the Code Executor health URL from either supported base URL shape', () => {
    expect(getCodeHealthUrl('http://codeapi:3112/v1')).toBe('http://codeapi:3112/v1/health');
    expect(getCodeHealthUrl('http://codeapi:3112')).toBe('http://codeapi:3112/v1/health');
  });

  it('normalizes the OpenID Connect discovery URL', () => {
    expect(getOpenIdDiscoveryUrl('https://login.example/tenant/v2.0')).toBe(
      'https://login.example/tenant/v2.0/.well-known/openid-configuration',
    );
    expect(
      getOpenIdDiscoveryUrl('https://login.example/tenant/v2.0/.well-known/openid-configuration'),
    ).toBe('https://login.example/tenant/v2.0/.well-known/openid-configuration');
  });

  it('distinguishes absent, partial, and complete configurations', () => {
    expect(getConfigurationState([undefined, ''])).toBe('none');
    expect(getConfigurationState(['configured', undefined])).toBe('partial');
    expect(getConfigurationState(['configured', 'configured'])).toBe('complete');
    expect(getConfigurationState(['configured'], false)).toBe('none');
  });

  it('reports every supported connection and verifies PostgreSQL through RAG', async () => {
    mockFetch.mockResolvedValue(successfulResponse({ status: 'UP' }));

    const result = await getConnectionStatus({ RAG_API_URL: 'http://rag-api:8000' });

    expect(result.connections.map(({ id }) => id)).toEqual(CONNECTIONS.map(({ id }) => id));
    expect(mockFetch).toHaveBeenCalledWith(
      new URL('http://rag-api:8000/health'),
      expect.objectContaining({ redirect: 'error' }),
    );
    expect(result.connections.find(({ id }) => id === 'rag')).toEqual(
      expect.objectContaining({ status: 'connected', check: 'direct' }),
    );
    expect(result.connections.find(({ id }) => id === 'postgresql')).toEqual(
      expect.objectContaining({ status: 'connected', check: 'via_rag' }),
    );
    expect(result.release).toEqual({ id: 'release-123', version: 'v2.0.0' });
  });

  it('supports managed identity authentication for Azure AI Search', async () => {
    const result = await getConnectionStatus({
      AZURE_AI_SEARCH_SERVICE_ENDPOINT: 'https://search.example',
      AZURE_AI_SEARCH_INDEX_NAME: 'nova-index',
      AZURE_AI_SEARCH_USE_ENTRA: 'true',
    });

    expect(result.connections.find(({ id }) => id === 'azure_ai_search')).toEqual(
      expect.objectContaining({ status: 'connected' }),
    );
  });

  it('never probes Foundry with a static key from a model group or the environment', async () => {
    const env = {
      TBS_AI_DEV_QA_BASEURL: 'https://example-dev.services.ai.azure.com/openai/v1',
      TBS_AI_DEV_QA_APIKEY: 'static-key',
      TBS_AI_UAT_PRD_BASEURL: 'https://example-prd.services.ai.azure.com/openai/v1',
      TBS_AI_UAT_PRD_APIKEY: 'static-key',
    };
    const keyGroup = {
      endpoints: {
        azureOpenAI: {
          modelGroupMap: { 'gpt-5': { group: 'foundry' } },
          groupMap: {
            foundry: {
              apiKey: 'static-key',
              serverless: true,
              baseURL: env.TBS_AI_DEV_QA_BASEURL,
              models: { 'gpt-5': true },
            },
          },
        },
      },
    };

    const unconfigured = await getConnectionStatus(env);
    const keyBased = await getConnectionStatus(env, keyGroup);

    expect(unconfigured.connections.find(({ id }) => id === 'foundry').status).toBe(
      'not_configured',
    );
    expect(keyBased.connections.find(({ id }) => id === 'foundry')).toEqual(
      expect.objectContaining({ status: 'failed', reason: 'misconfigured' }),
    );
    expect(mockCreateFoundryIdentityAuth).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ headers: expect.objectContaining({ 'api-key': 'static-key' }) }),
    );
  });

  it('sanitizes authentication failures without returning provider errors', async () => {
    mockIdentityFetch.mockResolvedValue({ ok: false, status: 403, json: jest.fn() });
    const baseURL = 'https://example-dev.services.ai.azure.com/openai/v1';

    const result = await getConnectionStatus(
      {},
      {
        endpoints: {
          azureOpenAI: {
            modelGroupMap: { 'gpt-5': { group: 'foundry' } },
            groupMap: {
              foundry: {
                authType: 'managedIdentity',
                serverless: true,
                baseURL,
                models: { 'gpt-5': true },
              },
            },
          },
        },
      },
    );
    const foundry = result.connections.find(({ id }) => id === 'foundry');

    expect(foundry).toEqual(expect.objectContaining({ status: 'failed', reason: 'unauthorized' }));
    expect(foundry).not.toHaveProperty('error');
    expect(result.status).toBe('attention');
  });
});
