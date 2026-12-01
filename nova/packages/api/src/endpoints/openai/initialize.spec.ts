import {
  AuthType,
  FileSources,
  SearchProviders,
  DataClassification,
  EModelEndpoint,
} from 'librechat-data-provider';
import type { BaseInitializeParams } from '~/types';
import type { getOpenAIConfig } from './config';

const mockValidateEndpointURL = jest.fn();
jest.mock('~/auth', () => ({
  validateEndpointURL: (...args: unknown[]) => mockValidateEndpointURL(...args),
}));

const mockGetOpenAIConfig = jest.fn().mockReturnValue({
  llmConfig: { model: 'gpt-4' },
  configOptions: {},
});
jest.mock('./config', () => ({
  getOpenAIConfig: (...args: unknown[]) => mockGetOpenAIConfig(...args),
}));

jest.mock('~/utils', () => ({
  ...jest.requireActual('~/utils'),
  getAzureCredentials: jest.fn(),
  resolveHeaders: jest.fn(() => ({})),
  isUserProvided: (val: string) => val === 'user_provided',
  checkUserKeyExpiry: jest.fn(),
}));

import { getAzureCredentials } from '~/utils';
import { initializeOpenAI } from './initialize';

function createParams(
  env: Record<string, string | undefined>,
): BaseInitializeParams & { _restore: () => void } {
  const savedEnv: Record<string, string | undefined> = {};
  for (const key of Object.keys(env)) {
    savedEnv[key] = process.env[key];
  }
  Object.assign(process.env, env);

  const db = {
    getUserKeyValues: jest.fn().mockResolvedValue({
      apiKey: 'sk-user-key',
      baseURL: 'https://user-proxy.example.com/v1',
    }),
  } as unknown as BaseInitializeParams['db'];

  const params: BaseInitializeParams = {
    req: {
      user: { id: 'user-1' },
      body: { key: '2099-01-01' },
      config: { endpoints: {} },
    } as unknown as BaseInitializeParams['req'],
    endpoint: EModelEndpoint.openAI,
    model_parameters: { model: 'gpt-4' },
    db,
  };

  const restore = () => {
    for (const key of Object.keys(env)) {
      if (savedEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = savedEnv[key];
      }
    }
  };

  return Object.assign(params, { _restore: restore });
}

describe('initializeOpenAI – SSRF guard wiring', () => {
  it('initializes a configured identity group without a key or api-key header', async () => {
    const params = createParams({ AZURE_API_KEY: undefined });
    params.endpoint = EModelEndpoint.azureOpenAI;
    params.model_parameters = { model: 'gpt-5' };
    params.req.config = {
      config: {},
      fileStrategy: FileSources.local,
      imageOutputType: 'png',
      endpoints: {
        azureOpenAI: {
          isValid: true,
          errors: [],
          modelNames: ['gpt-5'],
          modelGroupMap: { 'gpt-5': { group: 'foundry' } },
          groupMap: {
            foundry: {
              authType: 'managedIdentity',
              serverless: true,
              baseURL: 'https://example-dev.services.ai.azure.com/openai/v1',
              models: { 'gpt-5': true },
            },
          },
        },
      },
    };
    try {
      await initializeOpenAI(params);
      expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
        '',
        expect.objectContaining({ azureAuthType: 'managedIdentity', headers: {} }),
        EModelEndpoint.azureOpenAI,
      );
    } finally {
      params._restore();
    }
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it('should call validateEndpointURL when OPENAI_REVERSE_PROXY is user_provided', async () => {
    const params = createParams({
      OPENAI_API_KEY: 'sk-test',
      OPENAI_REVERSE_PROXY: AuthType.USER_PROVIDED,
    });

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockValidateEndpointURL).toHaveBeenCalledTimes(1);
    expect(mockValidateEndpointURL).toHaveBeenCalledWith(
      'https://user-proxy.example.com/v1',
      EModelEndpoint.openAI,
      undefined,
    );
    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'sk-test',
      expect.objectContaining({
        reverseProxyUrl: 'https://user-proxy.example.com/v1',
        baseURLIsUserProvided: true,
        allowedAddresses: undefined,
      }),
      EModelEndpoint.openAI,
    );
  });

  it('should NOT call validateEndpointURL when OPENAI_REVERSE_PROXY is a system URL', async () => {
    const params = createParams({
      OPENAI_API_KEY: 'sk-test',
      OPENAI_REVERSE_PROXY: 'https://api.openai.com/v1',
    });

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockValidateEndpointURL).not.toHaveBeenCalled();
  });

  it('should NOT call validateEndpointURL when baseURL is falsy', async () => {
    const params = createParams({
      OPENAI_API_KEY: 'sk-test',
    });

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockValidateEndpointURL).not.toHaveBeenCalled();
  });

  it('should propagate SSRF rejection from validateEndpointURL', async () => {
    mockValidateEndpointURL.mockRejectedValueOnce(
      new Error('Base URL for openAI targets a restricted address.'),
    );

    const params = createParams({
      OPENAI_API_KEY: 'sk-test',
      OPENAI_REVERSE_PROXY: AuthType.USER_PROVIDED,
    });

    try {
      await expect(initializeOpenAI(params)).rejects.toThrow('targets a restricted address');
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockGetOpenAIConfig).not.toHaveBeenCalled();
  });

  it('should not validate a stale user Azure URL when an admin model group baseURL is selected', async () => {
    const params = createParams({
      AZURE_API_KEY: 'az-env-key',
      AZURE_OPENAI_BASEURL: AuthType.USER_PROVIDED,
    });
    params.endpoint = EModelEndpoint.azureOpenAI;
    params.model_parameters = { model: 'gpt-4o' };
    params.req.config = {
      endpoints: {
        [EModelEndpoint.azureOpenAI]: {
          modelGroupMap: {
            'gpt-4o': { group: 'serverless-group' },
          },
          groupMap: {
            'serverless-group': {
              apiKey: 'az-admin-key',
              baseURL: 'https://admin-azure.example.com/openai/deployments/gpt-4o',
              version: '2024-10-21',
              serverless: true,
            },
          },
        },
      },
    } as unknown as BaseInitializeParams['req']['config'];

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockValidateEndpointURL).not.toHaveBeenCalled();
    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'az-admin-key',
      expect.objectContaining({
        reverseProxyUrl: 'https://admin-azure.example.com/openai/deployments/gpt-4o',
        baseURLIsUserProvided: false,
      }),
      EModelEndpoint.azureOpenAI,
    );
  });

  it('omits api-version for serverless Foundry Responses API groups', async () => {
    const params = createParams({ AZURE_API_KEY: 'az-env-key' });
    params.endpoint = EModelEndpoint.azureOpenAI;
    params.model_parameters = { model: 'gpt-5.6-terra' };
    params.req.config = {
      endpoints: {
        [EModelEndpoint.azureOpenAI]: {
          modelGroupMap: {
            'gpt-5.6-terra': { group: 'foundry-group' },
          },
          groupMap: {
            'foundry-group': {
              apiKey: 'az-admin-key',
              baseURL: 'https://example.services.ai.azure.com/api/projects/test/openai/v1',
              version: 'v1',
              serverless: true,
              addParams: { useResponsesApi: true },
            },
          },
        },
      },
    } as unknown as BaseInitializeParams['req']['config'];

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'az-admin-key',
      expect.objectContaining({ defaultQuery: undefined }),
      EModelEndpoint.azureOpenAI,
    );
  });

  it('preserves api-version for serverless chat-completions groups', async () => {
    const params = createParams({ AZURE_API_KEY: 'az-env-key' });
    params.endpoint = EModelEndpoint.azureOpenAI;
    params.model_parameters = { model: 'gpt-4o' };
    params.req.config = {
      endpoints: {
        [EModelEndpoint.azureOpenAI]: {
          modelGroupMap: {
            'gpt-4o': { group: 'serverless-group' },
          },
          groupMap: {
            'serverless-group': {
              apiKey: 'az-admin-key',
              baseURL: 'https://example.openai.azure.com/openai/deployments/gpt-4o',
              version: '2024-10-21',
              serverless: true,
            },
          },
        },
      },
    } as unknown as BaseInitializeParams['req']['config'];

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'az-admin-key',
      expect.objectContaining({ defaultQuery: { 'api-version': '2024-10-21' } }),
      EModelEndpoint.azureOpenAI,
    );
  });
});

describe('initializeOpenAI – custom headers', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it('forwards configured endpoint headers (merged over endpoints.all) to getOpenAIConfig', async () => {
    const params = createParams({ OPENAI_API_KEY: 'sk-test' });
    (params.req.config as { endpoints: Record<string, unknown> }).endpoints = {
      all: { headers: { 'X-Common': 'all', 'X-Override': 'all' } },
      [EModelEndpoint.openAI]: {
        headers: { 'X-Override': 'openai', 'cf-aig-metadata': '{{LIBRECHAT_BODY_CONVERSATIONID}}' },
      },
    };

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    const options = mockGetOpenAIConfig.mock.calls[0][1] as { headers?: Record<string, string> };
    expect(options.headers).toEqual({
      'X-Common': 'all',
      'X-Override': 'openai',
      'cf-aig-metadata': '{{LIBRECHAT_BODY_CONVERSATIONID}}',
    });
  });

  it('does not set headers when none are configured', async () => {
    const params = createParams({ OPENAI_API_KEY: 'sk-test' });

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    const options = mockGetOpenAIConfig.mock.calls[0][1] as { headers?: Record<string, string> };
    expect(options.headers).toBeUndefined();
  });

  it('withholds configured headers when the user supplies the base URL', async () => {
    const params = createParams({
      OPENAI_API_KEY: 'sk-test',
      OPENAI_REVERSE_PROXY: AuthType.USER_PROVIDED,
    });
    (params.req.config as { endpoints: Record<string, unknown> }).endpoints = {
      [EModelEndpoint.openAI]: { headers: { 'X-Secret': '${GATEWAY_SECRET}' } },
    };

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    const options = mockGetOpenAIConfig.mock.calls[0][1] as { headers?: Record<string, string> };
    expect(options.headers).toBeUndefined();
  });

  it('applies endpoints.all headers to the env-based Azure path, unresolved at init', async () => {
    (getAzureCredentials as jest.Mock).mockReturnValueOnce({ azureOpenAIApiKey: 'az-key' });
    const params = createParams({ AZURE_API_KEY: 'az-key' });
    params.endpoint = EModelEndpoint.azureOpenAI;
    (params.req.config as { endpoints: Record<string, unknown> }).endpoints = {
      all: { headers: { 'X-Global': '{{LIBRECHAT_USER_ID}}' } },
    };

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    const options = mockGetOpenAIConfig.mock.calls[0][1] as { headers?: Record<string, string> };
    // Left unresolved here; request-time resolveConfigHeaders resolves it once
    expect(options.headers).toEqual({ 'X-Global': '{{LIBRECHAT_USER_ID}}' });
  });
});

describe('initializeOpenAI – provider web search policy', () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it.each([
    { classification: DataClassification.unclassified, webSearch: false, searchAllowed: false },
    { classification: DataClassification.protected_b, webSearch: true, searchAllowed: false },
    { classification: DataClassification.unclassified, webSearch: true, searchAllowed: true },
  ])(
    'enforces search permission after Azure model defaults: %j',
    async ({ classification, webSearch, searchAllowed }) => {
      const actualConfig = jest.requireActual<{ getOpenAIConfig: typeof getOpenAIConfig }>(
        './config',
      );
      mockGetOpenAIConfig.mockImplementationOnce(actualConfig.getOpenAIConfig);
      const params = createParams({ AZURE_API_KEY: 'az-env-key' });
      params.endpoint = EModelEndpoint.azureOpenAI;
      params.model_parameters = { model: 'gpt-5.1', web_search: webSearch };
      params.req.body.dataClassification = classification;
      params.req.config = {
        config: {},
        fileStrategy: FileSources.local,
        imageOutputType: 'png',
        webSearch: { enabled: true, searchProvider: SearchProviders.AZURE_WEB_SEARCH },
        endpoints: {
          [EModelEndpoint.azureOpenAI]: {
            isValid: true,
            errors: [],
            modelNames: ['gpt-5.1'],
            modelGroupMap: { 'gpt-5.1': { group: 'test' } },
            groupMap: {
              test: {
                apiKey: 'az-admin-key',
                instanceName: 'test-instance',
                models: {
                  'gpt-5.1': {
                    deploymentName: 'gpt-5.1',
                    version: '2025-04-01-preview',
                  },
                },
                addParams: { web_search: true },
                dropParams: ['temperature'],
              },
            },
          },
        },
      } as BaseInitializeParams['req']['config'];

      try {
        const result = await initializeOpenAI(params);
        expect(result.tools).toEqual(searchAllowed ? [{ type: 'web_search' }] : []);
      } finally {
        params._restore();
      }
    },
  );

  it('drops provider web search for Protected B while preserving Azure group dropParams', async () => {
    const params = createParams({ AZURE_API_KEY: 'az-env-key' });
    params.endpoint = EModelEndpoint.azureOpenAI;
    params.model_parameters = { model: 'gpt-5.1', web_search: true };
    params.req.body = {
      ...params.req.body,
      dataClassification: DataClassification.protected_b,
    } as typeof params.req.body;
    params.req.config = {
      endpoints: {
        [EModelEndpoint.azureOpenAI]: {
          modelGroupMap: {
            'gpt-5.1': { group: 'protected-b' },
          },
          groupMap: {
            'protected-b': {
              apiKey: 'az-admin-key',
              instanceName: 'protected-b-instance',
              models: {
                'gpt-5.1': {
                  deploymentName: 'gpt-5.1',
                  version: '2025-04-01-preview',
                },
              },
              dropParams: ['temperature'],
            },
          },
        },
      },
    } as unknown as BaseInitializeParams['req']['config'];

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'az-admin-key',
      expect.objectContaining({
        dropParams: ['temperature', 'web_search'],
      }),
      EModelEndpoint.azureOpenAI,
    );
  });

  it('continues to drop provider web search when an unclassified request selects a KB', async () => {
    const params = createParams({ OPENAI_API_KEY: 'sk-test' });
    params.model_parameters = { model: 'gpt-4', web_search: true };
    params.req.body = {
      ...params.req.body,
      dataClassification: DataClassification.unclassified,
      knowledgeBases: ['kb-1'],
    } as typeof params.req.body;

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'sk-test',
      expect.objectContaining({
        dropParams: ['web_search'],
      }),
      EModelEndpoint.openAI,
    );
  });

  it('drops provider web search when an unclassified model spec disables it', async () => {
    const params = createParams({ OPENAI_API_KEY: 'sk-test' });
    params.model_parameters = { model: 'gpt-5.6-terra', web_search: true };
    params.req.body = {
      ...params.req.body,
      dataClassification: DataClassification.unclassified,
      ephemeralAgent: { web_search: false },
    } as typeof params.req.body;

    try {
      await initializeOpenAI(params);
    } finally {
      (params as unknown as { _restore: () => void })._restore();
    }

    expect(mockGetOpenAIConfig).toHaveBeenCalledWith(
      'sk-test',
      expect.objectContaining({ dropParams: ['web_search'] }),
      EModelEndpoint.openAI,
    );
  });
});
