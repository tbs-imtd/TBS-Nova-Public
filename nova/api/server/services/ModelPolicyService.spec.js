const mockBuildCatalogue = jest.fn();
const mockResolveAssignment = jest.fn();
const mockResolvePolicy = jest.fn();
const mockSetCacheValueIfAbsent = jest.fn();
const mockFindOne = jest.fn();
const mockLogger = { error: jest.fn(), warn: jest.fn() };
const mockCacheGet = jest.fn();
const mockCacheSet = jest.fn();
const mockCacheDelete = jest.fn();
const mockCacheValues = new Map();
let mockTenantId;

jest.mock('@librechat/api', () => ({
  InvalidModelCatalogueError: jest.requireActual('@librechat/api').InvalidModelCatalogueError,
  buildDeploymentModelCatalogue: mockBuildCatalogue,
  resolveEffectiveModelAssignment: mockResolveAssignment,
  resolveEffectiveModelPolicy: mockResolvePolicy,
  setCacheValueIfAbsent: mockSetCacheValueIfAbsent,
}));
jest.mock('@librechat/data-schemas', () => ({
  logger: mockLogger,
  scopedCacheKey: (key) => (mockTenantId ? `${key}:${mockTenantId}` : key),
}));
jest.mock('~/cache/getLogStores', () => () => ({
  get: mockCacheGet,
  set: mockCacheSet,
  delete: mockCacheDelete,
}));
jest.mock('~/db/models', () => ({ ModelPolicy: { findOne: mockFindOne } }));

const {
  applyAgentBuilderTranslationModelPolicy,
  applyInteractionModeModelPolicy,
  enforceInteractionModeReasoningPolicy,
  filterAvailableModels,
  getEffectiveModelAssignment,
  getEffectiveModelBillingPolicy,
  getEffectiveModelPolicyContext,
  getModelAssignmentParameters,
  getModelVisionConfig,
  getPublishedModelAssignment,
  cachePublishedGlobalModelPolicy,
  loadPublishedGlobalModelPolicy,
  PUBLISHED_POLICY_CACHE_KEY,
  PUBLISHED_POLICY_CACHE_TTL_MS,
} = require('./ModelPolicyService');

const timestamp = '2026-08-07T12:00:00.000Z';
const catalogueVersion = 'a'.repeat(64);
const assignment = {
  modelId: 'azureOpenAI:gpt-5.1',
  preset: {
    reasoningEffort: 'low',
    verbosity: 'low',
    allowUserReasoningOverride: false,
    onUnavailable: 'fail_closed',
  },
};
const assignments = {
  chat_default: assignment,
  work_default: assignment,
  title_generation: assignment,
  memory_agent: assignment,
  protected_b_default_agent: assignment,
  protected_b_source_analysis: assignment,
  protected_b_knowledge_base: assignment,
  deep_research: assignment,
  agent_translation: assignment,
};

const createPublishedPolicy = () => ({
  schemaVersion: 1,
  scope: { kind: 'global', key: 'global' },
  version: 2,
  status: 'published',
  catalogueVersion,
  changeSummary: 'Use the approved deployment model',
  assignments,
  billing: [
    {
      modelId: assignment.modelId,
      ptuBacked: true,
      pricing: { inputCadPerMillion: 0, outputCadPerMillion: 0 },
    },
  ],
  createdBy: { id: 'admin-1' },
  createdAt: new Date(timestamp),
  updatedBy: { id: 'admin-1' },
  updatedAt: new Date(timestamp),
  publishedBy: { id: 'admin-1' },
  publishedAt: new Date(timestamp),
});

const createNormalizedPublishedPolicy = () => ({
  ...createPublishedPolicy(),
  createdAt: timestamp,
  updatedAt: timestamp,
  publishedAt: timestamp,
});

const mockPolicyQuery = (result) => {
  const lean = jest.fn().mockResolvedValue(result);
  const select = jest.fn().mockReturnValue({ lean });
  mockFindOne.mockReturnValue({ select });
  return { select, lean };
};

describe('ModelPolicyService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCacheValues.clear();
    mockTenantId = undefined;
    mockCacheGet.mockImplementation((key) => mockCacheValues.get(key));
    mockCacheSet.mockImplementation((key, value) => {
      mockCacheValues.set(key, value);
      return true;
    });
    mockSetCacheValueIfAbsent.mockImplementation(async (cache, key, value, ttl) => {
      if (mockCacheValues.has(key)) {
        return false;
      }
      await cache.set(key, value, ttl);
      return true;
    });
    mockCacheDelete.mockImplementation((key) => mockCacheValues.delete(key));
    mockBuildCatalogue.mockReturnValue({ catalogue: { catalogueVersion, models: [] } });
    mockResolvePolicy.mockReturnValue({ source: 'published', validation: { issues: [] } });
    mockResolveAssignment.mockImplementation(({ assignmentKey }) => ({ assignmentKey }));
  });

  it('loads and strictly parses the published global policy', async () => {
    const query = mockPolicyQuery(createPublishedPolicy());

    await expect(loadPublishedGlobalModelPolicy()).resolves.toMatchObject({
      version: 2,
      createdAt: timestamp,
      publishedAt: timestamp,
    });
    expect(mockFindOne).toHaveBeenCalledWith({
      'scope.kind': 'global',
      'scope.key': 'global',
      status: 'published',
    });
    expect(query.select).toHaveBeenCalledWith(
      expect.objectContaining({ _id: 0, schemaVersion: 1, publishedAt: 1 }),
    );
    expect(query.select).not.toHaveBeenCalledWith(expect.objectContaining({ __v: 0 }));
  });

  it('shares one cached published policy across users in the same tenant', async () => {
    mockTenantId = 'tenant-a';
    mockPolicyQuery(createPublishedPolicy());

    await expect(loadPublishedGlobalModelPolicy()).resolves.toMatchObject({ version: 2 });
    await expect(loadPublishedGlobalModelPolicy()).resolves.toMatchObject({ version: 2 });

    expect(mockFindOne).toHaveBeenCalledTimes(1);
    expect(mockCacheGet).toHaveBeenCalledWith(`${PUBLISHED_POLICY_CACHE_KEY}:tenant-a`);
  });

  it('isolates cached published policies by tenant', async () => {
    mockPolicyQuery(createPublishedPolicy());

    mockTenantId = 'tenant-a';
    await loadPublishedGlobalModelPolicy();
    mockTenantId = 'tenant-b';
    await loadPublishedGlobalModelPolicy();
    mockTenantId = 'tenant-a';
    await loadPublishedGlobalModelPolicy();

    expect(mockFindOne).toHaveBeenCalledTimes(2);
    expect([...mockCacheValues.keys()].sort()).toEqual([
      `${PUBLISHED_POLICY_CACHE_KEY}:tenant-a`,
      `${PUBLISHED_POLICY_CACHE_KEY}:tenant-b`,
    ]);
  });

  it('coalesces concurrent database loads for the same tenant', async () => {
    let resolveQuery;
    const queryResult = new Promise((resolve) => {
      resolveQuery = resolve;
    });
    const lean = jest.fn().mockReturnValue(queryResult);
    const select = jest.fn().mockReturnValue({ lean });
    mockFindOne.mockReturnValue({ select });

    const first = loadPublishedGlobalModelPolicy();
    const second = loadPublishedGlobalModelPolicy();
    await Promise.resolve();
    await Promise.resolve();
    resolveQuery(createPublishedPolicy());

    await expect(Promise.all([first, second])).resolves.toHaveLength(2);
    expect(mockFindOne).toHaveBeenCalledTimes(1);
  });

  it('caches an explicit missing-policy entry', async () => {
    mockPolicyQuery(null);

    await expect(loadPublishedGlobalModelPolicy()).resolves.toBeNull();
    await expect(loadPublishedGlobalModelPolicy()).resolves.toBeNull();

    expect(mockFindOne).toHaveBeenCalledTimes(1);
    expect(mockCacheValues.get(PUBLISHED_POLICY_CACHE_KEY)).toEqual({
      kind: 'no_published_model_policy',
    });
  });

  it('discards a malformed cache entry and reloads MongoDB', async () => {
    mockCacheValues.set(PUBLISHED_POLICY_CACHE_KEY, { status: 'published' });
    mockPolicyQuery(createPublishedPolicy());

    await expect(loadPublishedGlobalModelPolicy()).resolves.toMatchObject({ version: 2 });

    expect(mockCacheDelete).toHaveBeenCalledWith(PUBLISHED_POLICY_CACHE_KEY);
    expect(mockFindOne).toHaveBeenCalledTimes(1);
  });

  it('falls back to MongoDB when the cache read fails', async () => {
    mockCacheGet.mockRejectedValueOnce(new Error('cache unavailable'));
    mockPolicyQuery(createPublishedPolicy());

    await expect(loadPublishedGlobalModelPolicy()).resolves.toMatchObject({ version: 2 });

    expect(mockFindOne).toHaveBeenCalledTimes(1);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Failed to read'),
      expect.objectContaining({ error: expect.any(Error) }),
    );
  });

  it('returns the database policy when the cache write fails', async () => {
    mockSetCacheValueIfAbsent.mockRejectedValueOnce(new Error('cache unavailable'));
    mockPolicyQuery(createPublishedPolicy());

    await expect(loadPublishedGlobalModelPolicy()).resolves.toMatchObject({ version: 2 });

    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Failed to write'),
      expect.objectContaining({ error: expect.any(Error) }),
    );
  });

  it('writes a newly published policy directly into the shared cache', async () => {
    const policy = createNormalizedPublishedPolicy();

    await cachePublishedGlobalModelPolicy(policy);

    expect(mockCacheSet).toHaveBeenCalledWith(
      PUBLISHED_POLICY_CACHE_KEY,
      expect.objectContaining({ version: 2 }),
      PUBLISHED_POLICY_CACHE_TTL_MS,
    );
  });

  it('does not let an in-flight database read overwrite a newly published policy', async () => {
    let resolveQuery;
    const queryResult = new Promise((resolve) => {
      resolveQuery = resolve;
    });
    const lean = jest.fn().mockReturnValue(queryResult);
    const select = jest.fn().mockReturnValue({ lean });
    mockFindOne.mockReturnValue({ select });

    const pendingLoad = loadPublishedGlobalModelPolicy();
    await Promise.resolve();
    await Promise.resolve();
    const newPolicy = { ...createNormalizedPublishedPolicy(), version: 3 };
    await cachePublishedGlobalModelPolicy(newPolicy);
    resolveQuery(createPublishedPolicy());

    await expect(pendingLoad).resolves.toMatchObject({ version: 3 });
    expect(mockCacheValues.get(PUBLISHED_POLICY_CACHE_KEY)).toMatchObject({ version: 3 });
  });

  it('does not let a cross-process database read overwrite a newly published policy', async () => {
    let resolveQuery;
    const queryResult = new Promise((resolve) => {
      resolveQuery = resolve;
    });
    const lean = jest.fn().mockReturnValue(queryResult);
    const select = jest.fn().mockReturnValue({ lean });
    mockFindOne.mockReturnValue({ select });

    const pendingLoad = loadPublishedGlobalModelPolicy();
    await Promise.resolve();
    await Promise.resolve();
    mockCacheValues.set(PUBLISHED_POLICY_CACHE_KEY, {
      ...createNormalizedPublishedPolicy(),
      version: 3,
    });
    resolveQuery(createPublishedPolicy());

    await expect(pendingLoad).resolves.toMatchObject({ version: 3 });
    expect(mockSetCacheValueIfAbsent).toHaveBeenCalledWith(
      expect.any(Object),
      PUBLISHED_POLICY_CACHE_KEY,
      expect.objectContaining({ version: 2 }),
      PUBLISHED_POLICY_CACHE_TTL_MS,
    );
    expect(mockCacheValues.get(PUBLISHED_POLICY_CACHE_KEY)).toMatchObject({ version: 3 });
  });

  it('uses YAML fallbacks when the stored policy is malformed', async () => {
    mockPolicyQuery({ ...createPublishedPolicy(), assignments: {} });

    await expect(loadPublishedGlobalModelPolicy()).resolves.toBeNull();
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.stringContaining('malformed published global policy'),
      expect.objectContaining({ issues: expect.any(Array) }),
    );
    expect(mockCacheSet).not.toHaveBeenCalled();
  });

  it('uses YAML fallbacks when the policy query fails', async () => {
    const error = new Error('database unavailable');
    mockFindOne.mockImplementation(() => {
      throw error;
    });

    await expect(loadPublishedGlobalModelPolicy()).resolves.toBeNull();
    expect(mockLogger.error).toHaveBeenCalledWith(
      expect.stringContaining('Failed to load'),
      expect.objectContaining({ error }),
    );
    expect(mockCacheSet).not.toHaveBeenCalled();
  });

  it('resolves the effective policy only once per request', async () => {
    mockPolicyQuery(createPublishedPolicy());
    const req = { config: { config: { modelPolicy: {} } } };

    const first = getEffectiveModelPolicyContext({ req });
    const second = getEffectiveModelPolicyContext({ req });

    expect(first).toBe(second);
    await expect(first).resolves.toEqual({
      catalogue: { catalogueVersion, models: [] },
      effectivePolicy: { source: 'published', validation: { issues: [] } },
    });
    expect(mockBuildCatalogue).toHaveBeenCalledTimes(1);
    expect(mockFindOne).toHaveBeenCalledTimes(1);
  });

  it('resolves each purpose from the shared request context', async () => {
    mockPolicyQuery(createPublishedPolicy());
    const req = { config: { config: { modelPolicy: {} } } };

    await expect(
      getPublishedModelAssignment({ req, assignmentKey: 'title_generation' }),
    ).resolves.toEqual({ assignmentKey: 'title_generation' });
    await expect(
      getEffectiveModelAssignment({ req, assignmentKey: 'memory_agent' }),
    ).resolves.toEqual({ assignmentKey: 'memory_agent' });

    expect(mockFindOne).toHaveBeenCalledTimes(1);
    expect(mockResolveAssignment).toHaveBeenNthCalledWith(1, {
      catalogue: { catalogueVersion, models: [] },
      effectivePolicy: { source: 'published', validation: { issues: [] } },
      assignmentKey: 'title_generation',
    });
  });

  it('uses the requested fallback only when a transitional assignment is absent', async () => {
    mockPolicyQuery(createPublishedPolicy());
    mockResolvePolicy.mockReturnValue({
      source: 'published',
      validation: { issues: [] },
      assignments: { work_default: assignment },
    });

    await getEffectiveModelAssignment({
      req: { config: { config: { modelPolicy: {} } } },
      assignmentKey: 'agent_builder_runtime',
      fallbackAssignmentKey: 'work_default',
    });

    expect(mockResolveAssignment).toHaveBeenCalledWith({
      catalogue: { catalogueVersion, models: [] },
      effectivePolicy: {
        source: 'published',
        validation: { issues: [] },
        assignments: { work_default: assignment },
      },
      assignmentKey: 'work_default',
    });
  });

  it.each([null, createPublishedPolicy()])(
    'keeps startup available while blocking Astra fallback (%#)',
    async (policy) => {
      mockPolicyQuery(policy);
      mockBuildCatalogue.mockReturnValue({
        catalogue: { catalogueVersion, models: [{ model: 'gpt-6-astra' }] },
      });
      mockResolvePolicy.mockReturnValue({
        source: 'catalogue_fallback',
        validation: { issues: [{ code: 'catalogue_version_mismatch' }] },
      });
      const req = { config: { config: { modelPolicy: {} } } };

      await expect(getEffectiveModelPolicyContext({ req })).resolves.toMatchObject({
        effectivePolicy: { source: 'catalogue_fallback' },
      });
      mockResolveAssignment.mockReturnValueOnce({ model: { model: 'gpt-6-astra' } });
      await expect(
        getEffectiveModelAssignment({ req, assignmentKey: 'chat_default' }),
      ).rejects.toMatchObject({ code: 'MODEL_POLICY_PUBLISHED_ASSIGNMENT_REQUIRED' });
      await expect(
        getEffectiveModelBillingPolicy({ req, endpoint: 'azureOpenAI', model: 'gpt-6-astra' }),
      ).rejects.toMatchObject({ code: 'MODEL_POLICY_PUBLISHED_ASSIGNMENT_REQUIRED' });
      expect(mockResolveAssignment).toHaveBeenCalledTimes(1);
    },
  );

  it('permits Astra only with its published pricing', async () => {
    const model = {
      availability: 'available',
      id: 'azureOpenAI:gpt-6-astra',
      endpoint: 'azureOpenAI',
      model: 'gpt-6-astra',
    };
    const pricing = { inputCadPerMillion: 15, outputCadPerMillion: 75 };
    mockPolicyQuery(createPublishedPolicy());
    mockBuildCatalogue.mockReturnValue({ catalogue: { catalogueVersion, models: [model] } });
    mockResolvePolicy.mockReturnValue({
      source: 'published',
      policyVersion: 3,
      catalogueVersion,
      assignments,
      billing: [{ modelId: model.id, pricing, ptuBacked: false, userCreditMultiplier: 1 }],
      validation: { issues: [] },
    });

    await expect(
      getEffectiveModelBillingPolicy({
        req: { config: { config: { modelPolicy: {} } } },
        endpoint: model.endpoint,
        model: model.model,
      }),
    ).resolves.toMatchObject({ source: 'model_policy', policyVersion: 3, pricing });
  });

  it('requires a published policy for strict purpose assignments', async () => {
    mockPolicyQuery(null);
    mockResolvePolicy.mockReturnValue({
      source: 'catalogue_fallback',
      validation: { issues: [{ code: 'policy_missing' }] },
    });

    await expect(
      getPublishedModelAssignment({
        req: { config: { config: { modelPolicy: {} } } },
        assignmentKey: 'title_generation',
      }),
    ).rejects.toMatchObject({
      code: 'MODEL_POLICY_PUBLISHED_ASSIGNMENT_REQUIRED',
      details: {
        assignmentKey: 'title_generation',
        source: 'catalogue_fallback',
        issueCodes: ['policy_missing'],
      },
    });
    expect(mockResolveAssignment).not.toHaveBeenCalled();
  });

  it('resolves exact direct-CAD pricing and PTU attribution from the published policy', async () => {
    const model = {
      availability: 'available',
      id: 'azureOpenAI:gpt-5.1',
      endpoint: 'azureOpenAI',
      model: 'gpt-5.1',
    };
    const pricing = {
      inputCadPerMillion: 2.25,
      outputCadPerMillion: 18,
      cachedInputCadPerMillion: 0.225,
    };
    const appConfig = {
      config: { modelPolicy: {} },
      modelSpecs: { interactionModeDefaults: { chat: 'chat-policy', work: 'work-policy' } },
    };
    const effectivePolicy = {
      source: 'published',
      policyVersion: 8,
      catalogueVersion,
      assignments,
      billing: [
        {
          modelId: model.id,
          ptuBacked: true,
          pricing,
          userCreditMultiplier: 0,
        },
      ],
      validation: { issues: [] },
    };
    mockPolicyQuery(createPublishedPolicy());
    mockBuildCatalogue.mockReturnValue({ catalogue: { catalogueVersion, models: [model] } });
    mockResolvePolicy.mockReturnValue(effectivePolicy);
    const req = { config: appConfig, body: { spec: 'chat-policy' } };

    await expect(
      getEffectiveModelBillingPolicy({
        req,
        endpoint: 'agents',
        provider: 'azure',
        model: 'gpt-5.1',
      }),
    ).resolves.toEqual({
      source: 'model_policy',
      policyVersion: 8,
      catalogueVersion,
      assignmentRole: 'chat_default',
      modelId: model.id,
      isPtuBacked: true,
      pricing,
      userMultiplier: 0,
      finopsMultiplier: 0,
    });
  });

  it('fails closed when a published policy cannot identify the exact runtime model', async () => {
    const appConfig = { config: { modelPolicy: {} } };
    mockPolicyQuery(createPublishedPolicy());
    mockBuildCatalogue.mockReturnValue({ catalogue: { catalogueVersion, models: [] } });
    mockResolvePolicy.mockReturnValue({
      source: 'published',
      policyVersion: 8,
      catalogueVersion,
      assignments,
      billing: [],
      validation: { issues: [] },
    });

    await expect(
      getEffectiveModelBillingPolicy({
        appConfig,
        endpoint: 'azureOpenAI',
        model: 'gpt-5.1-preview',
      }),
    ).rejects.toMatchObject({
      code: 'MODEL_POLICY_MODEL_NOT_APPROVED',
      details: { model: 'gpt-5.1-preview', policyVersion: 8 },
    });
  });

  it('maps assignment presets to runtime model parameters without auto placeholders', () => {
    expect(
      getModelAssignmentParameters({
        assignment,
        model: { model: 'gpt-5.1' },
      }),
    ).toEqual({ model: 'gpt-5.1', reasoning_effort: 'low', verbosity: 'low' });

    expect(
      getModelAssignmentParameters({
        assignment: {
          ...assignment,
          preset: { ...assignment.preset, reasoningEffort: 'auto', verbosity: 'auto' },
        },
        model: { model: 'gpt-5.1' },
      }),
    ).toEqual({ model: 'gpt-5.1' });
  });

  it('creates versioned Chat and Work defaults from a published policy', async () => {
    const appConfig = {
      config: { modelPolicy: {} },
      modelSpecs: {
        interactionModeDefaults: { chat: 'terra', work: 'sol' },
        list: [
          {
            name: 'terra',
            label: 'Terra',
            promptProfile: 'tbs-nova',
            preset: {
              endpoint: 'azureOpenAI',
              model: 'gpt-5.6-terra',
              reasoning_effort: 'high',
              promptPrefix: 'Nova prompt',
            },
          },
          {
            name: 'sol',
            label: 'Sol',
            promptProfile: 'tbs-nova',
            preset: {
              endpoint: 'azureOpenAI',
              model: 'gpt-5.6-sol',
              reasoning_effort: 'medium',
              promptPrefix: 'Nova prompt',
            },
          },
          {
            name: 'luna',
            label: 'Luna',
            preset: { endpoint: 'azureOpenAI', model: 'gpt-5.6-luna' },
          },
        ],
      },
    };
    mockPolicyQuery(createPublishedPolicy());
    mockResolvePolicy.mockReturnValue({
      source: 'published',
      policyVersion: 7,
      validation: { issues: [] },
    });
    mockResolveAssignment.mockImplementation(({ assignmentKey }) => {
      const isChat = assignmentKey === 'chat_default';
      return {
        assignmentKey,
        policyVersion: 7,
        assignment: {
          modelId: isChat ? 'azureOpenAI:gpt-5.6-terra' : 'azureOpenAI:gpt-5.6-sol',
          preset: {
            reasoningEffort: isChat ? 'low' : 'high',
            verbosity: isChat ? 'medium' : 'high',
            allowUserReasoningOverride: true,
            onUnavailable: 'fail_closed',
          },
        },
        model: {
          id: isChat ? 'azureOpenAI:gpt-5.6-terra' : 'azureOpenAI:gpt-5.6-sol',
          label: isChat ? 'TBS Nova · Terra' : 'TBS Nova · Sol',
          labelFr: isChat ? 'SCT Nova · Terra' : 'SCT Nova · Sol',
          endpoint: 'azureOpenAI',
          model: isChat ? 'gpt-5.6-terra' : 'gpt-5.6-sol',
          capabilities: {
            supportsWebSearch: true,
            supportsDeepResearch: true,
            supportsCodeInterpreter: true,
          },
        },
      };
    });
    const req = { config: appConfig };

    const result = await applyInteractionModeModelPolicy({ req });

    expect(result).not.toBe(appConfig);
    expect(appConfig.modelSpecs.interactionModeDefaults).toEqual({ chat: 'terra', work: 'sol' });
    expect(result.modelSpecs.interactionModeDefaults).toEqual({
      chat: 'model-policy-chat-v7',
      work: 'model-policy-work-v7',
    });
    expect(result.modelSpecs.list.map((spec) => spec.name)).toEqual([
      'model-policy-chat-v7',
      'model-policy-work-v7',
    ]);
    expect(result.modelSpecs.list[0]).toMatchObject({
      label: 'TBS Nova · Terra',
      labelFr: 'SCT Nova · Terra',
      preset: {
        endpoint: 'azureOpenAI',
        model: 'gpt-5.6-terra',
        reasoning_effort: 'low',
        verbosity: 'medium',
        promptPrefix: 'Nova prompt',
      },
      executeCode: false,
    });
    expect(result.modelSpecs.list[1]).toMatchObject({ executeCode: true });
  });

  it('leaves YAML Chat and Work specs unchanged while using catalogue fallbacks', async () => {
    const appConfig = {
      config: { modelPolicy: {} },
      modelSpecs: { interactionModeDefaults: {}, list: [] },
    };
    mockPolicyQuery(null);
    mockResolvePolicy.mockReturnValue({
      source: 'catalogue_fallback',
      policyVersion: null,
      validation: { issues: [] },
    });

    await expect(applyInteractionModeModelPolicy({ req: { config: appConfig } })).resolves.toEqual(
      appConfig,
    );
  });

  it('replaces a user-supplied reasoning effort when the active mode locks its preset', async () => {
    const appConfig = {
      config: { modelPolicy: {} },
      modelSpecs: {
        interactionModeDefaults: {
          chat: 'model-policy-chat-v7',
          work: 'model-policy-work-v7',
        },
      },
    };
    mockPolicyQuery(createPublishedPolicy());
    mockResolveAssignment.mockReturnValue({
      assignmentKey: 'chat_default',
      assignment: {
        ...assignment,
        preset: {
          ...assignment.preset,
          reasoningEffort: 'medium',
          allowUserReasoningOverride: false,
        },
      },
      model: { endpoint: 'azureOpenAI', model: 'gpt-5.6-terra' },
    });
    const req = {
      config: appConfig,
      body: {
        spec: 'model-policy-chat-v7',
        endpointOption: {
          spec: 'model-policy-chat-v7',
          model_parameters: { model: 'gpt-5.6-terra', reasoning_effort: 'xhigh' },
        },
      },
    };

    await enforceInteractionModeReasoningPolicy({ req });

    expect(req.body.endpointOption.model_parameters).toEqual({
      model: 'gpt-5.6-terra',
      reasoning_effort: 'medium',
    });
    expect(req.modelPolicyBillingModel).toBe('gpt-5.6-terra');
  });

  it('preserves a user-supplied reasoning effort when the active mode permits overrides', async () => {
    const appConfig = {
      config: { modelPolicy: {} },
      modelSpecs: { interactionModeDefaults: { chat: 'chat-spec', work: 'work-spec' } },
    };
    mockPolicyQuery(createPublishedPolicy());
    mockResolveAssignment.mockReturnValue({
      assignmentKey: 'work_default',
      assignment: {
        ...assignment,
        preset: { ...assignment.preset, allowUserReasoningOverride: true },
      },
      model: { endpoint: 'azureOpenAI', model: 'gpt-5.6-sol' },
    });
    const endpointOption = {
      spec: 'work-spec',
      model_parameters: { model: 'gpt-5.6-sol', reasoning_effort: 'high' },
    };
    const req = { config: appConfig, body: { spec: 'work-spec', endpointOption } };

    await enforceInteractionModeReasoningPolicy({ req });

    expect(req.modelPolicyBillingModel).toBe('gpt-5.6-sol');

    expect(req.body.endpointOption).toBe(endpointOption);
  });

  it('exposes the effective translation assignment to Agent Builder startup config', async () => {
    const appConfig = { config: { modelPolicy: {} } };
    mockPolicyQuery(createPublishedPolicy());
    mockResolveAssignment.mockReturnValue({
      assignmentKey: 'agent_translation',
      assignment,
      model: { endpoint: 'azureOpenAI', model: 'gpt-5.6-terra' },
    });
    const req = { config: appConfig };

    await expect(
      applyAgentBuilderTranslationModelPolicy({
        req,
        agentBuilder: {
          builderProvider: 'azureOpenAI',
          builderModel: 'gpt-5.1',
          translationProvider: 'legacy',
          translationModel: 'legacy-model',
        },
      }),
    ).resolves.toMatchObject({
      builderProvider: 'azureOpenAI',
      builderModel: 'gpt-5.1',
      translationProvider: 'azureOpenAI',
      translationModel: 'gpt-5.6-terra',
      translationProviderFallback: false,
      translationModelFallback: false,
    });
  });

  it('derives startup image-input support from the catalogue and Protected B assignment', async () => {
    const capabilities = (supportsVision) => ({ supportsVision });
    mockPolicyQuery(createPublishedPolicy());
    mockBuildCatalogue.mockReturnValue({
      catalogue: {
        catalogueVersion,
        models: [
          { endpoint: 'azureOpenAI', model: 'gpt-6-luna', capabilities: capabilities(true) },
          { endpoint: 'azureOpenAI', model: 'cohere-command-a', capabilities: capabilities(false) },
        ],
      },
    });
    mockResolveAssignment.mockReturnValue({
      assignmentKey: 'protected_b_default_agent',
      assignment,
      model: { capabilities: capabilities(false) },
    });
    const appConfig = { config: { modelPolicy: {} } };

    const modelVision = await getModelVisionConfig({
      req: { config: appConfig },
      protectedBDefaultAgentId: 'agent_pb_default',
    });

    expect(JSON.parse(JSON.stringify(modelVision))).toEqual({
      models: { azureOpenAI: { 'gpt-6-luna': true, 'cohere-command-a': false } },
      protectedBDefaultAgent: false,
    });
    await expect(getModelVisionConfig({ req: { config: { config: {} } } })).resolves.toBe(
      undefined,
    );
  });
});

describe('runtime catalogue drift with real policy resolution', () => {
  it('serves healthy defaults while a newly configured Astra model has no published price', async () => {
    mockCacheValues.clear();
    mockPolicyQuery(createPublishedPolicy());
    const api = jest.requireActual('@librechat/api');
    mockResolvePolicy.mockImplementation(api.resolveEffectiveModelPolicy);
    mockResolveAssignment.mockImplementation(api.resolveEffectiveModelAssignment);
    const healthy = {
      id: assignment.modelId,
      endpoint: 'azureOpenAI',
      model: 'gpt-5.1',
      label: 'Approved',
      availability: 'available',
      capabilities: {
        classifications: ['unclassified', 'protected_b'],
        reasoningEfforts: ['low'],
        verbosityLevels: ['low'],
        supportsDeepResearch: true,
      },
    };
    const astra = { ...healthy, id: 'azureOpenAI:gpt-6-astra', model: 'gpt-6-astra' };
    mockBuildCatalogue.mockReturnValue({
      catalogue: {
        catalogueVersion: 'b'.repeat(64),
        models: [healthy, astra],
        fallbackAssignments: assignments,
      },
    });
    const req = {
      config: {
        config: { modelPolicy: {} },
        modelSpecs: {
          interactionModeDefaults: { chat: 'old', work: 'old' },
          list: [
            { name: 'old', preset: { endpoint: healthy.endpoint, model: healthy.model } },
            { name: 'new', preset: { endpoint: astra.endpoint, model: astra.model } },
          ],
        },
      },
    };
    const modelsConfig = { azureOpenAI: [healthy.model, astra.model] };
    await expect(filterAvailableModels({ req, modelsConfig })).resolves.toEqual({
      azureOpenAI: [healthy.model],
    });
    expect(modelsConfig.azureOpenAI).toEqual([healthy.model, astra.model]);
    const result = await applyInteractionModeModelPolicy({ req });
    expect(result.modelSpecs.list.map((spec) => spec.preset.model)).toEqual(['gpt-5.1', 'gpt-5.1']);
    await expect(
      getEffectiveModelBillingPolicy({ req, endpoint: healthy.endpoint, model: healthy.model }),
    ).resolves.toMatchObject({ source: 'model_policy' });
    await expect(
      getEffectiveModelBillingPolicy({ req, endpoint: astra.endpoint, model: astra.model }),
    ).rejects.toMatchObject({ code: 'MODEL_POLICY_PRICE_UNAVAILABLE' });

    mockCacheValues.clear();
    const policy = createPublishedPolicy();
    policy.assignments = {
      ...assignments,
      work_default: { ...assignment, modelId: astra.id },
      agent_translation: { ...assignment, modelId: astra.id },
    };
    mockPolicyQuery(policy);
    const nextReq = { config: req.config };
    const degraded = await applyInteractionModeModelPolicy({ req: nextReq });
    expect(degraded.modelSpecs.interactionModeDefaults).toEqual({ chat: 'model-policy-chat-v2' });
    await expect(
      applyAgentBuilderTranslationModelPolicy({ req: nextReq, agentBuilder: {} }),
    ).resolves.toMatchObject({ translationModel: undefined, translationModelFallback: false });
    await expect(
      getEffectiveModelAssignment({ req: nextReq, assignmentKey: 'work_default' }),
    ).rejects.toBeInstanceOf(api.InvalidModelCatalogueError);
    await expect(
      getEffectiveModelAssignment({ req: nextReq, assignmentKey: 'chat_default' }),
    ).resolves.toMatchObject({ model: healthy });
  });
});
