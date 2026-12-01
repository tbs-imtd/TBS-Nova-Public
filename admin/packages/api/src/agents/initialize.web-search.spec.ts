import {
  AgentCapabilities,
  EModelEndpoint,
  ReasoningEffort,
  SearchProviders,
  Tools,
} from 'librechat-data-provider';
import { initializeAgent } from './initialize';
import type { TWebSearchConfig } from 'librechat-data-provider';
import type { InitializeAgentDbMethods } from './initialize';

const mockGetOptions = jest.fn();

jest.mock('./resources', () => ({
  primeResources: jest.fn().mockResolvedValue({
    attachments: undefined,
    tool_resources: undefined,
  }),
}));

jest.mock('~/endpoints', () => ({
  getProviderConfig: jest.fn(() => ({
    getOptions: mockGetOptions,
    overrideProvider: 'azureOpenAI',
  })),
}));

jest.mock('~/prompts', () => ({
  generateArtifactsPrompt: jest.fn(),
}));

const createDb = (): InitializeAgentDbMethods =>
  ({
    updateFilesUsage: jest.fn(),
    getFiles: jest.fn(),
    getToolFilesByIds: jest.fn(),
    getConvoFiles: jest.fn(),
  }) as unknown as InitializeAgentDbMethods;

const createReq = (
  webSearch = {
    enabled: true,
    searchProvider: SearchProviders.SEARXNG,
    searxngSnippetOnly: true,
  } as TWebSearchConfig,
  aiCapabilities?: {
    codeInterpreter?: {
      enabled: boolean;
      provider: 'azure_code_interpreter' | 'local_code_api';
    };
  },
  bodyOverrides?: Record<string, unknown>,
  endpointCapabilities = [AgentCapabilities.web_search, AgentCapabilities.execute_code],
) =>
  ({
    user: { id: 'user_123', role: 'USER' },
    body: {
      web_search: true,
      conversationId: 'new',
      ...bodyOverrides,
    },
    config: {
      webSearch,
      ...(aiCapabilities ? { aiCapabilities } : {}),
      endpoints: {
        [EModelEndpoint.agents]: {
          capabilities: endpointCapabilities,
        },
      },
    },
  }) as never;

describe('initializeAgent SearXNG web search routing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetOptions.mockImplementation(({ model_parameters }) => ({
      llmConfig: model_parameters,
      tools: [],
    }));
  });

  it('routes SearXNG snippet function tools through Responses API when reasoning is enabled', async () => {
    const initialized = await initializeAgent(
      {
        req: createReq(),
        res: {} as never,
        agent: {
          id: 'agent_123',
          provider: EModelEndpoint.azureOpenAI,
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.4',
          tools: [Tools.web_search],
          model_parameters: {
            reasoning_effort: ReasoningEffort.medium,
          },
        } as never,
        endpointOption: {
          endpoint: EModelEndpoint.agents,
          model_parameters: {},
        },
        allowedProviders: new Set([EModelEndpoint.azureOpenAI]),
        isInitialAgent: true,
        loadTools: jest.fn().mockResolvedValue({
          tools: [{ name: 'web_search' }],
          toolContextMap: {},
          toolDefinitions: [],
        }),
      },
      createDb(),
    );

    expect(initialized.model_parameters).toMatchObject({
      reasoning_effort: ReasoningEffort.medium,
      useResponsesApi: true,
      web_search: false,
    });
    expect(initialized.tools).toEqual([{ name: 'web_search' }]);
  });

  it('keeps Chat Completions for SearXNG snippet search when reasoning is not enabled', async () => {
    const initialized = await initializeAgent(
      {
        req: createReq(),
        res: {} as never,
        agent: {
          id: 'agent_123',
          provider: EModelEndpoint.azureOpenAI,
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.4',
          tools: [Tools.web_search],
          model_parameters: {},
        } as never,
        endpointOption: {
          endpoint: EModelEndpoint.agents,
          model_parameters: {},
        },
        allowedProviders: new Set([EModelEndpoint.azureOpenAI]),
        isInitialAgent: true,
        loadTools: jest.fn().mockResolvedValue({
          tools: [{ name: 'web_search' }],
          toolContextMap: {},
          toolDefinitions: [],
        }),
      },
      createDb(),
    );

    expect(initialized.model_parameters).toMatchObject({
      web_search: false,
    });
    expect(initialized.model_parameters?.useResponsesApi).toBeUndefined();
  });

  it('passes Azure native web search options through model parameters', async () => {
    const loadTools = jest.fn().mockResolvedValue({
      tools: [],
      toolContextMap: {},
      toolDefinitions: [],
    });

    const initialized = await initializeAgent(
      {
        req: createReq({
          enabled: true,
          searchProvider: 'azure_web_search',
          defaultMode: 'advanced',
          sourceProfile: 'canada_first',
          allowedDomains: ['canada.ca', 'gc.ca'],
          blockedDomains: ['facebook.com'],
        }),
        res: {} as never,
        agent: {
          id: 'agent_123',
          provider: EModelEndpoint.azureOpenAI,
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.4',
          tools: [Tools.web_search],
          model_parameters: {},
        } as never,
        endpointOption: {
          endpoint: EModelEndpoint.agents,
          model_parameters: {},
        },
        allowedProviders: new Set([EModelEndpoint.azureOpenAI]),
        isInitialAgent: true,
        loadTools,
      },
      createDb(),
    );

    expect(initialized.model_parameters).toMatchObject({
      web_search: {
        search_context_size: 'high',
        user_location: { type: 'approximate', country: 'CA' },
        filters: {
          allowed_domains: ['canada.ca', 'gc.ca'],
          blocked_domains: ['facebook.com'],
        },
      },
    });
    expect(loadTools).toHaveBeenCalledWith(expect.objectContaining({ tools: [] }));
    expect(initialized.tools).toEqual([]);
  });

  it('does not enable Azure native web search when admin web search is disabled', async () => {
    const loadTools = jest.fn().mockResolvedValue({
      tools: [{ name: 'web_search' }],
      toolContextMap: {},
      toolDefinitions: [],
    });

    const initialized = await initializeAgent(
      {
        req: createReq({
          enabled: false,
          searchProvider: 'azure_web_search',
        }),
        res: {} as never,
        agent: {
          id: 'agent_123',
          provider: EModelEndpoint.azureOpenAI,
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.4',
          tools: [Tools.web_search],
          model_parameters: {},
        } as never,
        endpointOption: {
          endpoint: EModelEndpoint.agents,
          model_parameters: {},
        },
        allowedProviders: new Set([EModelEndpoint.azureOpenAI]),
        isInitialAgent: true,
        loadTools,
      },
      createDb(),
    );

    expect(initialized.model_parameters?.web_search).toBeUndefined();
    expect(loadTools).toHaveBeenCalledWith(expect.objectContaining({ tools: [Tools.web_search] }));
    expect(initialized.tools).toEqual([{ name: 'web_search' }]);
  });

  it('does not enable Azure native web search when the agent lacks the web_search tool', async () => {
    const loadTools = jest.fn().mockResolvedValue({
      tools: [],
      toolContextMap: {},
      toolDefinitions: [],
    });

    const initialized = await initializeAgent(
      {
        req: createReq({
          enabled: true,
          searchProvider: 'azure_web_search',
        }),
        res: {} as never,
        agent: {
          id: 'agent_123',
          provider: EModelEndpoint.azureOpenAI,
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.4',
          tools: [],
          model_parameters: {},
        } as never,
        endpointOption: {
          endpoint: EModelEndpoint.agents,
          model_parameters: {},
        },
        allowedProviders: new Set([EModelEndpoint.azureOpenAI]),
        isInitialAgent: true,
        loadTools,
      },
      createDb(),
    );

    expect(initialized.model_parameters?.web_search).toBeUndefined();
    expect(loadTools).toHaveBeenCalledWith(expect.objectContaining({ tools: [] }));
    expect(initialized.tools).toEqual([]);
  });

  it('does not enable Azure native web search when the agents endpoint lacks the capability', async () => {
    const loadTools = jest.fn().mockResolvedValue({
      tools: [],
      toolContextMap: {},
      toolDefinitions: [],
    });

    const initialized = await initializeAgent(
      {
        req: createReq(
          {
            enabled: true,
            searchProvider: 'azure_web_search',
          },
          undefined,
          undefined,
          [],
        ),
        res: {} as never,
        agent: {
          id: 'agent_123',
          provider: EModelEndpoint.azureOpenAI,
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.4',
          tools: [Tools.web_search],
          model_parameters: {},
        } as never,
        endpointOption: {
          endpoint: EModelEndpoint.agents,
          model_parameters: {},
        },
        allowedProviders: new Set([EModelEndpoint.azureOpenAI]),
        isInitialAgent: true,
        loadTools,
      },
      createDb(),
    );

    expect(initialized.model_parameters?.web_search).toBeUndefined();
    expect(loadTools).toHaveBeenCalledWith(expect.objectContaining({ tools: [Tools.web_search] }));
    expect(initialized.tools).toEqual([]);
  });

  it('uses selected ephemeral web search mode for Azure native context size', async () => {
    const loadTools = jest.fn().mockResolvedValue({
      tools: [],
      toolContextMap: {},
      toolDefinitions: [],
    });

    const initialized = await initializeAgent(
      {
        req: createReq(
          {
            enabled: true,
            searchProvider: 'azure_web_search',
            defaultMode: 'advanced',
            sourceProfile: 'canada_first',
          },
          undefined,
          {
            web_search: false,
            ephemeralAgent: { web_search: 'lite' },
          },
        ),
        res: {} as never,
        agent: {
          id: 'agent_123',
          provider: EModelEndpoint.azureOpenAI,
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.4',
          tools: [Tools.web_search],
          model_parameters: {},
        } as never,
        endpointOption: {
          endpoint: EModelEndpoint.agents,
          model_parameters: {},
        },
        allowedProviders: new Set([EModelEndpoint.azureOpenAI]),
        isInitialAgent: true,
        loadTools,
      },
      createDb(),
    );

    expect(initialized.model_parameters).toMatchObject({
      web_search: {
        search_context_size: 'low',
        user_location: { type: 'approximate', country: 'CA' },
      },
    });
    expect(loadTools).toHaveBeenCalledWith(expect.objectContaining({ tools: [] }));
    expect(initialized.tools).toEqual([]);
  });

  it('keeps execute_code on ClickHouse Code Interpreter when legacy Azure config is present', async () => {
    const initialized = await initializeAgent(
      {
        req: createReq(undefined, {
          codeInterpreter: {
            enabled: true,
            provider: 'azure_code_interpreter',
          },
        }),
        res: {} as never,
        agent: {
          id: 'agent_123',
          provider: EModelEndpoint.azureOpenAI,
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.4',
          tools: ['execute_code'],
          model_parameters: {},
        } as never,
        endpointOption: {
          endpoint: EModelEndpoint.agents,
          model_parameters: {},
        },
        allowedProviders: new Set([EModelEndpoint.azureOpenAI]),
        isInitialAgent: true,
        codeEnvAvailable: true,
        loadTools: jest.fn().mockResolvedValue({
          tools: [],
          toolContextMap: {},
          toolDefinitions: [],
        }),
      },
      createDb(),
    );

    expect(initialized.model_parameters?.code_interpreter).toBeUndefined();
    expect(initialized.clientOptions?.code_interpreter).toBeUndefined();
    expect(initialized.codeEnvAvailable).toBe(true);
    expect(initialized.toolDefinitions?.map((definition) => definition.name)).toEqual(
      expect.arrayContaining(['bash_tool', 'read_file']),
    );
  });
});
