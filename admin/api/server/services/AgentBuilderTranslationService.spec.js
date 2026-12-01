const path = require('path');
const mockGetResolvedAgentBuilderDefaults = jest.fn();
const mockGetAppConfig = jest.fn();
const mockGetOptions = jest.fn();
const mockGetProviderConfig = jest.fn();
const mockResolveHeaders = jest.fn(({ headers }) => headers);
const mockCreateSafeUser = jest.fn((user) => user);
const mockInvoke = jest.fn();
const MockChatModelClass = jest.fn(() => ({
  invoke: (...args) => mockInvoke(...args),
}));
const chatModelProvidersModulePath = path.join(
  path.dirname(require.resolve('@librechat/agents')),
  'llm/providers.cjs',
);

jest.mock('~/server/services/AgentBuilderConfigService', () => ({
  getResolvedAgentBuilderDefaults: (...args) => mockGetResolvedAgentBuilderDefaults(...args),
}));

jest.mock('~/server/services/Config/app', () => ({
  getAppConfig: (...args) => mockGetAppConfig(...args),
}));

jest.mock('@librechat/api', () => ({
  createSafeUser: (...args) => mockCreateSafeUser(...args),
  getProviderConfig: (...args) => mockGetProviderConfig(...args),
  resolveHeaders: (...args) => mockResolveHeaders(...args),
}));

jest.doMock(chatModelProvidersModulePath, () => ({
  getChatModelClass: () => MockChatModelClass,
}));

jest.mock('~/models', () => ({
  getUserKey: jest.fn(),
  getUserKeyValues: jest.fn(),
}));

const { translateAgentMetadata } = require('./AgentBuilderTranslationService');

describe('AgentBuilderTranslationService', () => {
  const translationTimeoutEnv = process.env.AGENT_BUILDER_TRANSLATION_TIMEOUT_MS;

  beforeEach(() => {
    mockGetResolvedAgentBuilderDefaults.mockReset();
    mockGetAppConfig.mockReset();
    mockGetOptions.mockReset();
    mockGetProviderConfig.mockReset();
    mockResolveHeaders.mockClear();
    mockCreateSafeUser.mockClear();
    mockInvoke.mockReset();

    mockGetResolvedAgentBuilderDefaults.mockResolvedValue({
      translationProvider: 'openAI',
      translationModel: 'gpt-4o-mini',
      translationReasoningEffort: 'auto',
    });
    mockGetAppConfig.mockResolvedValue({ endpoints: {} });
    mockGetOptions.mockResolvedValue({
      llmConfig: {
        model: 'gpt-4o-mini',
      },
      configOptions: {},
    });
    mockGetProviderConfig.mockReturnValue({
      overrideProvider: 'openAI',
      getOptions: mockGetOptions,
    });
    MockChatModelClass.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();

    if (translationTimeoutEnv == null) {
      delete process.env.AGENT_BUILDER_TRANSLATION_TIMEOUT_MS;
    } else {
      process.env.AGENT_BUILDER_TRANSLATION_TIMEOUT_MS = translationTimeoutEnv;
    }
  });

  test('rejects when there is no English metadata to translate into blank French fields', async () => {
    await expect(
      translateAgentMetadata({
        req: { user: { id: 'user-1', role: 'USER' } },
        body: {
          direction: 'en_to_fr',
          name_en: '',
          name_fr: '',
          description_en: '',
          description_fr: '',
        },
      }),
    ).rejects.toMatchObject({
      message: 'Provide at least one English field with a blank French field to translate.',
      statusCode: 400,
    });
  });

  test('skips prefilled French fields and translates only blank targets', async () => {
    mockInvoke.mockResolvedValue({
      content: JSON.stringify({
        description_fr: 'Description interne bilingue pour les equipes des politiques.',
      }),
    });

    await expect(
      translateAgentMetadata({
        req: { user: { id: 'user-1', role: 'USER' } },
        body: {
          direction: 'en_to_fr',
          name_en: 'Policy advisor',
          name_fr: 'Conseiller deja rempli',
          description_en: 'Bilingual internal policy assistant.',
          description_fr: '',
        },
      }),
    ).resolves.toEqual({
      description_fr: 'Description interne bilingue pour les equipes des politiques.',
      translatedFields: ['description_fr'],
      skippedFields: ['name_fr'],
    });

    expect(mockGetOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        req: expect.objectContaining({
          body: expect.objectContaining({
            name_en: 'Policy advisor',
            name_fr: 'Conseiller deja rempli',
            description_en: 'Bilingual internal policy assistant.',
            description_fr: '',
          }),
        }),
      }),
    );

    expect(MockChatModelClass).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'gpt-4o-mini',
      }),
    );
  });

  test('applies the assigned reasoning effort for reasoning translation models', async () => {
    mockGetResolvedAgentBuilderDefaults.mockResolvedValue({
      translationProvider: 'azureOpenAI',
      translationModel: 'o3-mini',
      translationReasoningEffort: 'low',
    });
    mockInvoke.mockResolvedValue({
      content: JSON.stringify({
        name_fr: 'Conseiller',
      }),
    });

    await expect(
      translateAgentMetadata({
        req: { user: { id: 'user-1', role: 'USER' } },
        body: {
          direction: 'en_to_fr',
          name_en: 'Policy advisor',
          name_fr: '',
        },
      }),
    ).resolves.toEqual({
      name_fr: 'Conseiller',
      translatedFields: ['name_fr'],
      skippedFields: [],
    });

    expect(mockGetOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: 'azureOpenAI',
        model_parameters: {
          model: 'o3-mini',
          reasoning_effort: 'low',
        },
      }),
    );
  });

  test('supports None reasoning effort for GPT-5.x translation models', async () => {
    mockGetResolvedAgentBuilderDefaults.mockResolvedValue({
      translationProvider: 'azureOpenAI',
      translationModel: 'gpt-5.1',
      translationReasoningEffort: 'none',
    });
    mockInvoke.mockResolvedValue({
      content: JSON.stringify({
        name_fr: 'Conseiller',
      }),
    });

    await expect(
      translateAgentMetadata({
        req: { user: { id: 'user-1', role: 'USER' } },
        body: {
          direction: 'en_to_fr',
          name_en: 'Policy advisor',
          name_fr: '',
        },
      }),
    ).resolves.toEqual({
      name_fr: 'Conseiller',
      translatedFields: ['name_fr'],
      skippedFields: [],
    });

    expect(mockGetOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: 'azureOpenAI',
        model_parameters: {
          model: 'gpt-5.1',
          reasoning_effort: 'none',
        },
      }),
    );
  });

  test('rejects when no translation model is configured', async () => {
    mockGetResolvedAgentBuilderDefaults.mockResolvedValue({
      translationProvider: '',
      translationModel: '',
    });

    await expect(
      translateAgentMetadata({
        req: { user: { id: 'user-1', role: 'USER' } },
        body: {
          direction: 'en_to_fr',
          name_en: 'Policy advisor',
          name_fr: '',
        },
      }),
    ).rejects.toMatchObject({
      message: 'No translation model is configured for Agent Builder.',
      statusCode: 409,
    });
  });

  test('accepts fenced JSON returned by the translation model', async () => {
    mockInvoke.mockResolvedValue({
      content: '```json\n{"name_fr":"Conseiller"}\n```',
    });

    await expect(
      translateAgentMetadata({
        req: { user: { id: 'user-1', role: 'USER' } },
        body: {
          direction: 'en_to_fr',
          name_en: 'Policy advisor',
          name_fr: '',
        },
      }),
    ).resolves.toEqual({
      name_fr: 'Conseiller',
      translatedFields: ['name_fr'],
      skippedFields: [],
    });
  });

  test('rejects malformed JSON when the model response is not parseable', async () => {
    mockInvoke.mockResolvedValue({
      content: 'not json',
    });

    await expect(
      translateAgentMetadata({
        req: { user: { id: 'user-1', role: 'USER' } },
        body: {
          direction: 'en_to_fr',
          name_en: 'Policy advisor',
          name_fr: '',
        },
      }),
    ).rejects.toMatchObject({
      message: 'Translation model returned malformed JSON.',
      statusCode: 502,
    });
  });

  test('times out when the translation model does not resolve', async () => {
    jest.useFakeTimers();
    process.env.AGENT_BUILDER_TRANSLATION_TIMEOUT_MS = '10';
    mockInvoke.mockImplementation(() => new Promise(() => {}));

    const promise = translateAgentMetadata({
      req: { user: { id: 'user-1', role: 'USER' } },
      body: {
        direction: 'en_to_fr',
        name_en: 'Policy advisor',
        name_fr: '',
      },
    });
    const rejection = promise.then(
      () => {
        throw new Error('Expected translation request to time out');
      },
      (error) => error,
    );

    await jest.advanceTimersByTimeAsync(11);
    await expect(rejection).resolves.toMatchObject({
      message: 'Translation model timed out after 10ms.',
      statusCode: 504,
    });
  });

  test('translates blank English fields from French metadata', async () => {
    mockInvoke.mockResolvedValue({
      content: JSON.stringify({
        name_en: 'Bilingual communications reviewer',
      }),
    });

    await expect(
      translateAgentMetadata({
        req: { user: { id: 'user-1', role: 'USER' } },
        body: {
          direction: 'fr_to_en',
          name_en: '',
          name_fr: 'Revisueur des communications bilingues',
          description_en: 'Already filled in English',
          description_fr: 'Deja rempli en francais',
        },
      }),
    ).resolves.toEqual({
      name_en: 'Bilingual communications reviewer',
      translatedFields: ['name_en'],
      skippedFields: ['description_en'],
    });
  });
});
