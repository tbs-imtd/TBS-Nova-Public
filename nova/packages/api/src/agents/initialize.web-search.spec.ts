import {
  AgentCapabilities,
  Constants,
  EModelEndpoint,
  ReasoningEffort,
  SearchProviders,
  Tools,
} from 'librechat-data-provider';
import type { TWebSearchConfig } from 'librechat-data-provider';
import type { InitializeAgentDbMethods } from './initialize';
import { initializeAgent, isDirectWebSearchRequest } from './initialize';
import { getOpenAILLMConfig } from '~/endpoints/openai/llm';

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

describe('initializeAgent web search routing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetOptions.mockImplementation(({ model_parameters }) => ({
      llmConfig: model_parameters,
      tools: [],
    }));
  });

  it.each([
    ['gpt-6-astra', {}, 122000],
    ['gpt-6-luna', {}, 122000],
    ['gpt-6-sol', {}, 122000],
    ['gpt-5.6-sol', {}, 122000],
    ['gpt-5.6-terra', {}, 122000],
    ['gpt-5.6-luna', {}, 122000],
    ['gpt-6-astra', { maxTokens: 64000 }, 186000],
    ['gpt-6-astra', { maxOutputTokens: 96000, maxTokens: 64000 }, 154000],
  ])('reserves 250k capacity for %s with %j', async (model, modelParameters, expectedBudget) => {
    const initialized = await initializeAgent(
      {
        req: createReq(undefined, undefined, { web_search: false }),
        res: {} as never,
        agent: {
          id: 'agent_budget',
          provider: EModelEndpoint.azureOpenAI,
          endpoint: EModelEndpoint.azureOpenAI,
          model,
          tools: [],
          model_parameters: modelParameters,
        } as never,
        allowedProviders: new Set([EModelEndpoint.azureOpenAI]),
        isInitialAgent: true,
      },
      createDb(),
    );

    expect(initialized.baseContextTokens).toBe(expectedBudget);
    expect(initialized.maxContextTokens).toBe(Math.round(Number(expectedBudget) * 0.95));
  });

  it.each(['gpt-5.4', 'gpt-6-luna', 'gpt-6-sol'])(
    'routes %s snippet tools through Responses API with reasoning',
    async (model) => {
      const initialized = await initializeAgent(
        {
          req: createReq(),
          res: {} as never,
          agent: {
            id: 'agent_123',
            provider: EModelEndpoint.azureOpenAI,
            endpoint: EModelEndpoint.azureOpenAI,
            model,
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
    },
  );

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
          searchProvider: SearchProviders.AZURE_WEB_SEARCH,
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

  it.each([undefined, false])(
    'routes a saved agent through Azure without request flags (model web_search: %s)',
    async (webSearch) => {
      const loadTools = jest.fn().mockResolvedValue({
        tools: [],
        toolContextMap: {},
        toolDefinitions: [],
      });
      const initialized = await initializeAgent(
        {
          req: createReq(
            { enabled: true, searchProvider: SearchProviders.AZURE_WEB_SEARCH },
            undefined,
            {
              web_search: undefined,
              webSearchIntent: true,
            },
          ),
          res: {} as never,
          agent: {
            id: 'agent_123',
            provider: EModelEndpoint.azureOpenAI,
            endpoint: EModelEndpoint.azureOpenAI,
            model: 'gpt-5.4',
            tools: [Tools.web_search],
            model_parameters: { web_search: webSearch },
          } as never,
          endpointOption: { endpoint: EModelEndpoint.agents, model_parameters: {} },
          allowedProviders: new Set([EModelEndpoint.azureOpenAI]),
          isInitialAgent: true,
          loadTools,
        },
        createDb(),
      );

      expect(initialized.model_parameters?.web_search).toEqual({ search_context_size: 'medium' });
      expect(loadTools).toHaveBeenCalledWith(expect.objectContaining({ tools: [] }));
      expect(initialized.forceNativeWebSearchFirstCall).toBe(true);
    },
  );

  it.each([
    ['saved agent', 'agent_123', true, false],
    ['ephemeral model preset', Constants.EPHEMERAL_AGENT_ID, true, undefined],
    ['handoff agent', 'agent_child', false, undefined],
  ])(
    'exposes only Foundry search for a %s without request state',
    async (_, id, isInitialAgent, webSearch) => {
      mockGetOptions.mockImplementation(({ model_parameters }) =>
        getOpenAILLMConfig({ apiKey: 'test', streaming: true, modelOptions: model_parameters }),
      );
      const loadTools = jest.fn().mockResolvedValue({
        toolDefinitions: [],
        toolRegistry: new Map(),
        toolContextMap: {},
      });
      const initialized = await initializeAgent(
        {
          req: createReq(
            { enabled: true, searchProvider: SearchProviders.AZURE_WEB_SEARCH },
            undefined,
            { web_search: undefined },
          ),
          res: {} as never,
          agent: {
            id,
            provider: EModelEndpoint.azureOpenAI,
            model: 'gpt-5.4',
            tools: [Tools.web_search],
            model_parameters: { web_search: webSearch },
          } as never,
          endpointOption: { endpoint: EModelEndpoint.agents, model_parameters: {} },
          allowedProviders: new Set([EModelEndpoint.azureOpenAI]),
          isInitialAgent,
          loadTools,
        },
        createDb(),
      );

      expect(loadTools).toHaveBeenCalledWith(expect.objectContaining({ tools: [] }));
      expect(initialized.tools).toEqual([{ type: 'web_search', search_context_size: 'medium' }]);
      expect(initialized.model_parameters?.useResponsesApi).toBe(true);
      expect(initialized.toolRegistry?.has(Tools.web_search)).toBe(false);
      expect(initialized.toolDefinitions).toEqual([]);
    },
  );

  it('keeps an ephemeral preset model toggle off when request state is absent', async () => {
    mockGetOptions.mockImplementation(({ model_parameters }) =>
      getOpenAILLMConfig({ apiKey: 'test', streaming: true, modelOptions: model_parameters }),
    );
    const initialized = await initializeAgent(
      {
        req: createReq(
          { enabled: true, searchProvider: SearchProviders.AZURE_WEB_SEARCH },
          undefined,
          { web_search: undefined },
        ),
        res: {} as never,
        agent: {
          id: Constants.EPHEMERAL_AGENT_ID,
          provider: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.4',
          tools: [Tools.web_search],
          model_parameters: { web_search: false },
        } as never,
        endpointOption: { endpoint: EModelEndpoint.agents, model_parameters: {} },
        allowedProviders: new Set([EModelEndpoint.azureOpenAI]),
        isInitialAgent: true,
        loadTools: jest.fn().mockResolvedValue({ toolDefinitions: [], toolContextMap: {} }),
      },
      createDb(),
    );

    expect(initialized.tools).toEqual([]);
    expect(initialized.forceNativeWebSearchFirstCall).toBeUndefined();
  });

  it.each([undefined, { web_search: true }])(
    'uses Azure native search for a saved agent with ephemeral state %j',
    async (ephemeralAgent) => {
      const loadTools = jest.fn().mockResolvedValue({ tools: [], toolDefinitions: [] });
      const initialized = await initializeAgent(
        {
          req: createReq(
            { enabled: true, searchProvider: SearchProviders.AZURE_WEB_SEARCH },
            undefined,
            {
              web_search: undefined,
              ephemeralAgent,
              text: 'Search the public web for the latest announcements and cite the sources.',
            },
          ),
          res: {} as never,
          agent: {
            id: 'agent_123',
            provider: EModelEndpoint.azureOpenAI,
            model: 'gpt-5.4',
            tools: [Tools.web_search],
            model_parameters: {},
          } as never,
          endpointOption: { endpoint: EModelEndpoint.agents },
          allowedProviders: new Set([EModelEndpoint.azureOpenAI]),
          isInitialAgent: true,
          loadTools,
        },
        createDb(),
      );

      expect(initialized.model_parameters?.web_search).toEqual(
        expect.objectContaining({ search_context_size: expect.any(String) }),
      );
      expect(loadTools).toHaveBeenCalledWith(expect.objectContaining({ tools: [] }));
    },
  );

  it.each([
    { label: 'request disables search', body: { web_search: false } },
    {
      label: 'ephemeral state disables a saved model setting',
      body: { ephemeralAgent: { web_search: false } },
    },
    { label: 'request is Protected B', body: { dataClassification: 'protected_b' } },
    { label: 'request has selected knowledge bases', body: { kbAttachments: ['kb_123'] } },
    { label: 'request has legacy knowledge bases', body: { knowledgeBases: ['kb_123'] } },
  ])('does not route search to either provider when $label', async ({ body }) => {
    mockGetOptions.mockImplementation(({ model_parameters }) =>
      getOpenAILLMConfig({
        apiKey: 'test',
        streaming: true,
        modelOptions: model_parameters,
        addParams: { web_search: true },
      }),
    );
    const loadTools = jest.fn().mockResolvedValue({ tools: [], toolDefinitions: [] });
    const initialized = await initializeAgent(
      {
        req: createReq(
          { enabled: true, searchProvider: SearchProviders.AZURE_WEB_SEARCH },
          undefined,
          {
            web_search: undefined,
            ...body,
            webSearchIntent: true,
          },
        ),
        res: {} as never,
        agent: {
          id: 'agent_123',
          provider: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.4',
          tools: [Tools.web_search],
          model_parameters: { web_search: true },
        } as never,
        endpointOption: { endpoint: EModelEndpoint.agents },
        allowedProviders: new Set([EModelEndpoint.azureOpenAI]),
        isInitialAgent: true,
        loadTools,
      },
      createDb(),
    );

    expect(initialized.tools).toEqual([]);
    expect(initialized.forceNativeWebSearchFirstCall).toBeUndefined();
    expect(initialized.continueAfterNativeWebSearch).toBeUndefined();
    expect(loadTools).toHaveBeenCalledWith(expect.objectContaining({ tools: [] }));
  });

  it('adds turn-level search guidance when the user explicitly requests Web Search', async () => {
    const initialized = await initializeAgent(
      {
        req: createReq(
          {
            enabled: true,
            searchProvider: SearchProviders.AZURE_WEB_SEARCH,
            defaultMode: 'default',
          },
          undefined,
          { webSearchIntent: true },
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
        loadTools: jest.fn().mockResolvedValue({
          tools: [],
          toolContextMap: {},
          toolDefinitions: [],
        }),
      },
      createDb(),
    );

    expect(initialized.additional_instructions).toContain('This turn requires Web Search.');
    expect(initialized.additional_instructions).toContain(
      'You must use the available Web Search capability before answering',
    );
    expect(initialized.additional_instructions).toContain(
      'do not replace the search with a generic refusal',
    );
    expect(initialized.forceNativeWebSearchFirstCall).toBe(true);
    expect(initialized.continueAfterNativeWebSearch).toBeUndefined();
  });

  it('continues every required Work search with the normal Work tools', async () => {
    const initialized = await initializeAgent(
      {
        req: createReq(
          {
            enabled: true,
            searchProvider: SearchProviders.AZURE_WEB_SEARCH,
            defaultMode: 'default',
          },
          undefined,
          {
            interactionMode: 'work',
            text: 'Can you look up the latest government parliamentary news?',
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
        loadTools: jest.fn().mockResolvedValue({
          tools: [],
          toolContextMap: {},
          toolDefinitions: [],
        }),
      },
      createDb(),
    );

    expect(initialized.additional_instructions).toContain('This turn requires Web Search.');
    expect(initialized.forceNativeWebSearchFirstCall).toBe(true);
    expect(initialized.continueAfterNativeWebSearch).toBe(true);
  });

  it('continues with Work tools after required research for a requested file', async () => {
    const initialized = await initializeAgent(
      {
        req: createReq(
          {
            enabled: true,
            searchProvider: SearchProviders.AZURE_WEB_SEARCH,
            defaultMode: 'default',
          },
          undefined,
          {
            interactionMode: 'work',
            text: 'Look up the latest official schedule, then create and publish a small HTML file.',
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
        loadTools: jest.fn().mockResolvedValue({
          tools: [],
          toolContextMap: {},
          toolDefinitions: [],
        }),
      },
      createDb(),
    );

    expect(initialized.forceNativeWebSearchFirstCall).toBe(true);
    expect(initialized.continueAfterNativeWebSearch).toBe(true);
  });

  it('does not enable Azure native web search when admin web search is disabled', async () => {
    const loadTools = jest.fn().mockResolvedValue({
      tools: [],
      toolContextMap: {},
      toolDefinitions: [],
    });

    const initialized = await initializeAgent(
      {
        req: createReq({
          enabled: false,
          searchProvider: SearchProviders.AZURE_WEB_SEARCH,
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

    expect(initialized.model_parameters?.web_search).toBe(false);
    expect(loadTools).toHaveBeenCalledWith(expect.objectContaining({ tools: [] }));
    expect(initialized.tools).toEqual([]);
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
          searchProvider: SearchProviders.AZURE_WEB_SEARCH,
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

    expect(initialized.model_parameters?.web_search).toBe(false);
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
            searchProvider: SearchProviders.AZURE_WEB_SEARCH,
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

    expect(initialized.model_parameters?.web_search).toBe(false);
    expect(loadTools).toHaveBeenCalledWith(expect.objectContaining({ tools: [] }));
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
            searchProvider: SearchProviders.AZURE_WEB_SEARCH,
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
      expect.arrayContaining(['bash_tool', 'read_file', 'publish_artifact']),
    );
  });
});

describe('isDirectWebSearchRequest', () => {
  it.each([
    'Look up the latest parliamentary news',
    'Lookup the World Cup final scores for the playoffs of 2026',
    'Search for the latest parliamentary news',
    'Search the web for the House of Commons calendar',
    'Research the current Government of Canada AI guidance',
    'Research the current news and put it in a document',
    'Find the World Cup final scores',
    'Give me the most recent public guidance',
    'Recherchez sur Internet les dernières nouvelles parlementaires',
    'Trouvez les derniers résultats de la Coupe du monde',
    'Cherchez les actualités parlementaires',
    'Cherchez les actualités et mettez-les dans un document',
  ])('detects direct public-information research wording: %s', (text) => {
    expect(isDirectWebSearchRequest(text)).toBe(true);
  });

  it.each([
    'Create a project tracker workbook',
    'Open the latest project tracker from the attached files',
    'Look up the salary in the attached workbook',
    'Search the attached documents for the budget figure',
    'Find the latest news in the uploaded briefing note',
    'Look up employee 123 in our HR system',
    'Lookup this account in Salesforce',
    'Search for the latest employee record in the internal database',
    'Trouvez le salaire dans le classeur joint',
    'Vérifiez les résultats dans le document joint',
    'Recherchez l’employé 123 dans notre système RH',
    'Cherchez ce compte dans Salesforce',
    'Rewrite this paragraph in plain language',
  ])('does not force Web Search for an ordinary Work request: %s', (text) => {
    expect(isDirectWebSearchRequest(text)).toBe(false);
  });

  it.each([
    'Search the web for the latest policy mentioned in the attached document',
    'Recherchez sur Internet la politique mentionnée dans le document joint',
  ])('honours an explicit public Web Search request with local source wording: %s', (text) => {
    expect(isDirectWebSearchRequest(text)).toBe(true);
  });
});
