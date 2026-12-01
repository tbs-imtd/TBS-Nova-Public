const { EModelEndpoint } = require('librechat-data-provider');

const mockGetPublishedModelPolicy = jest.fn();

jest.mock('~/server/services/NovaModelPolicyService', () => ({
  getPublishedModelPolicy: (...args) => mockGetPublishedModelPolicy(...args),
  resolveAssignmentConfig: (policy, assignmentKey) => {
    const assignment = policy.assignments?.[assignmentKey];
    return {
      ...(policy.modelsById?.[assignment?.modelId] ?? { provider: '', model: '' }),
      preset: assignment?.preset,
    };
  },
}));

const {
  getResolvedAgentBuilderDefaults,
  resolveAgentBuilderRequestConfig,
} = require('./AgentBuilderConfigService');

const assignment = (modelId, reasoningEffort = 'auto', allowUserReasoningOverride = false) => ({
  modelId,
  preset: {
    reasoningEffort,
    verbosity: 'auto',
    allowUserReasoningOverride,
    onUnavailable: 'fail_closed',
  },
});

const publishedPolicy = (assignments) => ({
  resolved: true,
  assignments,
  modelsById: {
    'azureOpenAI:gpt-5.4': { provider: EModelEndpoint.azureOpenAI, model: 'gpt-5.4' },
    'openAI:gpt-4.1': { provider: EModelEndpoint.openAI, model: 'gpt-4.1' },
    'openAI:gpt-4.2': { provider: EModelEndpoint.openAI, model: 'gpt-4.2' },
    'openAI:gpt-4o-mini': { provider: EModelEndpoint.openAI, model: 'gpt-4o-mini' },
  },
});

describe('AgentBuilderConfigService', () => {
  beforeEach(() => {
    mockGetPublishedModelPolicy.mockReset();
    mockGetPublishedModelPolicy.mockResolvedValue(
      publishedPolicy({
        agent_builder_describe: assignment('azureOpenAI:gpt-5.4', 'none'),
        work_default: assignment('openAI:gpt-4.1', 'medium', true),
        agent_builder_runtime: assignment('openAI:gpt-4.2', 'high'),
        agent_translation: assignment('openAI:gpt-4o-mini', 'low'),
      }),
    );
  });

  test('resolves independent Agent Builder roles from the published policy', async () => {
    await expect(
      getResolvedAgentBuilderDefaults({ req: { user: { id: 'user-1' } } }),
    ).resolves.toEqual({
      builderProvider: EModelEndpoint.azureOpenAI,
      builderModel: 'gpt-5.4',
      runtimeProvider: EModelEndpoint.openAI,
      runtimeModel: 'gpt-4.2',
      translationProvider: EModelEndpoint.openAI,
      translationModel: 'gpt-4o-mini',
      builderReasoningEffort: 'none',
      runtimeReasoningEffort: 'high',
      runtimeAllowUserReasoningOverride: false,
      translationReasoningEffort: 'low',
      policyResolved: true,
    });
  });

  test('falls back to Work for policies that predate the runtime assignment', async () => {
    mockGetPublishedModelPolicy.mockResolvedValue(
      publishedPolicy({
        agent_builder_describe: assignment('azureOpenAI:gpt-5.4', 'none'),
        work_default: assignment('openAI:gpt-4.1', 'medium', true),
        agent_translation: assignment('openAI:gpt-4o-mini', 'low'),
      }),
    );

    await expect(getResolvedAgentBuilderDefaults({ req: {} })).resolves.toEqual(
      expect.objectContaining({
        runtimeProvider: EModelEndpoint.openAI,
        runtimeModel: 'gpt-4.1',
        runtimeReasoningEffort: 'medium',
        runtimeAllowUserReasoningOverride: true,
      }),
    );
  });

  test('returns safe empty defaults when Nova has no published policy', async () => {
    mockGetPublishedModelPolicy.mockResolvedValue({
      resolved: false,
      assignments: {},
      modelsById: {},
    });

    await expect(getResolvedAgentBuilderDefaults({ req: {} })).resolves.toEqual({
      builderProvider: '',
      builderModel: '',
      runtimeProvider: '',
      runtimeModel: '',
      translationProvider: '',
      translationModel: '',
      builderReasoningEffort: 'auto',
      runtimeReasoningEffort: 'auto',
      runtimeAllowUserReasoningOverride: false,
      translationReasoningEffort: 'auto',
      policyResolved: false,
    });
  });

  test('ignores requested models and always enforces the Describe assignment', async () => {
    const result = await resolveAgentBuilderRequestConfig({
      req: { user: { id: 'admin-1', role: 'ADMIN' } },
      requestedProvider: EModelEndpoint.openAI,
      requestedModel: 'gpt-4o',
    });

    expect(result).toMatchObject({
      provider: EModelEndpoint.azureOpenAI,
      model: 'gpt-5.4',
    });
    expect(result).not.toHaveProperty('overridden');
    expect(result.prompt).toContain('Treasury Board of Canada Secretariat');
  });
});
