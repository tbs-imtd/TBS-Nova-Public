jest.mock('~/server/services/ModelPolicyService', () => ({
  filterAvailableModels: jest.fn(async ({ modelsConfig }) => modelsConfig),
}));
jest.mock('@librechat/data-schemas', () => ({
  logger: {
    error: jest.fn(),
  },
}));

jest.mock('librechat-data-provider', () => ({
  CacheKeys: {
    CONFIG_STORE: 'CONFIG_STORE',
    MODELS_CONFIG: 'MODELS_CONFIG',
  },
  EModelEndpoint: {
    openAI: 'openAI',
    agents: 'agents',
    assistants: 'assistants',
    azureAssistants: 'azureAssistants',
    azureOpenAI: 'azureOpenAI',
    google: 'google',
    anthropic: 'anthropic',
    custom: 'custom',
    bedrock: 'bedrock',
  },
  getEnabledEndpoints: jest.fn(),
}));

jest.mock('~/server/services/Config', () => ({
  loadDefaultModels: jest.fn(),
  loadConfigModels: jest.fn(),
  filterModelsConfigByEnabledEndpoints: (...args) =>
    require('~/server/services/Config/filterModelsConfigByEnabledEndpoints')(...args),
}));

const mockCache = {
  get: jest.fn(),
  set: jest.fn(),
};

jest.mock('~/cache', () => ({
  getLogStores: jest.fn(() => mockCache),
}));

const { EModelEndpoint, getEnabledEndpoints } = require('librechat-data-provider');
const { loadDefaultModels, loadConfigModels } = require('~/server/services/Config');
const { loadModels, filterModelsConfigByEnabledEndpoints } = require('../ModelController');

describe('ModelController', () => {
  const request = { user: { id: 'test-user-id', role: 'user' } };

  beforeEach(() => {
    jest.clearAllMocks();
    mockCache.get.mockResolvedValue(null);
    mockCache.set.mockResolvedValue(undefined);
  });

  it('filters merged model config to enabled Nova endpoints', async () => {
    getEnabledEndpoints.mockReturnValue([EModelEndpoint.agents, EModelEndpoint.azureOpenAI]);
    loadDefaultModels.mockResolvedValue({
      [EModelEndpoint.openAI]: ['gpt-4.1'],
      [EModelEndpoint.azureOpenAI]: ['gpt-5'],
      [EModelEndpoint.google]: ['gemini-2.5-pro'],
      [EModelEndpoint.anthropic]: ['claude-sonnet-4.5'],
    });
    loadConfigModels.mockResolvedValue({
      [EModelEndpoint.azureOpenAI]: ['gpt-5.4'],
    });

    await expect(loadModels(request)).resolves.toEqual({
      [EModelEndpoint.azureOpenAI]: ['gpt-5.4'],
    });
  });

  it('keeps configured custom model endpoints when custom is enabled', () => {
    getEnabledEndpoints.mockReturnValue([EModelEndpoint.azureOpenAI, EModelEndpoint.custom]);

    expect(
      filterModelsConfigByEnabledEndpoints({
        [EModelEndpoint.openAI]: ['gpt-4.1'],
        [EModelEndpoint.azureOpenAI]: ['gpt-5.4'],
        Mistral: ['mistral-large-latest'],
      }),
    ).toEqual({
      [EModelEndpoint.azureOpenAI]: ['gpt-5.4'],
      Mistral: ['mistral-large-latest'],
    });
  });
});
