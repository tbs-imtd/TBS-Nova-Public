const path = require('path');
const mockGetResolvedAgentBuilderTranslationDefaults = jest.fn();
const mockGetEffectiveModelAssignment = jest.fn();
const mockGetModelAssignmentParameters = jest.fn();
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
  getResolvedAgentBuilderTranslationDefaults: (...args) =>
    mockGetResolvedAgentBuilderTranslationDefaults(...args),
}));

// Distinct levels per classification, so a request can only carry its own.
const mockThresholds = {
  unclassified: { hate: 'high', sexual: 'medium', violence: 'medium', self_harm: 'medium' },
  protected_b: { hate: 'low', sexual: 'low', violence: 'low', self_harm: 'low' },
};
const mockGetGuardrailContentSafetyThresholds = jest.fn(
  async (classification) => mockThresholds[classification],
);
/** The stored Admin Center screening switch, resolved by the real resolver. */
const mockScreeningSwitch = { stored: undefined };
jest.mock('~/server/services/GuardrailThresholdsService', () => ({
  readGuardrailThresholdsConfig: async () => ({}),
  getGuardrailJailbreakPolicy: async () => 'standard',
  getGuardrailScreeningEnabled: async (classification) =>
    jest
      .requireActual('@librechat/api')
      .guardrailScreeningEnabledFor(mockScreeningSwitch.stored, classification),
  getGuardrailContentSafetyThresholds: (...args) =>
    mockGetGuardrailContentSafetyThresholds(...args),
}));

/** Whether the Admin Center offers Protected B (`classificationPolicies.protected_b.enabled`). */
const mockProtectedB = { enabled: true };
jest.mock('~/server/services/ProtectedBService', () => ({
  getClassificationPoliciesConfig: async () => ({}),
  getClassificationPolicy: (_config, classification) => ({
    enabled: classification === 'protected_b' ? mockProtectedB.enabled : true,
  }),
}));

jest.mock('~/server/services/ModelPolicyService', () => ({
  getEffectiveModelAssignment: (...args) => mockGetEffectiveModelAssignment(...args),
  getModelAssignmentParameters: (...args) => mockGetModelAssignmentParameters(...args),
}));

jest.mock('~/server/services/Config/app', () => ({
  getAppConfig: (...args) => mockGetAppConfig(...args),
}));

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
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

  describe('guardrail boundaries', () => {
    const originalEnv = { ...process.env };
    const translate = (classification = 'unclassified') =>
      translateAgentMetadata({
        req: { user: { id: 'synthetic-user', tenantId: 'synthetic-tenant', language: 'fr' } },
        body: {
          direction: 'en_to_fr',
          dataClassification: classification,
          name_en: 'Synthetic policy helper',
          name_fr: '',
        },
      });

    beforeEach(() => {
      process.env.GUARDRAILS_ENABLED = 'true';
      process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-test-token-'.repeat(3);
      process.env.GUARDRAILS_LEDGER_SECRET = 'synthetic-test-ledger-secret-0123456789';
      mockInvoke.mockResolvedValue({ content: '{"name_fr":"Aide synthétique"}' });
    });

    afterEach(() => {
      jest.restoreAllMocks();
      process.env = { ...originalEnv };
      mockScreeningSwitch.stored = undefined;
      mockProtectedB.enabled = true;
    });

    test('a Protected B draft is screened as unclassified while Protected B is disabled', async () => {
      // The client's classification alone must not select a switch it cannot use: with
      // Protected B off and its screening off, the draft is still screened, as unclassified.
      mockProtectedB.enabled = false;
      mockScreeningSwitch.stored = { protected_b: false };
      const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
        Response.json({
          decision: 'allow',
          findings: [],
          model: 'qwen3guard_gen_0_6b',
          policy_version: 'test',
          incident_id: null,
          message_key: null,
        }),
      );
      await expect(translate('protected_b')).resolves.toMatchObject({
        name_fr: 'Aide synthétique',
      });
      const checks = fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
      expect(checks.map((check) => check.stage)).toEqual(['input', 'output']);
      for (const check of checks) {
        expect(check.context).toMatchObject({
          classification: 'unclassified',
          content_safety_thresholds: mockThresholds.unclassified,
        });
      }
    });

    test.each([
      ['unclassified', 'protected_b'],
      ['protected_b', 'unclassified'],
    ])(
      'with screening off for %s, translates it unscreened and still screens %s',
      async (off, other) => {
        mockScreeningSwitch.stored = { [off]: false };
        const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
          Response.json({
            decision: 'allow',
            findings: [],
            model: 'qwen3guard_gen_0_6b',
            policy_version: 'test',
            incident_id: null,
            message_key: null,
          }),
        );
        await expect(translate(off)).resolves.toMatchObject({ name_fr: 'Aide synthétique' });
        expect(fetch).not.toHaveBeenCalled();
        expect(mockInvoke).toHaveBeenCalledTimes(1);

        await expect(translate(other)).resolves.toMatchObject({ name_fr: 'Aide synthétique' });
        expect(fetch.mock.calls.map(([, init]) => JSON.parse(init.body).stage)).toEqual([
          'input',
          'output',
        ]);
      },
    );

    test('an unavailable input check prevents the translation model call', async () => {
      jest.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('synthetic outage'));
      await expect(translate()).rejects.toMatchObject({ code: 'guardrail_unavailable' });
      expect(mockInvoke).not.toHaveBeenCalled();
    });

    test('missing authenticated tenant context returns safe unavailability before any model call', async () => {
      await expect(
        translateAgentMetadata({
          req: { user: { id: 'synthetic-user' } },
          body: { direction: 'en_to_fr', dataClassification: 'unclassified', name_en: 'Synthetic' },
        }),
      ).rejects.toMatchObject({ code: 'guardrail_unavailable' });
      expect(mockInvoke).not.toHaveBeenCalled();
    });

    test.each(['input', 'output'])('withholds translations blocked at %s', async (stage) => {
      jest.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
        const blocked = JSON.parse(init.body).stage === stage;
        return Response.json({
          decision: blocked ? 'block' : 'allow',
          findings: blocked ? [{ policy: 'jailbreak', severity: 'high' }] : [],
          model: 'qwen3guard_gen_0_6b',
          policy_version: 'test',
          incident_id: blocked ? '00000000-0000-4000-8000-000000000021' : null,
          message_key: blocked ? 'guardrail_blocked' : null,
        });
      });
      await expect(translate()).rejects.toMatchObject({ code: 'guardrail_blocked' });
      expect(mockInvoke).toHaveBeenCalledTimes(stage === 'input' ? 0 : 1);
    });

    test.each(['unclassified', 'protected_b'])(
      'screens both boundaries using the selected %s profile',
      async (classification) => {
        const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
          Response.json({
            decision: 'allow',
            findings: [],
            model: 'qwen3guard_gen_0_6b',
            policy_version: 'test',
            incident_id: null,
            message_key: null,
          }),
        );
        await expect(translate(classification)).resolves.toMatchObject({
          name_fr: 'Aide synthétique',
        });
        const checks = fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
        const content_safety_thresholds = mockThresholds[classification];
        expect(checks).toEqual([
          expect.objectContaining({
            stage: 'input',
            context: expect.objectContaining({
              classification,
              language: 'fr',
              content_safety_thresholds,
            }),
          }),
          expect.objectContaining({
            stage: 'output',
            context: expect.objectContaining({
              classification,
              language: 'fr',
              content_safety_thresholds,
            }),
          }),
        ]);
        // Both Admin Center settings come from one read; standard sends no policy field.
        expect(mockGetGuardrailContentSafetyThresholds).toHaveBeenLastCalledWith(
          classification,
          {},
        );
        expect(checks[0].context).not.toHaveProperty('jailbreak_policy');
      },
    );
  });

  beforeEach(() => {
    mockGetResolvedAgentBuilderTranslationDefaults.mockReset();
    mockGetEffectiveModelAssignment.mockReset();
    mockGetModelAssignmentParameters.mockReset();
    mockGetAppConfig.mockReset();
    mockGetOptions.mockReset();
    mockGetProviderConfig.mockReset();
    mockResolveHeaders.mockClear();
    mockCreateSafeUser.mockClear();
    mockInvoke.mockReset();

    mockGetResolvedAgentBuilderTranslationDefaults.mockResolvedValue({
      translationProvider: 'openAI',
      translationModel: 'gpt-4o-mini',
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
    const requestConfig = {
      endpoints: {
        agents: {
          allowedProviders: ['openAI'],
        },
      },
    };
    mockInvoke.mockResolvedValue({
      content: JSON.stringify({
        description_fr: 'Description interne bilingue pour les equipes des politiques.',
      }),
    });

    await expect(
      translateAgentMetadata({
        req: {
          config: requestConfig,
          user: { id: 'user-1', role: 'USER', tenantId: 'tenant-1' },
        },
        body: {
          direction: 'en_to_fr',
          dataClassification: 'protected_b',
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

    expect(mockGetResolvedAgentBuilderTranslationDefaults).toHaveBeenCalledWith({
      req: expect.objectContaining({
        config: requestConfig,
        user: expect.objectContaining({
          tenantId: 'tenant-1',
        }),
      }),
      classification: 'protected_b',
    });
    expect(mockGetAppConfig).not.toHaveBeenCalled();
    expect(mockGetProviderConfig).toHaveBeenCalledWith({
      provider: 'openAI',
      appConfig: requestConfig,
    });
    expect(mockGetOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        req: expect.objectContaining({
          config: requestConfig,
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

  test('forces low reasoning effort for reasoning translation models', async () => {
    const scopedConfig = {
      endpoints: {
        azureOpenAI: {
          modelNames: ['o3-mini'],
        },
      },
    };
    mockGetResolvedAgentBuilderTranslationDefaults.mockResolvedValue({
      translationProvider: 'azureOpenAI',
      translationModel: 'o3-mini',
    });
    mockGetAppConfig.mockResolvedValue(scopedConfig);
    mockInvoke.mockResolvedValue({
      content: JSON.stringify({
        name_fr: 'Conseiller',
      }),
    });

    await expect(
      translateAgentMetadata({
        req: { user: { id: 'user-1', role: 'USER', tenantId: 'tenant-1' } },
        body: {
          direction: 'en_to_fr',
          dataClassification: 'unclassified',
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
        req: expect.objectContaining({
          config: scopedConfig,
        }),
        endpoint: 'azureOpenAI',
        model_parameters: {
          model: 'o3-mini',
          reasoning_effort: 'low',
        },
      }),
    );
    expect(mockGetAppConfig).toHaveBeenCalledWith({
      role: 'USER',
      userId: 'user-1',
      tenantId: 'tenant-1',
    });
  });

  test('forces low reasoning effort for GPT-5.x translation models', async () => {
    mockGetResolvedAgentBuilderTranslationDefaults.mockResolvedValue({
      translationProvider: 'azureOpenAI',
      translationModel: 'gpt-5.1',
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
          reasoning_effort: 'low',
        },
      }),
    );
  });

  test('uses the effective translation assignment and preset when policy is configured', async () => {
    const requestConfig = { config: { modelPolicy: {} }, endpoints: {} };
    const translationAssignment = {
      assignment: {
        modelId: 'azureOpenAI:gpt-5.6-terra',
        preset: {
          reasoningEffort: 'medium',
          verbosity: 'low',
          allowUserReasoningOverride: false,
          onUnavailable: 'fail_closed',
        },
      },
      model: {
        endpoint: 'azureOpenAI',
        model: 'gpt-5.6-terra',
        capabilities: { classifications: ['unclassified'] },
      },
    };
    mockGetEffectiveModelAssignment.mockResolvedValue(translationAssignment);
    mockGetModelAssignmentParameters.mockReturnValue({
      model: 'gpt-5.6-terra',
      reasoning_effort: 'medium',
      verbosity: 'low',
    });
    mockGetOptions.mockResolvedValue({ llmConfig: {}, configOptions: {} });
    mockInvoke.mockResolvedValue({ content: JSON.stringify({ name_fr: 'Conseiller' }) });

    await translateAgentMetadata({
      req: { config: requestConfig, user: { id: 'user-1', role: 'USER' } },
      body: {
        direction: 'en_to_fr',
        dataClassification: 'unclassified',
        name_en: 'Policy advisor',
        name_fr: '',
      },
    });

    expect(mockGetEffectiveModelAssignment).toHaveBeenCalledWith({
      req: expect.objectContaining({ config: requestConfig }),
      appConfig: requestConfig,
      assignmentKey: 'agent_translation',
    });
    expect(mockGetResolvedAgentBuilderTranslationDefaults).not.toHaveBeenCalled();
    expect(mockGetOptions).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: 'azureOpenAI',
        model_parameters: {
          model: 'gpt-5.6-terra',
          reasoning_effort: 'medium',
          verbosity: 'low',
        },
      }),
    );
  });

  test('rejects a policy translation model outside the request classification', async () => {
    const requestConfig = { config: { modelPolicy: {} }, endpoints: {} };
    mockGetEffectiveModelAssignment.mockResolvedValue({
      assignment: {
        preset: {},
      },
      model: {
        endpoint: 'azureOpenAI',
        model: 'gpt-5.6-terra',
        capabilities: { classifications: ['unclassified'] },
      },
    });

    await expect(
      translateAgentMetadata({
        req: { config: requestConfig, user: { id: 'user-1', role: 'USER' } },
        body: {
          direction: 'en_to_fr',
          dataClassification: 'protected_b',
          name_en: 'Policy advisor',
          name_fr: '',
        },
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
    expect(mockGetProviderConfig).not.toHaveBeenCalled();
  });

  test('rejects when no translation model is configured', async () => {
    mockGetResolvedAgentBuilderTranslationDefaults.mockResolvedValue({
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

  test.each([
    {
      name: 'an oversized translated name',
      response: { name_fr: 'x'.repeat(257) },
    },
    {
      name: 'an oversized translated description',
      response: { description_fr: 'x'.repeat(513) },
      body: {
        direction: 'en_to_fr',
        description_en: 'Internal policy assistant.',
        description_fr: '',
      },
    },
    {
      name: 'an unknown response property',
      response: { name_fr: 'Conseiller', explanation: 'Translation complete' },
    },
    {
      name: 'an empty translated value',
      response: { name_fr: '   ' },
    },
  ])('rejects $name returned by the translation model', async ({ response, body }) => {
    mockInvoke.mockResolvedValue({
      content: JSON.stringify(response),
    });

    await expect(
      translateAgentMetadata({
        req: { user: { id: 'user-1', role: 'USER' } },
        body: body ?? {
          direction: 'en_to_fr',
          name_en: 'Policy advisor',
          name_fr: '',
        },
      }),
    ).rejects.toMatchObject({
      message: 'Translation model returned invalid translated fields.',
      statusCode: 502,
    });
  });

  test('rejects a valid but unrequested translation field returned by the model', async () => {
    mockInvoke.mockResolvedValue({
      content: JSON.stringify({
        name_fr: 'Conseiller',
        description_fr: 'Description non demandée.',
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
    ).rejects.toMatchObject({
      message: 'Translation model returned unrequested translated fields.',
      statusCode: 502,
    });
  });

  test('trims valid translated fields before returning them', async () => {
    mockInvoke.mockResolvedValue({
      content: JSON.stringify({
        name_fr: '  Conseiller en politiques  ',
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
      name_fr: 'Conseiller en politiques',
      translatedFields: ['name_fr'],
      skippedFields: [],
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
