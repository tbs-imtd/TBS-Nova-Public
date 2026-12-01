const {
  AGENT_DRAFT_BUNDLE_V1_VERSION,
  AGENT_DRAFT_V1_EXAMPLE,
  AgentCapabilities,
  DataClassification,
  EModelEndpoint,
  SystemRoles,
  agentDraftV1Schema,
} = require('librechat-data-provider');

let cachedSettings = null;

const mockCacheGet = jest.fn(async () => cachedSettings);
const mockCacheSet = jest.fn(async (_key, value) => {
  cachedSettings = value;
});
const mockCacheDelete = jest.fn(async () => {
  cachedSettings = null;
});
const mockFindOne = jest.fn();
const mockFindOneAndUpdate = jest.fn();
const mockGetAppConfig = jest.fn();
const mockLoadDefaultModels = jest.fn();
const mockLoadConfigModels = jest.fn();
const mockGetAllCategories = jest.fn();
const mockListSkillsByAccess = jest.fn();
const mockGetListAgentsByAccess = jest.fn();
const mockFindAccessibleResources = jest.fn();
const mockResolveAllMcpConfigs = jest.fn();
const mockUserCanUseMCPServers = jest.fn();
const mockGetClassificationPoliciesConfig = jest.fn();
const mockGetClassificationPolicy = jest.fn();
const mockIsAllowedClassificationModel = jest.fn();
const mockIsAllowedClassificationToolSet = jest.fn();
const mockCheckAccess = jest.fn();
const mockGetEffectiveModelAssignment = jest.fn();
const mockGetAvailableModelAssignment = jest.fn();
const mockGetModelAssignmentParameters = jest.fn();

jest.mock('~/cache', () => ({
  getLogStores: jest.fn(() => ({
    get: (...args) => mockCacheGet(...args),
    set: (...args) => mockCacheSet(...args),
    delete: (...args) => mockCacheDelete(...args),
    clear: jest.fn(async () => true),
  })),
}));

jest.mock('~/models/AgentBuilderConfig', () => ({
  findOne: (...args) => mockFindOne(...args),
  findOneAndUpdate: (...args) => mockFindOneAndUpdate(...args),
}));

jest.mock('~/server/services/Config/app', () => ({
  getAppConfig: (...args) => mockGetAppConfig(...args),
}));

jest.mock('~/server/services/Config', () => ({
  loadDefaultModels: (...args) => mockLoadDefaultModels(...args),
  loadConfigModels: (...args) => mockLoadConfigModels(...args),
  filterModelsConfigByEnabledEndpoints: (...args) =>
    require('~/server/services/Config/filterModelsConfigByEnabledEndpoints')(...args),
}));

jest.mock('~/models', () => ({
  getAllCategories: (...args) => mockGetAllCategories(...args),
  listSkillsByAccess: (...args) => mockListSkillsByAccess(...args),
}));

jest.mock('~/models/Agent', () => ({
  getListAgentsByAccess: (...args) => mockGetListAgentsByAccess(...args),
}));

jest.mock('~/server/services/PermissionService', () => ({
  findAccessibleResources: (...args) => mockFindAccessibleResources(...args),
}));

jest.mock('~/server/services/MCP', () => ({
  resolveAllMcpConfigs: (...args) => mockResolveAllMcpConfigs(...args),
  userCanUseMCPServers: (...args) => mockUserCanUseMCPServers(...args),
}));

jest.mock('~/server/services/ProtectedBService', () => ({
  getClassificationPoliciesConfig: (...args) => mockGetClassificationPoliciesConfig(...args),
  getClassificationPolicy: (...args) => mockGetClassificationPolicy(...args),
  isAllowedClassificationModel: (...args) => mockIsAllowedClassificationModel(...args),
  isAllowedClassificationToolSet: (...args) => mockIsAllowedClassificationToolSet(...args),
}));

jest.mock('@librechat/api', () => ({
  checkAccess: (...args) => mockCheckAccess(...args),
}));

jest.mock('~/server/services/ModelPolicyService', () => ({
  getAvailableModelAssignment: (...args) => mockGetAvailableModelAssignment(...args),
  getEffectiveModelAssignment: (...args) => mockGetEffectiveModelAssignment(...args),
  getModelAssignmentParameters: (...args) => mockGetModelAssignmentParameters(...args),
}));

const {
  buildAgentBuilderCapabilityManifest,
  buildGovernedAgentBuilderPrompt,
  getResolvedAgentBuilderDefaults,
  getResolvedAgentBuilderTranslationDefaults,
  hydrateAgentBuilderManifestForBundle,
  resolveAgentDraftBundle,
  resolveAgentBuilderRequestConfig,
  searchAgentBuilderCatalog,
} = require('./AgentBuilderConfigService');

describe('AgentBuilderConfigService', () => {
  it('returns startup defaults when a builder assignment is unavailable, while execution remains strict', async () => {
    const req = { config: { config: { modelPolicy: {} } } };
    mockFindOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
    mockGetAvailableModelAssignment.mockResolvedValue(undefined);
    await expect(
      getResolvedAgentBuilderDefaults({ req, allowUnavailable: true }),
    ).resolves.toMatchObject({
      builderModel: undefined,
      runtimeModel: undefined,
      translationModel: undefined,
      builderModelFallback: false,
      runtimeModelFallback: false,
      translationModelFallback: false,
    });
    mockGetEffectiveModelAssignment.mockRejectedValueOnce(new Error('unavailable'));
    await expect(getResolvedAgentBuilderDefaults({ req })).rejects.toThrow('unavailable');
  });

  beforeEach(() => {
    cachedSettings = null;
    mockCacheGet.mockClear();
    mockCacheSet.mockClear();
    mockCacheDelete.mockClear();
    mockFindOne.mockReset();
    mockFindOneAndUpdate.mockReset();
    mockGetAppConfig.mockReset();
    mockLoadDefaultModels.mockReset();
    mockLoadConfigModels.mockReset();
    mockGetAllCategories.mockReset();
    mockListSkillsByAccess.mockReset();
    mockGetListAgentsByAccess.mockReset();
    mockFindAccessibleResources.mockReset();
    mockResolveAllMcpConfigs.mockReset();
    mockUserCanUseMCPServers.mockReset();
    mockGetClassificationPoliciesConfig.mockReset();
    mockGetClassificationPolicy.mockReset();
    mockIsAllowedClassificationModel.mockReset();
    mockIsAllowedClassificationToolSet.mockReset();
    mockCheckAccess.mockReset();
    mockGetEffectiveModelAssignment.mockReset();
    mockGetModelAssignmentParameters.mockReset();

    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI, EModelEndpoint.openAI],
        },
        [EModelEndpoint.azureOpenAI]: {
          modelNames: ['gpt-5.4', 'gpt-4.1'],
        },
      },
    });
    mockLoadDefaultModels.mockResolvedValue({
      [EModelEndpoint.azureOpenAI]: ['gpt-5.4', 'gpt-4.1'],
      [EModelEndpoint.openAI]: ['gpt-4.1', 'gpt-4o'],
      [EModelEndpoint.assistants]: ['ignored-assistant-model'],
    });
    mockLoadConfigModels.mockResolvedValue({});
    mockGetAllCategories.mockResolvedValue([
      {
        value: 'general',
        label: 'General',
        description: 'General-purpose agents',
        isActive: true,
      },
    ]);
    mockListSkillsByAccess.mockResolvedValue({ skills: [], has_more: false, after: null });
    mockGetListAgentsByAccess.mockResolvedValue({
      data: [],
      pagination: { totalItems: 0 },
    });
    mockFindAccessibleResources.mockResolvedValue([]);
    mockResolveAllMcpConfigs.mockResolvedValue({});
    mockUserCanUseMCPServers.mockResolvedValue(false);
    mockGetClassificationPoliciesConfig.mockResolvedValue({ policies: {} });
    mockGetClassificationPolicy.mockReturnValue({
      enabled: true,
      allowedModels: {},
      allowedTools: [],
      allowActions: true,
    });
    mockIsAllowedClassificationModel.mockReturnValue(true);
    mockIsAllowedClassificationToolSet.mockReturnValue(true);
    mockCheckAccess.mockResolvedValue(true);
    mockGetModelAssignmentParameters.mockImplementation(({ assignment, model }) => ({
      model: model.model,
      ...(assignment.preset.reasoningEffort !== 'auto'
        ? { reasoning_effort: assignment.preset.reasoningEffort }
        : {}),
      ...(assignment.preset.verbosity !== 'auto' ? { verbosity: assignment.preset.verbosity } : {}),
    }));
  });

  const mockDoc = (value) => ({
    lean: jest.fn().mockResolvedValue(value),
  });

  test('falls back to the first valid activated provider/model when configured defaults are invalid', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: 'invalid-provider',
        builderModel: 'missing-model',
        runtimeProvider: EModelEndpoint.openAI,
        runtimeModel: 'missing-runtime-model',
        translationProvider: 'missing-provider',
        translationModel: 'missing-translation-model',
        showModelPickerToAdmins: false,
      }),
    );

    await expect(
      getResolvedAgentBuilderDefaults({
        req: { user: { id: 'user-1', role: SystemRoles.USER } },
      }),
    ).resolves.toEqual({
      builderProvider: EModelEndpoint.azureOpenAI,
      builderModel: 'gpt-5.4',
      runtimeProvider: EModelEndpoint.openAI,
      runtimeModel: 'gpt-4.1',
      translationProvider: EModelEndpoint.azureOpenAI,
      translationModel: 'gpt-5.4',
      showModelPickerToAdmins: false,
      builderProviderFallback: true,
      builderModelFallback: true,
      runtimeProviderFallback: false,
      runtimeModelFallback: true,
      translationProviderFallback: true,
      translationModelFallback: true,
    });
  });

  test('preserves configured defaults when provider availability cannot be resolved for the request', async () => {
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.openAI],
        },
      },
    });
    mockLoadDefaultModels.mockResolvedValue({});
    mockLoadConfigModels.mockResolvedValue({});
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.openAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.openAI,
        runtimeModel: 'gpt-4.1',
        translationProvider: EModelEndpoint.openAI,
        translationModel: 'gpt-5.4-mini',
        showModelPickerToAdmins: false,
      }),
    );

    await expect(
      getResolvedAgentBuilderDefaults({
        req: { user: { role: SystemRoles.USER } },
      }),
    ).resolves.toEqual({
      builderProvider: EModelEndpoint.openAI,
      builderModel: 'gpt-5.4',
      runtimeProvider: EModelEndpoint.openAI,
      runtimeModel: 'gpt-4.1',
      translationProvider: EModelEndpoint.openAI,
      translationModel: 'gpt-5.4-mini',
      showModelPickerToAdmins: false,
      builderProviderFallback: false,
      builderModelFallback: false,
      runtimeProviderFallback: false,
      runtimeModelFallback: false,
      translationProviderFallback: false,
      translationModelFallback: false,
    });
  });

  test('uses request-scoped app configuration when resolving builder defaults', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.openAI,
        builderModel: 'gpt-4.1',
        runtimeProvider: EModelEndpoint.openAI,
        runtimeModel: 'gpt-4o',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );

    await expect(
      getResolvedAgentBuilderDefaults({
        req: {
          config: {
            endpoints: {
              [EModelEndpoint.agents]: {
                allowedProviders: [EModelEndpoint.openAI],
              },
            },
          },
          user: {
            id: 'user-1',
            role: SystemRoles.USER,
            tenantId: 'tenant-1',
          },
        },
      }),
    ).resolves.toMatchObject({
      builderProvider: EModelEndpoint.openAI,
      builderModel: 'gpt-4.1',
      runtimeProvider: EModelEndpoint.openAI,
      runtimeModel: 'gpt-4o',
    });
    expect(mockGetAppConfig).not.toHaveBeenCalled();
  });

  test('keeps translation defaults disabled when admins have not configured them', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.openAI,
        runtimeModel: 'gpt-4.1',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );

    await expect(
      getResolvedAgentBuilderDefaults({
        req: { user: { id: 'user-1', role: SystemRoles.USER } },
      }),
    ).resolves.toEqual({
      builderProvider: EModelEndpoint.azureOpenAI,
      builderModel: 'gpt-5.4',
      runtimeProvider: EModelEndpoint.openAI,
      runtimeModel: 'gpt-4.1',
      translationProvider: '',
      translationModel: '',
      showModelPickerToAdmins: false,
      builderProviderFallback: false,
      builderModelFallback: false,
      runtimeProviderFallback: false,
      runtimeModelFallback: false,
      translationProviderFallback: false,
      translationModelFallback: false,
    });
  });

  test('resolves translation defaults through the request classification and tenant config', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: EModelEndpoint.openAI,
        translationModel: 'gpt-4o',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetClassificationPolicy.mockReturnValue({
      enabled: true,
      allowedModels: {
        [EModelEndpoint.azureOpenAI]: ['gpt-5.4'],
      },
      allowedTools: [],
      allowActions: false,
    });
    mockIsAllowedClassificationModel.mockImplementation(
      (_policy, provider, model, classification) =>
        classification !== DataClassification.protected_b ||
        (provider === EModelEndpoint.azureOpenAI && model === 'gpt-5.4'),
    );

    await expect(
      getResolvedAgentBuilderTranslationDefaults({
        req: {
          config: {
            endpoints: {
              [EModelEndpoint.agents]: {
                allowedProviders: [EModelEndpoint.azureOpenAI, EModelEndpoint.openAI],
              },
            },
          },
          user: {
            id: 'user-1',
            role: SystemRoles.USER,
            tenantId: 'tenant-1',
          },
        },
        classification: DataClassification.protected_b,
      }),
    ).resolves.toEqual({
      translationProvider: EModelEndpoint.azureOpenAI,
      translationModel: 'gpt-5.4',
      translationProviderFallback: true,
      translationModelFallback: true,
    });
    expect(mockGetAppConfig).not.toHaveBeenCalled();
    expect(mockGetClassificationPolicy).toHaveBeenCalledWith(
      expect.anything(),
      DataClassification.protected_b,
    );
  });

  test('keeps translation model discovery isolated across divergent request scopes', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'tenant-a-model',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'tenant-a-model',
        translationProvider: EModelEndpoint.azureOpenAI,
        translationModel: 'tenant-a-model',
        showModelPickerToAdmins: false,
      }),
    );
    mockLoadDefaultModels.mockImplementation(async (req) => {
      if (req.user.tenantId === 'tenant-a') {
        return {
          [EModelEndpoint.azureOpenAI]: ['tenant-a-model'],
          [EModelEndpoint.openAI]: ['cross-scope-model'],
        };
      }
      return {
        [EModelEndpoint.azureOpenAI]: ['cross-scope-model'],
        [EModelEndpoint.openAI]: ['tenant-b-model'],
      };
    });

    const tenantAConfig = {
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
        },
      },
    };
    const tenantBConfig = {
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.openAI],
        },
      },
    };

    const [tenantA, tenantB] = await Promise.all([
      getResolvedAgentBuilderTranslationDefaults({
        req: {
          config: tenantAConfig,
          user: { id: 'user-a', role: SystemRoles.USER, tenantId: 'tenant-a' },
        },
        classification: DataClassification.unclassified,
      }),
      getResolvedAgentBuilderTranslationDefaults({
        req: {
          config: tenantBConfig,
          user: { id: 'user-b', role: SystemRoles.USER, tenantId: 'tenant-b' },
        },
        classification: DataClassification.unclassified,
      }),
    ]);

    expect(tenantA).toMatchObject({
      translationProvider: EModelEndpoint.azureOpenAI,
      translationModel: 'tenant-a-model',
    });
    expect(tenantB).toMatchObject({
      translationProvider: EModelEndpoint.openAI,
      translationModel: 'tenant-b-model',
    });
    expect(mockLoadDefaultModels).toHaveBeenCalledWith(
      expect.objectContaining({ config: tenantAConfig }),
    );
    expect(mockLoadDefaultModels).toHaveBeenCalledWith(
      expect.objectContaining({ config: tenantBConfig }),
    );
    expect(mockGetAppConfig).not.toHaveBeenCalled();
  });

  test('rejects translation when no model is approved for the requested classification', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: EModelEndpoint.openAI,
        translationModel: 'gpt-4o',
        showModelPickerToAdmins: false,
      }),
    );
    mockIsAllowedClassificationModel.mockReturnValue(false);

    await expect(
      getResolvedAgentBuilderTranslationDefaults({
        req: {
          config: {
            endpoints: {
              [EModelEndpoint.agents]: {
                allowedProviders: [EModelEndpoint.azureOpenAI, EModelEndpoint.openAI],
              },
            },
          },
          user: { id: 'user-1', role: SystemRoles.USER },
        },
        classification: DataClassification.protected_b,
      }),
    ).rejects.toMatchObject({
      code: 'AGENT_BUILDER_MODEL_UNAVAILABLE_FOR_CLASSIFICATION',
      statusCode: 409,
    });
  });

  test('pins non-admin builder requests to the resolved builder defaults', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.openAI,
        runtimeModel: 'gpt-4.1',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: true,
      }),
    );

    const result = await resolveAgentBuilderRequestConfig({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      requestedProvider: EModelEndpoint.openAI,
      requestedModel: 'gpt-4o',
    });

    expect(result.provider).toBe(EModelEndpoint.azureOpenAI);
    expect(result.model).toBe('gpt-5.4');
    expect(result.overridden).toBe(false);
    expect(result.prompt).toContain('Treasury Board of Canada Secretariat');
  });

  test('uses the published model-policy assignment instead of legacy Anthropic defaults', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.anthropic,
        builderModel: 'claude-sonnet-4',
        runtimeProvider: EModelEndpoint.anthropic,
        runtimeModel: 'claude-sonnet-4',
        translationProvider: EModelEndpoint.anthropic,
        translationModel: 'claude-haiku-4',
        showModelPickerToAdmins: true,
      }),
    );
    const policyAssignments = {
      agent_builder_describe: {
        assignmentKey: 'agent_builder_describe',
        assignment: {
          modelId: 'azureOpenAI:gpt-5.1',
          preset: {
            reasoningEffort: 'auto',
            verbosity: 'auto',
            allowUserReasoningOverride: false,
            onUnavailable: 'fail_closed',
          },
        },
        model: {
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.1',
          capabilities: { classifications: ['unclassified', 'protected_b'] },
        },
      },
      work_default: {
        assignmentKey: 'work_default',
        assignment: {
          modelId: 'azureOpenAI:gpt-5.6-sol',
          preset: {
            reasoningEffort: 'medium',
            verbosity: 'high',
            allowUserReasoningOverride: false,
            onUnavailable: 'fail_closed',
          },
        },
        model: {
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.6-sol',
          capabilities: { classifications: ['unclassified'] },
        },
      },
      agent_builder_runtime: {
        assignmentKey: 'agent_builder_runtime',
        assignment: {
          modelId: 'azureOpenAI:gpt-5.6-luna',
          preset: {
            reasoningEffort: 'low',
            verbosity: 'medium',
            allowUserReasoningOverride: true,
            onUnavailable: 'fail_closed',
          },
        },
        model: {
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.6-luna',
          capabilities: { classifications: ['unclassified'] },
        },
      },
      agent_translation: {
        assignmentKey: 'agent_translation',
        assignment: {
          modelId: 'azureOpenAI:gpt-5.6-terra',
          preset: {
            reasoningEffort: 'low',
            verbosity: 'low',
            allowUserReasoningOverride: false,
            onUnavailable: 'fail_closed',
          },
        },
        model: {
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.6-terra',
          capabilities: { classifications: ['unclassified'] },
        },
      },
    };
    mockGetEffectiveModelAssignment.mockImplementation(({ assignmentKey }) =>
      Promise.resolve(policyAssignments[assignmentKey]),
    );

    const result = await resolveAgentBuilderRequestConfig({
      req: {
        body: { builder: true, dataClassification: DataClassification.unclassified },
        config: {
          config: { modelPolicy: { models: [] } },
          endpoints: {
            [EModelEndpoint.agents]: { allowedProviders: [EModelEndpoint.azureOpenAI] },
            [EModelEndpoint.azureOpenAI]: {
              modelNames: ['gpt-5.1', 'gpt-5.6-luna', 'gpt-5.6-sol', 'gpt-5.6-terra'],
            },
          },
        },
        user: { id: 'admin-1', role: SystemRoles.ADMIN },
      },
      requestedProvider: EModelEndpoint.anthropic,
      requestedModel: 'claude-sonnet-4',
    });

    expect(result).toEqual(
      expect.objectContaining({
        provider: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.1',
        overridden: false,
        modelParameters: { model: 'gpt-5.1' },
      }),
    );
    expect(result.defaults).toEqual(
      expect.objectContaining({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.1',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.6-luna',
        runtimeReasoningEffort: 'low',
        runtimeAllowUserReasoningOverride: true,
        showModelPickerToAdmins: false,
      }),
    );
  });

  test('ignores fallback models returned for disabled builder endpoints', async () => {
    const originalEndpoints = process.env.ENDPOINTS;
    process.env.ENDPOINTS = `${EModelEndpoint.agents},${EModelEndpoint.azureOpenAI}`;
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          capabilities: [],
        },
        [EModelEndpoint.azureOpenAI]: {
          modelNames: ['gpt-5.4'],
        },
      },
    });
    mockLoadDefaultModels.mockResolvedValue({
      [EModelEndpoint.openAI]: ['gpt-5.4'],
      [EModelEndpoint.azureOpenAI]: ['gpt-5.4'],
    });
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.openAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.openAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: EModelEndpoint.openAI,
        translationModel: 'gpt-5.4',
        showModelPickerToAdmins: false,
      }),
    );

    try {
      const result = await resolveAgentBuilderRequestConfig({
        req: {
          body: {
            builder: true,
            dataClassification: DataClassification.unclassified,
          },
          user: { id: 'user-1', role: SystemRoles.USER },
        },
        requestedProvider: EModelEndpoint.openAI,
        requestedModel: 'gpt-5.4',
      });

      expect(result.provider).toBe(EModelEndpoint.azureOpenAI);
      expect(result.model).toBe('gpt-5.4');
      expect(result.manifest.runtime_defaults).toEqual({
        provider: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.4',
      });
      expect(result.manifest.builder_models).toEqual([
        {
          provider: EModelEndpoint.azureOpenAI,
          models: ['gpt-5.4'],
        },
      ]);
    } finally {
      if (originalEndpoints === undefined) {
        delete process.env.ENDPOINTS;
      } else {
        process.env.ENDPOINTS = originalEndpoints;
      }
    }
  });

  test('allows admin overrides only when the picker is enabled and the requested pair is valid', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.openAI,
        runtimeModel: 'gpt-4.1',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: true,
      }),
    );

    const result = await resolveAgentBuilderRequestConfig({
      req: { user: { id: 'admin-1', role: SystemRoles.ADMIN } },
      requestedProvider: EModelEndpoint.openAI,
      requestedModel: 'gpt-4o',
    });

    expect(result.provider).toBe(EModelEndpoint.openAI);
    expect(result.model).toBe('gpt-4o');
    expect(result.overridden).toBe(true);
  });

  test('allows admin overrides when the request role is lowercase admin', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.openAI,
        runtimeModel: 'gpt-4.1',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: true,
      }),
    );

    const result = await resolveAgentBuilderRequestConfig({
      req: { user: { id: 'admin-1', role: 'admin' } },
      requestedProvider: EModelEndpoint.openAI,
      requestedModel: 'gpt-4o',
    });

    expect(result.provider).toBe(EModelEndpoint.openAI);
    expect(result.model).toBe('gpt-4o');
    expect(result.overridden).toBe(true);
  });

  test('uses a classification-compatible builder and runtime model for Protected B', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.openAI,
        builderModel: 'gpt-4o',
        runtimeProvider: EModelEndpoint.openAI,
        runtimeModel: 'gpt-4.1',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI, EModelEndpoint.openAI],
          capabilities: ['web_search'],
        },
      },
    });
    mockGetClassificationPolicy.mockReturnValue({
      enabled: true,
      allowedModels: {
        [EModelEndpoint.azureOpenAI]: ['gpt-5.4'],
      },
      allowedTools: ['web_search'],
      allowActions: false,
    });
    mockIsAllowedClassificationModel.mockImplementation(
      (_policy, provider, model, classification) =>
        classification !== DataClassification.protected_b ||
        (provider === EModelEndpoint.azureOpenAI && model === 'gpt-5.4'),
    );

    const result = await resolveAgentBuilderRequestConfig({
      req: {
        body: {
          builder: true,
          dataClassification: DataClassification.protected_b,
        },
        user: { id: 'user-1', role: SystemRoles.USER },
      },
      requestedProvider: EModelEndpoint.openAI,
      requestedModel: 'gpt-4o',
    });

    expect(result.provider).toBe(EModelEndpoint.azureOpenAI);
    expect(result.model).toBe('gpt-5.4');
    expect(result.manifest.runtime_defaults).toEqual({
      provider: EModelEndpoint.azureOpenAI,
      model: 'gpt-5.4',
    });
    expect(result.manifest.builder_models).toEqual([
      {
        provider: EModelEndpoint.azureOpenAI,
        models: ['gpt-5.4'],
      },
    ]);
    expect(result.prompt).toContain('"data_classification":"protected_b"');
    expect(result.prompt).not.toContain('"builder_models"');
  });

  test('bounds prompt catalogs and reports truncation instead of silently omitting resources', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
          capabilities: ['web_search'],
        },
      },
    });
    mockGetAllCategories.mockResolvedValue(
      Array.from({ length: 55 }, (_, index) => ({
        value: `category-${String(index).padStart(2, '0')}`,
        label: `Category ${index}`,
        description: 'A deliberately verbose but bounded category description.'.repeat(20),
        isActive: true,
      })),
    );

    const manifest = await buildAgentBuilderCapabilityManifest({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      classification: DataClassification.unclassified,
    });
    const prompt = buildGovernedAgentBuilderPrompt(manifest);

    expect(manifest.categories).toHaveLength(40);
    expect(manifest.catalog_status.categories).toEqual({
      available_count: 55,
      included_count: 40,
      truncated: true,
      count_is_exact: true,
    });
    expect(prompt.length).toBeLessThan(60_000);
    expect(prompt).toContain('"truncated":true');
    expect(prompt).toContain(
      '"handoff", "route", or "transfer" means a routed handoff to the next specialist',
    );
    expect(prompt).toContain(
      'Never substitute a chain relationship for an explicitly requested handoff.',
    );
    expect(prompt).toContain('call propose_agent_plan');
    expect(prompt).toContain('call request_agent_builder_clarification');
    expect(prompt).toContain('Never print clarification questions as prose');
    expect(prompt).toContain('Catalog selections are reference objects');
    expect(prompt).toContain('64-character contract limit');
    expect(prompt).toContain('Use only private, team, or organization');
    expect(prompt).toContain('Never use enabled as a skills mode');
    expect(prompt).toContain('Never print, fence, or explain the tool payload as JSON');
    expect(prompt).toContain('clarification round before proposing an editable first plan');
    expect(prompt).toContain('Do not add optional suggestions that the user did not request');
    expect(prompt).toMatch(
      /set web_search to true whenever the capability manifest makes it\s+available/,
    );

    const draft = agentDraftV1Schema.parse(AGENT_DRAFT_V1_EXAMPLE);
    const defaultResolution = resolveAgentDraftBundle({
      bundle: {
        schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
        data_classification: DataClassification.unclassified,
        root_draft_key: draft.draft_key,
        drafts: [draft],
        relationships: [],
      },
      manifest,
    });
    expect(defaultResolution.status).toBe('resolved');
    expect(defaultResolution.resolved.drafts[0].category).toBe('general');

    draft.catalog.category = { ref: 'category:not-in-prompt' };
    const resolution = resolveAgentDraftBundle({
      bundle: {
        schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
        data_classification: DataClassification.unclassified,
        root_draft_key: draft.draft_key,
        drafts: [draft],
        relationships: [],
      },
      manifest,
    });
    expect(resolution.status).toBe('blocked');
    expect(resolution.resolutions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'category',
          status: 'requires_catalog_search',
        }),
      ]),
    );

    draft.catalog.category = { ref: 'category:category-54', label: 'Category 54' };
    const bundle = {
      schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
      data_classification: DataClassification.unclassified,
      root_draft_key: draft.draft_key,
      drafts: [draft],
      relationships: [],
    };
    const { manifest: hydratedManifest, exactCatalogKeys } =
      await hydrateAgentBuilderManifestForBundle({
        req: { user: { id: 'user-1', role: SystemRoles.USER } },
        bundle,
        manifest,
      });
    const hydratedResolution = resolveAgentDraftBundle({
      bundle,
      manifest: hydratedManifest,
      exactCatalogKeys,
    });
    expect(hydratedManifest.categories).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          ref: 'category:category-54',
        }),
      ]),
    );
    expect(hydratedResolution.status).toBe('resolved');
    expect(hydratedResolution.resolved.drafts[0].category).toBe('category-54');

    draft.catalog.category = { ref: 'category:not-accessible', label: 'Unavailable category' };
    const unavailableBundle = {
      ...bundle,
      drafts: [draft],
    };
    const { manifest: unavailableManifest, exactCatalogKeys: unavailableExactCatalogKeys } =
      await hydrateAgentBuilderManifestForBundle({
        req: { user: { id: 'user-1', role: SystemRoles.USER } },
        bundle: unavailableBundle,
        manifest,
      });
    const unavailableResolution = resolveAgentDraftBundle({
      bundle: unavailableBundle,
      manifest: unavailableManifest,
      exactCatalogKeys: unavailableExactCatalogKeys,
    });
    expect(unavailableResolution.resolutions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'category',
          status: 'unresolved',
        }),
      ]),
    );
  });

  test('aligns the Describe example with Web Search availability', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
          capabilities: [],
        },
      },
    });

    const manifest = await buildAgentBuilderCapabilityManifest({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      classification: DataClassification.protected_b,
    });
    const prompt = buildGovernedAgentBuilderPrompt(manifest);

    expect(manifest.capabilities.web_search).toBe(false);
    expect(prompt).toContain('"data_classification":"protected_b"');
    expect(prompt).toContain('"web_search":false');
    expect(prompt).not.toContain('"web_search":true');
  });

  test('searches omitted skills through the same permission and policy filters', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
          capabilities: [AgentCapabilities.skills],
        },
      },
    });
    mockFindAccessibleResources.mockResolvedValue(['disabled-id', 'research-id']);
    mockListSkillsByAccess.mockResolvedValue({
      skills: [
        {
          _id: 'disabled-id',
          name: 'disabled-research',
          displayTitle: 'Disabled Research',
          disableModelInvocation: true,
          allowedTools: [],
          requiredCapabilities: [],
        },
        {
          _id: 'research-id',
          name: 'policy-research',
          displayTitle: 'Policy Research',
          description: 'Search authoritative policy evidence',
          disableModelInvocation: false,
          allowedTools: [],
          requiredCapabilities: [],
        },
      ],
      has_more: false,
      after: null,
    });

    const result = await searchAgentBuilderCatalog({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      classification: DataClassification.unclassified,
      kind: 'skill',
      query: 'research',
    });

    expect(mockListSkillsByAccess).toHaveBeenCalledWith(
      expect.objectContaining({
        accessibleIds: ['disabled-id', 'research-id'],
        search: 'research',
      }),
    );
    expect(result).toEqual({
      data_classification: DataClassification.unclassified,
      kind: 'skill',
      query: 'research',
      items: [
        expect.objectContaining({
          ref: 'skill:research-id',
          label: 'Policy Research',
        }),
      ],
      truncated: false,
    });
  });

  test('searches existing agents with classification and governance filters', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
          capabilities: [AgentCapabilities.subagents],
        },
      },
    });
    mockFindAccessibleResources.mockResolvedValue(['agent-document-id']);
    mockGetListAgentsByAccess.mockResolvedValue({
      data: [
        {
          id: 'research-agent',
          name_en: 'Evidence Researcher',
          description_en: 'Finds evidence',
        },
      ],
      pagination: { totalItems: 1 },
    });

    const result = await searchAgentBuilderCatalog({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      classification: DataClassification.protected_b,
      kind: 'subagent',
      query: 'evidence',
    });

    expect(mockGetListAgentsByAccess).toHaveBeenCalledWith(
      expect.objectContaining({
        accessibleIds: ['agent-document-id'],
        otherParams: expect.objectContaining({
          dataClassification: DataClassification.protected_b,
          'governance.status': { $nin: ['archived', 'disabled', 'deleted'] },
        }),
        page: 1,
      }),
    );
    expect(result.items).toEqual([
      expect.objectContaining({
        ref: 'agent:research-agent',
        data_classification: DataClassification.protected_b,
      }),
    ]);
  });

  test('does not expose upstream built-in tools through governed catalog search', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
          capabilities: [AgentCapabilities.tools],
        },
      },
    });

    const result = await searchAgentBuilderCatalog({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      classification: DataClassification.unclassified,
      kind: 'tool',
      query: 'calculator',
    });

    expect(result.items).toEqual([]);
    expect(result.truncated).toBe(false);
  });

  test('fails standalone manifest preflight when no builder model supports the classification', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    mockIsAllowedClassificationModel.mockReturnValue(false);

    await expect(
      buildAgentBuilderCapabilityManifest({
        req: { user: { id: 'user-1', role: SystemRoles.USER } },
        classification: DataClassification.protected_b,
      }),
    ).rejects.toMatchObject({
      code: 'AGENT_BUILDER_MODEL_UNAVAILABLE_FOR_CLASSIFICATION',
      statusCode: 409,
    });
  });

  test('continues skill pagination past ineligible rows and counts eligible skills exactly', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
          capabilities: [AgentCapabilities.skills],
        },
      },
    });
    mockFindAccessibleResources.mockResolvedValue(['disabled-id', 'eligible-id']);
    mockListSkillsByAccess
      .mockResolvedValueOnce({
        skills: [
          {
            _id: 'disabled-id',
            name: 'disabled',
            displayTitle: 'Disabled',
            disableModelInvocation: true,
            allowedTools: [],
            requiredCapabilities: [],
          },
        ],
        has_more: true,
        after: 'page-2',
      })
      .mockResolvedValueOnce({
        skills: [
          {
            _id: 'eligible-id',
            name: 'eligible',
            displayTitle: 'Eligible',
            disableModelInvocation: false,
            allowedTools: [],
            requiredCapabilities: [],
          },
        ],
        has_more: false,
        after: null,
      });

    const manifest = await buildAgentBuilderCapabilityManifest({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      classification: DataClassification.unclassified,
    });

    expect(mockListSkillsByAccess).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ cursor: null, limit: 100 }),
    );
    expect(mockListSkillsByAccess).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ cursor: 'page-2', limit: 100 }),
    );
    expect(manifest.skills).toEqual([
      expect.objectContaining({
        ref: 'skill:eligible-id',
        label: 'Eligible',
      }),
    ]);
    expect(manifest.catalog_status.skills).toEqual({
      available_count: 1,
      included_count: 1,
      truncated: false,
      count_is_exact: true,
    });
  });

  test('marks skill counts inexact and search-required when the scan safety cap is reached', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
          capabilities: [AgentCapabilities.skills],
        },
      },
    });
    mockFindAccessibleResources.mockResolvedValue(['disabled-id']);
    let page = 0;
    mockListSkillsByAccess.mockImplementation(async () => {
      page += 1;
      return {
        skills: [
          {
            _id: `disabled-${page}`,
            name: `disabled-${page}`,
            disableModelInvocation: true,
            allowedTools: [],
            requiredCapabilities: [],
          },
        ],
        has_more: true,
        after: `page-${page}`,
      };
    });

    const manifest = await buildAgentBuilderCapabilityManifest({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      classification: DataClassification.unclassified,
    });

    expect(mockListSkillsByAccess).toHaveBeenCalledTimes(10);
    expect(manifest.catalog_status.skills).toEqual({
      available_count: 0,
      included_count: 0,
      truncated: true,
      count_is_exact: false,
    });
  });

  test('resolves a custom-agent plan with 500 steps', async () => {
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
          capabilities: ['web_search'],
        },
      },
    });
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    const manifest = await buildAgentBuilderCapabilityManifest({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      classification: DataClassification.unclassified,
    });
    expect(manifest.constraints.max_recursion_limit).toBe(500);
    const draft = agentDraftV1Schema.parse(AGENT_DRAFT_V1_EXAMPLE);
    draft.direct.recursion_limit = 500;
    const result = resolveAgentDraftBundle({
      manifest,
      bundle: {
        schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
        data_classification: DataClassification.unclassified,
        root_draft_key: draft.draft_key,
        drafts: [draft],
        relationships: [],
      },
    });
    expect(result.issues).toEqual([]);
    expect(result.status).toBe('resolved');
    expect(result.resolved.drafts[0].recursion_limit).toBe(500);
  });

  test('resolves only governed refs and blocks unavailable direct capabilities', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
          capabilities: ['web_search'],
          maxRecursionLimit: 12,
        },
      },
    });
    const manifest = await buildAgentBuilderCapabilityManifest({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      classification: DataClassification.unclassified,
    });
    const draft = agentDraftV1Schema.parse(AGENT_DRAFT_V1_EXAMPLE);
    const bundle = {
      schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
      data_classification: DataClassification.unclassified,
      root_draft_key: draft.draft_key,
      drafts: [draft],
      relationships: [],
    };

    const resolved = resolveAgentDraftBundle({ bundle, manifest });
    expect(resolved.status).toBe('resolved');
    expect(resolved.resolved.root_draft_key).toBe('primary');
    expect(resolved.resolved.drafts[0].category).toBe('general');
    expect(resolved.resolved.drafts[0].model_parameters).toEqual({
      max_output_tokens: null,
      maxOutputTokens: null,
      max_tokens: null,
    });
    expect(manifest.capabilities.end_after_tools).toBe(false);
    expect(manifest.capabilities.hide_sequential_outputs).toBe(false);
    expect(manifest.constraints.max_recursion_limit).toBe(12);

    draft.direct.recursion_limit = 13;
    const recursionBlocked = resolveAgentDraftBundle({ bundle, manifest });
    expect(recursionBlocked.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'AGENT_BUILDER_RECURSION_LIMIT_EXCEEDED',
          path: 'drafts.0.direct.recursion_limit',
        }),
      ]),
    );
    draft.direct.recursion_limit = null;
    manifest.capabilities.web_search = false;
    const blocked = resolveAgentDraftBundle({ bundle, manifest });
    expect(blocked.status).toBe('blocked');
    expect(blocked.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'AGENT_BUILDER_CAPABILITY_UNAVAILABLE',
          path: 'drafts.0.direct.capabilities.web_search',
        }),
      ]),
    );
  });

  test('advertises advanced tool behavior only when the endpoint config enables it', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
          capabilities: [
            AgentCapabilities.end_after_tools,
            AgentCapabilities.hide_sequential_outputs,
          ],
        },
      },
    });

    const manifest = await buildAgentBuilderCapabilityManifest({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      classification: DataClassification.unclassified,
    });

    expect(manifest.capabilities.end_after_tools).toBe(true);
    expect(manifest.capabilities.hide_sequential_outputs).toBe(true);
  });

  test('keeps new action setup as post-create work instead of advertising another agent action', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
          capabilities: [AgentCapabilities.tools, AgentCapabilities.actions],
        },
      },
    });
    const manifest = await buildAgentBuilderCapabilityManifest({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      classification: DataClassification.unclassified,
    });

    expect(manifest.capabilities.actions).toBe(true);
    expect(manifest.tools).toEqual([]);

    const draft = agentDraftV1Schema.parse(AGENT_DRAFT_V1_EXAMPLE);
    draft.direct.capabilities.web_search = false;
    draft.post_create.action_setup_requests = [
      {
        name: 'Notify the program owner',
        setup_notes: 'Create and authenticate this action after saving the agent.',
      },
    ];
    const resolution = resolveAgentDraftBundle({
      bundle: {
        schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
        data_classification: DataClassification.unclassified,
        root_draft_key: draft.draft_key,
        drafts: [draft],
        relationships: [],
      },
      manifest,
    });

    expect(resolution.status).toBe('resolved');
    expect(resolution.resolutions).toEqual([]);
  });

  test('blocks drafted subagent relationships when the endpoint capability is disabled', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
          capabilities: [AgentCapabilities.web_search],
        },
      },
    });
    const manifest = await buildAgentBuilderCapabilityManifest({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      classification: DataClassification.unclassified,
    });
    expect(manifest.capabilities.subagents).toBe(false);

    const primary = agentDraftV1Schema.parse(AGENT_DRAFT_V1_EXAMPLE);
    const critic = agentDraftV1Schema.parse(AGENT_DRAFT_V1_EXAMPLE);
    critic.draft_key = 'critic';
    primary.transactional.relationship_intent = 'bundle';
    critic.transactional.relationship_intent = 'bundle';
    const blocked = resolveAgentDraftBundle({
      bundle: {
        schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
        data_classification: DataClassification.unclassified,
        root_draft_key: 'primary',
        drafts: [primary, critic],
        relationships: [
          {
            from: { kind: 'draft', ref: 'primary' },
            to: { kind: 'draft', ref: 'critic' },
            edge_type: 'subagent',
          },
        ],
      },
      manifest,
    });

    expect(blocked.status).toBe('blocked');
    expect(blocked.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'AGENT_BUILDER_RELATIONSHIP_CAPABILITY_UNAVAILABLE',
          path: 'relationships.0.edge_type',
        }),
      ]),
    );
  });

  test('does not treat structural subagent authoring as a classification tool', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
          capabilities: [AgentCapabilities.subagents],
        },
      },
    });
    mockIsAllowedClassificationToolSet.mockImplementation(
      (_policy, tools) => !tools.includes(AgentCapabilities.subagents),
    );

    const manifest = await buildAgentBuilderCapabilityManifest({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      classification: DataClassification.unclassified,
    });

    expect(manifest.capabilities.subagents).toBe(true);
    expect(manifest.constraints.graph_creation_supported).toBe(true);
  });

  test('blocks hidden MCP tool options when their endpoint capabilities are disabled', async () => {
    mockFindOne.mockReturnValue(
      mockDoc({
        builderProvider: EModelEndpoint.azureOpenAI,
        builderModel: 'gpt-5.4',
        runtimeProvider: EModelEndpoint.azureOpenAI,
        runtimeModel: 'gpt-5.4',
        translationProvider: '',
        translationModel: '',
        showModelPickerToAdmins: false,
      }),
    );
    mockGetAppConfig.mockResolvedValue({
      endpoints: {
        [EModelEndpoint.agents]: {
          allowedProviders: [EModelEndpoint.azureOpenAI],
          capabilities: [AgentCapabilities.tools],
        },
      },
    });
    mockUserCanUseMCPServers.mockResolvedValue(true);
    mockResolveAllMcpConfigs.mockResolvedValue({
      policy_server: {
        tools: 'lookup',
        description: 'Policy lookup',
      },
    });
    const manifest = await buildAgentBuilderCapabilityManifest({
      req: { user: { id: 'user-1', role: SystemRoles.USER } },
      classification: DataClassification.unclassified,
    });
    expect(manifest.capabilities.deferred_tools).toBe(false);
    expect(manifest.capabilities.programmatic_tools).toBe(false);

    const draft = agentDraftV1Schema.parse(AGENT_DRAFT_V1_EXAMPLE);
    draft.direct.capabilities.web_search = false;
    draft.catalog.mcp_tool_refs = [
      {
        server_ref: manifest.mcp_tools[0].server_ref,
        tool_ref: manifest.mcp_tools[0].tool_ref,
        options: {
          defer_loading: true,
          allowed_callers: ['code_execution'],
        },
      },
    ];
    const blocked = resolveAgentDraftBundle({
      bundle: {
        schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
        data_classification: DataClassification.unclassified,
        root_draft_key: 'primary',
        drafts: [draft],
        relationships: [],
      },
      manifest,
    });

    expect(blocked.status).toBe('blocked');
    expect(blocked.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'AGENT_BUILDER_TOOL_OPTION_CAPABILITY_UNAVAILABLE',
          path: 'drafts.0.catalog.mcp_tool_refs.0.options.defer_loading',
        }),
        expect.objectContaining({
          code: 'AGENT_BUILDER_TOOL_OPTION_CAPABILITY_UNAVAILABLE',
          path: 'drafts.0.catalog.mcp_tool_refs.0.options.allowed_callers',
        }),
      ]),
    );
  });

  test.each([
    {
      label: 'tool selector',
      serverRef: 'mcp-server:policy_server',
      toolRef: 'search:lookup policy',
    },
    {
      label: 'server selector',
      serverRef: 'search:policy server',
      toolRef: 'mcp:policy_server:lookup',
    },
  ])(
    'keeps a partial MCP $label repairable after exact hydration',
    async ({ serverRef, toolRef }) => {
      mockFindOne.mockReturnValue(
        mockDoc({
          builderProvider: EModelEndpoint.azureOpenAI,
          builderModel: 'gpt-5.4',
          runtimeProvider: EModelEndpoint.azureOpenAI,
          runtimeModel: 'gpt-5.4',
          translationProvider: '',
          translationModel: '',
          showModelPickerToAdmins: false,
        }),
      );
      mockGetAppConfig.mockResolvedValue({
        endpoints: {
          [EModelEndpoint.agents]: {
            allowedProviders: [EModelEndpoint.azureOpenAI],
            capabilities: [AgentCapabilities.tools],
          },
        },
      });
      mockUserCanUseMCPServers.mockResolvedValue(true);
      mockResolveAllMcpConfigs.mockResolvedValue({
        policy_server: {
          tools: 'lookup',
          description: 'Policy lookup',
        },
      });
      const manifest = await buildAgentBuilderCapabilityManifest({
        req: { user: { id: 'user-1', role: SystemRoles.USER } },
        classification: DataClassification.unclassified,
      });
      const draft = agentDraftV1Schema.parse(AGENT_DRAFT_V1_EXAMPLE);
      draft.catalog.mcp_tool_refs = [
        {
          server_ref: serverRef,
          tool_ref: toolRef,
        },
      ];

      const resolution = resolveAgentDraftBundle({
        bundle: {
          schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
          data_classification: DataClassification.unclassified,
          root_draft_key: 'primary',
          drafts: [draft],
          relationships: [],
        },
        manifest,
        exactCatalogKeys: new Set(['mcp_tools']),
      });

      expect(resolution.status).toBe('blocked');
      expect(resolution.resolutions).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            kind: 'mcp_tool',
            status: 'requires_catalog_search',
          }),
        ]),
      );
    },
  );
});
