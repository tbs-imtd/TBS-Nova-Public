const mockCacheStore = new Map();

jest.mock('~/cache', () => ({
  getLogStores: jest.fn(() => ({
    get: jest.fn((key) => Promise.resolve(mockCacheStore.get(key))),
    set: jest.fn((key, value) => {
      mockCacheStore.set(key, value);
      return Promise.resolve(true);
    }),
    delete: jest.fn((key) => {
      mockCacheStore.delete(key);
      return Promise.resolve(true);
    }),
    clear: jest.fn(() => {
      mockCacheStore.clear();
      return Promise.resolve(true);
    }),
  })),
}));

const mockFindOne = jest.fn();
const mockFindOneAndUpdate = jest.fn();

jest.mock('~/models/AICapabilitiesConfig', () => ({
  findOne: mockFindOne,
  findOneAndUpdate: mockFindOneAndUpdate,
}));

const leanResult = (value) => ({
  lean: jest.fn().mockResolvedValue(value),
});

describe('AICapabilitiesService', () => {
  let originalEnv;
  let service;

  beforeEach(() => {
    jest.resetModules();
    mockCacheStore.clear();
    originalEnv = process.env;
    process.env = {
      ...originalEnv,
      DEEP_RESEARCH_ENABLED: 'true',
      WEB_SEARCH_MAX_RESULTS: '5',
      AZURE_OPENAI_API_KEY: 'key',
      AZURE_OPENAI_ENDPOINT: 'https://resource.openai.azure.com',
      NOVA_ENABLE_CLICKHOUSE_CODE_INTERPRETER: 'false',
      NOVA_ENABLE_LOCAL_CODE_INTERPRETER: 'false',
    };
    mockFindOne.mockReset();
    mockFindOneAndUpdate.mockReset();
    mockFindOne.mockReturnValue(leanResult(null));
    service = require('./AICapabilitiesService');
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('returns defaults when no admin config exists', async () => {
    const config = await service.getEffectiveAICapabilitiesConfig({
      interfaceConfig: { webSearch: true },
      webSearch: { searchProvider: 'searxng', searxngInstanceUrl: '${SEARXNG_INSTANCE_URL}' },
    });

    expect(config.webSearch.searchProvider).toBe('azure_web_search');
    expect(config.webSearch.maxResults).toBe(5);
    expect(config.webSearch.allowedDomains).toEqual([]);
    expect(config.webSearch.blockedDomains).toEqual([]);
    expect(config.deepResearch.maxSearchQueries).toBe(8);
    expect(config.deepResearch.maxFinalSources).toBe(20);
    expect(config.deepResearch.allowedDomains).toEqual([]);
    expect(config.deepResearch.blockedDomains).toEqual([]);
    expect(config.deepResearch.defaultSearchProvider).toBe('azure_deep_research');
    expect(config.codeInterpreter).toMatchObject({
      enabled: false,
      provider: 'local_code_api',
      localFallbackEnabled: false,
      maxRuntimeMs: 900000,
      maxToolCalls: 12,
    });
    expect(config.status.currentWebSearchProvider).toBe('azure_web_search');
    expect(config.status.currentCodeInterpreterProvider).toBe('local_code_api');
    expect(config.status.codeInterpreterConfigured).toBe(false);
  });

  it('enables Protected B Source Analysis from tracked YAML when no admin override exists', async () => {
    const config = await service.getEffectiveAICapabilitiesConfig({
      interfaceConfig: { protectedBResearch: true },
    });

    expect(config.protectedBResearch.enabled).toBe(true);
  });

  it('enables Deep Research from tracked YAML when no admin override exists', async () => {
    process.env.DEEP_RESEARCH_ENABLED = 'false';
    const config = await service.getEffectiveAICapabilitiesConfig({
      interfaceConfig: { deepResearch: true },
    });

    expect(config.deepResearch.enabled).toBe(true);
  });

  it('defaults regular web search to Azure native search when YAML does not specify a provider', async () => {
    const config = await service.getEffectiveAICapabilitiesConfig({
      interfaceConfig: { webSearch: true },
      webSearch: {},
    });

    expect(config.webSearch).toMatchObject({
      searchProvider: 'azure_web_search',
      defaultMode: 'default',
      sourceProfile: 'canada_first',
      allowedDomains: [],
      blockedDomains: [],
      providerFallbackEnabled: false,
    });
  });

  it('does not enable Code Interpreter when YAML disables run code', async () => {
    const config = await service.getEffectiveAICapabilitiesConfig({
      interfaceConfig: { runCode: false, webSearch: true },
      webSearch: {},
      endpoints: {
        agents: {
          capabilities: ['web_search'],
        },
      },
    });

    expect(config.codeInterpreter.enabled).toBe(false);

    const appConfig = await service.applyAICapabilitiesOverridesToAppConfig({
      interfaceConfig: { runCode: false, webSearch: true },
      webSearch: {},
      endpoints: {
        agents: {
          capabilities: ['web_search'],
        },
      },
    });

    expect(appConfig.interfaceConfig.runCode).toBe(false);
    expect(appConfig.endpoints.agents.capabilities).not.toContain('execute_code');
  });

  it('does not add web search when the agent capability allowlist omits it', async () => {
    const appConfig = await service.applyAICapabilitiesOverridesToAppConfig({
      interfaceConfig: { webSearch: true },
      webSearch: {},
      endpoints: {
        agents: {
          capabilities: ['file_search'],
        },
      },
    });

    expect(appConfig.interfaceConfig.webSearch).toBe(true);
    expect(appConfig.endpoints.agents.capabilities).toContain('file_search');
    expect(appConfig.endpoints.agents.capabilities).not.toContain('web_search');
  });

  it('keeps Code Interpreter disabled even when runCode is true', async () => {
    const appConfig = await service.applyAICapabilitiesOverridesToAppConfig({
      interfaceConfig: { runCode: true, webSearch: true },
      webSearch: {},
      endpoints: {
        agents: {
          capabilities: ['web_search'],
        },
      },
    });

    expect(appConfig.interfaceConfig.runCode).toBe(false);
    expect(appConfig.endpoints.agents.capabilities).toContain('web_search');
    expect(appConfig.endpoints.agents.capabilities).not.toContain('execute_code');
  });

  it('allows Code Interpreter when explicitly enabled by environment', async () => {
    process.env.NOVA_ENABLE_CLICKHOUSE_CODE_INTERPRETER = 'true';
    process.env.NODE_ENV = 'production';

    const appConfig = await service.applyAICapabilitiesOverridesToAppConfig({
      interfaceConfig: { runCode: false, webSearch: true },
      webSearch: {},
      endpoints: {
        agents: {
          capabilities: ['web_search'],
        },
      },
    });

    expect(appConfig.interfaceConfig.runCode).toBe(true);
    expect(appConfig.endpoints.agents.capabilities).toContain('execute_code');
    expect(appConfig.endpoints.agents.capabilities).toContain('web_search');
  });

  it('accepts the legacy local Code Interpreter gate as a compatibility alias', async () => {
    delete process.env.NOVA_ENABLE_CLICKHOUSE_CODE_INTERPRETER;
    process.env.NOVA_ENABLE_LOCAL_CODE_INTERPRETER = 'true';

    const config = await service.getEffectiveAICapabilitiesConfig({
      interfaceConfig: { runCode: false },
      webSearch: {},
    });

    expect(config.codeInterpreter).toMatchObject({
      enabled: true,
      provider: 'local_code_api',
    });
  });

  it('uses YAML max regular web search results when no env override is set', async () => {
    delete process.env.WEB_SEARCH_MAX_RESULTS;

    const config = await service.getEffectiveAICapabilitiesConfig({
      interfaceConfig: { webSearch: true },
      webSearch: {
        searchProvider: 'searxng',
        searxngInstanceUrl: '${SEARXNG_INSTANCE_URL}',
        maxResults: 12,
      },
    });

    expect(config.webSearch.maxResults).toBe(12);
  });

  it('normalizes legacy SearXNG web-search config to Azure web search', async () => {
    delete process.env.SEARXNG_INSTANCE_URL;

    const config = await service.getEffectiveAICapabilitiesConfig({
      interfaceConfig: { webSearch: true },
      webSearch: { searchProvider: 'searxng', searxngInstanceUrl: '${SEARXNG_INSTANCE_URL}' },
    });

    expect(config.webSearch.searchProvider).toBe('azure_web_search');
    expect(config.status.currentWebSearchProvider).toBe('azure_web_search');
  });

  it('normalizes legacy regular web-search provider updates to Azure web search', async () => {
    mockFindOneAndUpdate.mockReturnValue(
      leanResult({
        webSearch: {
          enabled: true,
          searchProvider: 'azure_web_search',
          defaultMode: 'default',
          sourceProfile: 'canada_first',
          providerFallbackEnabled: false,
          searxngSnippetOnly: false,
          safeSearch: 1,
          searchTimeoutMs: 7500,
          maxResults: 5,
        },
      }),
    );

    const config = await service.upsertAICapabilitiesConfig({
      appConfig: {
        interfaceConfig: { webSearch: true },
        webSearch: {
          searchProvider: 'searxng',
          searxngInstanceUrl: '${SEARXNG_INSTANCE_URL}',
          serperApiKey: '${SERPER_API_KEY}',
        },
      },
      payload: {
        webSearch: {
          searchProvider: 'serper',
        },
      },
    });

    expect(config.webSearch.searchProvider).toBe('azure_web_search');
  });

  it('normalizes Azure domain filters for web search and Deep Research', async () => {
    mockFindOneAndUpdate.mockReturnValue(
      leanResult({
        webSearch: {
          enabled: true,
          searchProvider: 'azure_web_search',
          defaultMode: 'default',
          sourceProfile: 'canada_first',
          allowedDomains: ['canada.ca', 'gc.ca'],
          blockedDomains: ['facebook.com', 'x.com'],
          providerFallbackEnabled: false,
          searxngSnippetOnly: false,
          safeSearch: 1,
          searchTimeoutMs: 7500,
          maxResults: 5,
        },
        deepResearch: {
          enabled: true,
          defaultSearchProvider: 'azure_deep_research',
          defaultMode: 'default',
          defaultReportDepth: 'standard',
          sourceProfile: 'canada_first',
          allowedDomains: ['canada.ca'],
          blockedDomains: ['reddit.com'],
          qualityPreset: 'balanced',
          maxSearchQueries: 8,
          searchResultsPerQuery: 10,
          maxCandidateSources: 50,
          maxFinalSources: 20,
          requestTimeoutMs: 900000,
        },
      }),
    );

    const config = await service.upsertAICapabilitiesConfig({
      appConfig: {
        interfaceConfig: { webSearch: true },
        webSearch: {},
      },
      payload: {
        webSearch: {
          allowedDomains: ['https://Canada.ca/en/services', 'gc.ca', 'canada.ca'],
          blockedDomains: ['facebook.com', 'https://x.com/some/path'],
        },
        deepResearch: {
          allowedDomains: ['https://canada.ca'],
          blockedDomains: ['reddit.com/r/test'],
        },
      },
    });

    expect(config.webSearch.allowedDomains).toEqual(['canada.ca', 'gc.ca']);
    expect(config.webSearch.blockedDomains).toEqual(['facebook.com', 'x.com']);
    expect(config.deepResearch.allowedDomains).toEqual(['canada.ca']);
    expect(config.deepResearch.blockedDomains).toEqual(['reddit.com']);
    expect(mockFindOneAndUpdate.mock.calls[0][1].$set.webSearch).toMatchObject({
      allowedDomains: ['canada.ca', 'gc.ca'],
      blockedDomains: ['facebook.com', 'x.com'],
    });
    expect(mockFindOneAndUpdate.mock.calls[0][1].$set.deepResearch).toMatchObject({
      allowedDomains: ['canada.ca'],
      blockedDomains: ['reddit.com'],
    });
  });

  it('rejects domains that are both allowed and blocked', async () => {
    await expect(
      service.upsertAICapabilitiesConfig({
        appConfig: {
          interfaceConfig: { webSearch: true },
          webSearch: {},
        },
        payload: {
          webSearch: {
            allowedDomains: ['canada.ca'],
            blockedDomains: ['https://canada.ca/en'],
          },
        },
      }),
    ).rejects.toThrow('canada.ca cannot be both allowed and blocked.');
  });

  it('keeps regular web search and Deep Research limits separate', async () => {
    mockFindOne.mockReturnValue(
      leanResult({
        webSearch: {
          enabled: true,
          searchProvider: 'searxng',
          defaultMode: 'default',
          sourceProfile: 'canada_first',
          providerFallbackEnabled: false,
          searxngSnippetOnly: true,
          safeSearch: 2,
          searchTimeoutMs: 4000,
          maxResults: 3,
        },
        deepResearch: {
          enabled: true,
          defaultSearchProvider: 'nova_searxng',
          defaultMode: 'full',
          defaultReportDepth: 'deep',
          sourceProfile: 'canada_first',
          qualityPreset: 'balanced',
          maxSearchQueries: 8,
          searchResultsPerQuery: 10,
          maxCandidateSources: 50,
          maxFinalSources: 20,
          requestTimeoutMs: 900000,
        },
      }),
    );

    const config = await service.getEffectiveAICapabilitiesConfig({
      interfaceConfig: { webSearch: true },
      webSearch: { searchProvider: 'serper' },
    });

    expect(config.webSearch.maxResults).toBe(3);
    expect(config.deepResearch.maxFinalSources).toBe(20);
  });

  it('normalizes the legacy Azure web search Deep Research provider', async () => {
    mockFindOneAndUpdate.mockReturnValue(
      leanResult({
        deepResearch: {
          enabled: true,
          defaultSearchProvider: 'azure_deep_research',
          defaultMode: 'full',
          defaultReportDepth: 'deep',
          sourceProfile: 'canada_first',
          qualityPreset: 'balanced',
          maxSearchQueries: 8,
          searchResultsPerQuery: 10,
          maxCandidateSources: 50,
          maxFinalSources: 20,
          requestTimeoutMs: 900000,
        },
      }),
    );

    const config = await service.upsertAICapabilitiesConfig({
      appConfig: { webSearch: {} },
      payload: {
        deepResearch: {
          defaultSearchProvider: 'azure_web_search',
        },
      },
    });

    expect(config.deepResearch.defaultSearchProvider).toBe('azure_deep_research');
  });

  it('allows Azure Deep Research when Azure OpenAI is configured', async () => {
    process.env.AZURE_KEY = 'key';
    process.env.AZURE_BASE_URL = 'https://resource.openai.azure.com/openai/v1/';
    process.env.DEEP_RESEARCH_AZURE_MODEL = 'o3-deep-research-prod';

    const config = await service.getEffectiveAICapabilitiesConfig({
      endpoints: {
        azureOpenAI: {
          groups: [
            {
              apiKey: '${AZURE_KEY}',
              baseURL: '${AZURE_BASE_URL}',
              serverless: true,
            },
          ],
        },
      },
      webSearch: {},
    });

    expect(config.status.azureDeepResearchConfigured).toBe(true);
    expect(config.status.azureDeepResearchDeploymentConfigured).toBe(true);
    expect(config.status.azureDeepResearchDeploymentName).toBe('o3-deep-research-prod');
    expect(config.status.currentDeepResearchProvider).toBe('azure_deep_research');
  });

  it('recognizes keyless Foundry groups without environment keys', async () => {
    delete process.env.AZURE_OPENAI_API_KEY;
    delete process.env.AZGPT54_APIKEY;
    const config = await service.getEffectiveAICapabilitiesConfig({
      endpoints: {
        azureOpenAI: {
          modelNames: ['gpt-5.4'],
          modelGroupMap: { 'gpt-5.4': { group: 'foundry' } },
          groupMap: {
            foundry: {
              authType: 'managedIdentity',
              serverless: true,
              baseURL: 'https://example-dev.services.ai.azure.com/openai/v1',
              models: { 'gpt-5.4': true },
            },
          },
        },
      },
    });
    expect(config.status.azureDeepResearchConfigured).toBe(true);
  });

  it('allows Azure Responses research when native o3 Deep Research has no deployment name', async () => {
    delete process.env.DEEP_RESEARCH_AZURE_MODEL;
    delete process.env.AZURE_DEEP_RESEARCH_MODEL;
    delete process.env.AZURE_DEEP_RESEARCH_DEPLOYMENT;
    delete process.env.AZURE_OPENAI_DEEP_RESEARCH_DEPLOYMENT;
    process.env.AZURE_KEY = 'key';
    process.env.AZURE_BASE_URL = 'https://resource.openai.azure.com/openai/v1/';

    const config = await service.getEffectiveAICapabilitiesConfig({
      endpoints: {
        azureOpenAI: {
          groups: [
            {
              apiKey: '${AZURE_KEY}',
              baseURL: '${AZURE_BASE_URL}',
              serverless: true,
            },
          ],
        },
      },
      webSearch: {},
    });

    expect(config.status.azureDeepResearchAllowed).toBe(true);
    expect(config.status.azureDeepResearchConfigured).toBe(true);
    expect(config.status.azureDeepResearchDeploymentConfigured).toBe(false);
    expect(config.status.azureDeepResearchDeploymentName).toBe('o3-deep-research');
    expect(config.status.warnings).not.toContain('azure_deep_research_deployment_missing');
  });

  it('rejects final source limits larger than candidate source limits', async () => {
    await expect(
      service.upsertAICapabilitiesConfig({
        appConfig: {
          webSearch: {
            searchProvider: 'searxng',
            searxngInstanceUrl: '${SEARXNG_INSTANCE_URL}',
          },
        },
        payload: {
          deepResearch: {
            maxCandidateSources: 10,
            maxFinalSources: 20,
          },
        },
      }),
    ).rejects.toThrow('maxFinalSources cannot exceed maxCandidateSources');
  });

  it('normalizes legacy Azure Code Interpreter records to ClickHouse Code Interpreter', async () => {
    delete process.env.AZURE_OPENAI_API_KEY;
    delete process.env.AZURE_OPENAI_ENDPOINT;
    delete process.env.AZGPT54_APIKEY;
    delete process.env.AZGPT54_BASEURL;
    delete process.env.AZGPT54_INST_NAME;

    mockFindOne.mockReturnValue(
      leanResult({
        codeInterpreter: {
          enabled: true,
          provider: 'azure_code_interpreter',
          localFallbackEnabled: false,
          maxRuntimeMs: 900000,
          maxToolCalls: 12,
        },
      }),
    );

    const config = await service.getEffectiveAICapabilitiesConfig({
      interfaceConfig: { runCode: true },
      webSearch: {},
    });

    expect(config.codeInterpreter).toMatchObject({
      enabled: false,
      provider: 'local_code_api',
      localFallbackEnabled: false,
    });
    expect(config.status.codeInterpreterConfigured).toBe(false);
  });

  it('normalizes direct Code Interpreter updates to the ClickHouse deployment settings', async () => {
    process.env.NOVA_ENABLE_CLICKHOUSE_CODE_INTERPRETER = 'true';
    mockFindOneAndUpdate.mockReturnValue(
      leanResult({
        codeInterpreter: {
          enabled: true,
          provider: 'local_code_api',
          localFallbackEnabled: true,
          maxRuntimeMs: 900000,
          maxToolCalls: 12,
        },
      }),
    );

    const config = await service.upsertAICapabilitiesConfig({
      appConfig: {
        interfaceConfig: { runCode: true },
        webSearch: {},
      },
      payload: {
        codeInterpreter: {
          enabled: true,
          provider: 'local_code_api',
          localFallbackEnabled: true,
        },
      },
    });

    expect(config.codeInterpreter).toMatchObject({
      enabled: true,
      provider: 'local_code_api',
      localFallbackEnabled: false,
    });
    expect(mockFindOneAndUpdate.mock.calls[0][1].$set.codeInterpreter).toMatchObject({
      enabled: true,
      provider: 'local_code_api',
      localFallbackEnabled: false,
    });
  });

  it('applies Code Interpreter settings to interface and agent capabilities', async () => {
    mockFindOne.mockReturnValue(
      leanResult({
        codeInterpreter: {
          enabled: false,
          provider: 'azure_code_interpreter',
          localFallbackEnabled: false,
          maxRuntimeMs: 900000,
          maxToolCalls: 12,
        },
      }),
    );

    const config = await service.applyAICapabilitiesOverridesToAppConfig({
      interfaceConfig: { runCode: true, webSearch: true },
      webSearch: {},
      endpoints: {
        agents: {
          capabilities: ['execute_code', 'web_search'],
        },
      },
    });

    expect(config.interfaceConfig.runCode).toBe(false);
    expect(config.endpoints.agents.capabilities).not.toContain('execute_code');
    expect(config.endpoints.agents.capabilities).toContain('web_search');
  });
});
