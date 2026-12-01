import { FileSources, MAX_MODEL_CATALOGUE_ENTRIES } from 'librechat-data-provider';
import type {
  TAzureBaseSchema,
  ModelAssignment,
  DeploymentModelPolicyConfig,
} from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';
import { validateModelPolicyDraft } from './resolve';
import {
  buildDeploymentModelCatalogue,
  InvalidDeploymentModelPolicyConfigError,
} from './catalogue';

const createAssignment = (modelId: string): ModelAssignment => ({
  modelId,
  preset: {
    reasoningEffort: 'low',
    verbosity: 'low',
    allowUserReasoningOverride: false,
    onUnavailable: 'fail_closed',
  },
});

const createPolicyConfig = (): DeploymentModelPolicyConfig => {
  const terra = createAssignment('azureOpenAI:gpt-5.6-terra');
  const protectedB = createAssignment('azureOpenAI:gpt-5.1');
  return {
    models: [
      {
        id: terra.modelId,
        label: 'TBS Nova · Terra',
        provider: 'azure',
        endpoint: 'azureOpenAI',
        model: 'gpt-5.6-terra',
        capabilities: {
          classifications: ['unclassified'],
          reasoningEfforts: ['low', 'medium', 'high'],
          verbosityLevels: ['low', 'medium', 'high'],
          supportsTools: true,
          supportsVision: true,
          supportsCodeInterpreter: true,
          supportsWebSearch: true,
          supportsDeepResearch: true,
        },
      },
      {
        id: protectedB.modelId,
        label: 'GPT-5.1',
        provider: 'azure',
        endpoint: 'azureOpenAI',
        model: 'gpt-5.1',
        capabilities: {
          classifications: ['unclassified', 'protected_b'],
          reasoningEfforts: ['low', 'medium', 'high'],
          verbosityLevels: ['low', 'medium', 'high'],
          supportsTools: true,
          supportsVision: false,
          supportsCodeInterpreter: false,
          supportsWebSearch: false,
          supportsDeepResearch: false,
        },
      },
    ],
    fallbackAssignments: {
      chat_default: terra,
      work_default: terra,
      title_generation: protectedB,
      memory_agent: protectedB,
      protected_b_default_agent: protectedB,
      protected_b_source_analysis: protectedB,
      protected_b_knowledge_base: protectedB,
      deep_research: terra,
      agent_translation: terra,
      agent_builder_describe: terra,
      agent_builder_runtime: terra,
    },
  };
};

const createAppConfig = ({
  apiKey = 'resolved-secret',
  baseURL = 'https://models.internal.example',
  modelPolicy = createPolicyConfig(),
}: {
  apiKey?: string;
  baseURL?: string;
  modelPolicy?: DeploymentModelPolicyConfig;
} = {}): AppConfig => ({
  config: { modelPolicy },
  fileStrategy: FileSources.local,
  imageOutputType: 'png',
  endpoints: {
    azureOpenAI: {
      isValid: true,
      errors: [],
      modelNames: ['gpt-5.1', 'gpt-5.6-terra'],
      modelGroupMap: {
        'gpt-5.1': { group: 'protected-b' },
        'gpt-5.6-terra': { group: 'terra' },
      },
      groupMap: {
        'protected-b': {
          apiKey,
          baseURL,
          serverless: true,
          models: { 'gpt-5.1': true },
        },
        terra: {
          apiKey,
          baseURL,
          serverless: true,
          models: { 'gpt-5.6-terra': true },
        },
      },
    },
  },
});

describe('buildDeploymentModelCatalogue', () => {
  it.each(['managedIdentity', 'azureCli'] as const)(
    'allows keyless %s models in policy assignments',
    (authType) => {
      jest.replaceProperty(process, 'env', {
        ...process.env,
        NODE_ENV: authType === 'managedIdentity' ? 'production' : 'development',
      });
      const appConfig = createAppConfig();
      for (const group of Object.values(appConfig.endpoints!.azureOpenAI!.groupMap)) {
        if (!group) {
          throw new Error('Missing test model group');
        }
        delete group.apiKey;
        group.authType = authType;
        group.baseURL = 'https://example-test.services.ai.azure.com/openai/v1';
      }

      const result = buildDeploymentModelCatalogue(appConfig);

      expect(result.deploymentStatus).toEqual({
        state: 'ready',
        availableModels: 2,
        unavailableModels: 0,
        misconfiguredModels: 0,
      });
      expect(
        validateModelPolicyDraft(result.catalogue, {
          catalogueVersion: result.catalogue.catalogueVersion,
          assignments: createPolicyConfig().fallbackAssignments,
          billing: result.catalogue.models.map((model) => ({
            modelId: model.id,
            ptuBacked: model.model === 'gpt-5.1',
            pricing: { inputCadPerMillion: 1, outputCadPerMillion: 2 },
          })),
        }),
      ).toEqual(expect.objectContaining({ valid: true, issues: [] }));
    },
  );

  it('rejects Azure CLI authentication in production', () => {
    jest.replaceProperty(process, 'env', { ...process.env, NODE_ENV: 'production' });
    const appConfig = createAppConfig();
    for (const group of Object.values(appConfig.endpoints!.azureOpenAI!.groupMap)) {
      if (!group) {
        throw new Error('Missing test model group');
      }
      delete group.apiKey;
      group.authType = 'azureCli';
      group.baseURL = 'https://example-test.openai.azure.com/openai/v1';
    }

    expect(buildDeploymentModelCatalogue(appConfig).deploymentStatus.misconfiguredModels).toBe(2);
  });

  it.each([
    { endpoint: '', availableModels: 0 },
    { endpoint: 'https://example-test.openai.azure.com/openai/v1', availableModels: 2 },
  ])('resolves identity endpoint placeholders: %j', ({ endpoint, availableModels }) => {
    jest.replaceProperty(process, 'env', {
      ...process.env,
      MODEL_POLICY_TEST_IDENTITY_ENDPOINT: endpoint,
    });
    const appConfig = createAppConfig({ baseURL: '${MODEL_POLICY_TEST_IDENTITY_ENDPOINT}' });
    for (const group of Object.values(appConfig.endpoints!.azureOpenAI!.groupMap)) {
      if (!group) {
        throw new Error('Missing test model group');
      }
      delete group.apiKey;
      group.authType = 'managedIdentity';
    }

    const result = buildDeploymentModelCatalogue(appConfig);

    expect(result.deploymentStatus.availableModels).toBe(availableModels);
    expect(result.deploymentStatus.misconfiguredModels).toBe(2 - availableModels);
    expect(JSON.stringify(result)).not.toContain('MODEL_POLICY_TEST_IDENTITY_ENDPOINT');
    expect(JSON.stringify(result)).not.toContain('example-test.openai.azure.com');
  });

  it.each<Partial<TAzureBaseSchema>>([
    { authType: undefined },
    { authType: 'apiKey' },
    { apiKey: 'retained-secret' },
    { serverless: false },
    { assistants: true },
    { baseURL: '' },
    { baseURL: 'https://models.internal.example/openai/v1' },
    { baseURL: 'https://example-test.services.ai.azure.com/api/projects/test' },
  ])('keeps invalid authentication configuration misconfigured: %j', (overrides) => {
    const appConfig = createAppConfig();
    const group = appConfig.endpoints!.azureOpenAI!.groupMap.terra!;
    Object.assign(group, {
      apiKey: undefined,
      authType: 'managedIdentity',
      baseURL: 'https://example-test.services.ai.azure.com/openai/v1',
      ...overrides,
    });

    const result = buildDeploymentModelCatalogue(appConfig);

    expect(result.catalogue.models).toContainEqual(
      expect.objectContaining({
        id: 'azureOpenAI:gpt-5.6-terra',
        availability: 'misconfigured',
        availabilityReasonCode: 'deployment_configuration_unresolved',
      }),
    );
    expect(JSON.stringify(result)).not.toContain('retained-secret');
  });

  it('returns a deterministic sanitized catalogue without deployment secrets', () => {
    const now = new Date('2026-08-07T12:00:00.000Z');
    const first = buildDeploymentModelCatalogue(createAppConfig(), now);
    const second = buildDeploymentModelCatalogue(createAppConfig(), now);
    const serialized = JSON.stringify(first);

    expect(first).toEqual(second);
    expect(first.deploymentStatus).toEqual({
      state: 'ready',
      availableModels: 2,
      unavailableModels: 0,
      misconfiguredModels: 0,
    });
    expect(first.catalogue.catalogueVersion).toMatch(/^[a-f0-9]{64}$/);
    expect(serialized).not.toContain('resolved-secret');
    expect(serialized).not.toContain('models.internal.example');
    expect(serialized).not.toContain('groupMap');
  });

  it('automatically includes Azure models discovered from YAML configuration', () => {
    const appConfig = createAppConfig();
    appConfig.endpoints!.azureOpenAI!.modelNames.push('gpt-5.4');
    appConfig.endpoints!.azureOpenAI!.modelGroupMap['gpt-5.4'] = { group: 'gpt-5.4' };
    appConfig.endpoints!.azureOpenAI!.groupMap['gpt-5.4'] = {
      apiKey: 'resolved-secret',
      baseURL: 'https://models.internal.example',
      serverless: true,
      models: { 'gpt-5.4': true },
    };

    const result = buildDeploymentModelCatalogue(appConfig);

    expect(result.deploymentStatus).toEqual({
      state: 'ready',
      availableModels: 3,
      unavailableModels: 0,
      misconfiguredModels: 0,
    });
    expect(result.catalogue.models).toContainEqual({
      id: 'azureOpenAI:gpt-5.4',
      label: 'gpt-5.4',
      provider: 'azure',
      endpoint: 'azureOpenAI',
      model: 'gpt-5.4',
      availability: 'available',
      capabilities: {
        classifications: ['unclassified'],
        reasoningEfforts: [],
        verbosityLevels: [],
        supportsTools: false,
        supportsVision: false,
        supportsCodeInterpreter: false,
        supportsWebSearch: false,
        supportsDeepResearch: false,
      },
    });
  });

  it('keeps explicit model-policy metadata for models also discovered from YAML', () => {
    const result = buildDeploymentModelCatalogue(createAppConfig());

    expect(result.catalogue.models.filter((model) => model.model === 'gpt-5.6-terra')).toEqual([
      expect.objectContaining({
        id: 'azureOpenAI:gpt-5.6-terra',
        label: 'TBS Nova · Terra',
        capabilities: expect.objectContaining({ supportsDeepResearch: true }),
      }),
    ]);
  });

  it('rejects an automatically discovered catalogue beyond the contract limit', () => {
    const appConfig = createAppConfig();
    appConfig.endpoints!.azureOpenAI!.modelNames = Array.from(
      { length: MAX_MODEL_CATALOGUE_ENTRIES + 1 },
      (_, index) => `model-${index}`,
    );

    expect(() => buildDeploymentModelCatalogue(appConfig)).toThrow(
      InvalidDeploymentModelPolicyConfigError,
    );
  });

  it.each(['   ', ' gpt-5.4 ', 'm'.repeat(121)])(
    'rejects a discovered Azure model that violates the catalogue contract: %j',
    (model) => {
      const appConfig = createAppConfig();
      appConfig.endpoints!.azureOpenAI!.modelNames.push(model);

      expect(() => buildDeploymentModelCatalogue(appConfig)).toThrow(
        InvalidDeploymentModelPolicyConfigError,
      );
    },
  );

  it('marks unresolved environment configuration as degraded without echoing it', () => {
    const environmentVariable = 'MODEL_POLICY_TEST_UNRESOLVED_API_KEY';
    const previousValue = process.env[environmentVariable];
    delete process.env[environmentVariable];

    const result = buildDeploymentModelCatalogue(
      createAppConfig({ apiKey: `\${${environmentVariable}}` }),
    );

    if (previousValue !== undefined) {
      process.env[environmentVariable] = previousValue;
    }

    expect(result.deploymentStatus).toEqual({
      state: 'degraded',
      availableModels: 0,
      unavailableModels: 0,
      misconfiguredModels: 2,
    });
    expect(result.catalogue.models).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          availability: 'misconfigured',
          availabilityReasonCode: 'deployment_configuration_unresolved',
        }),
      ]),
    );
    expect(JSON.stringify(result)).not.toContain(environmentVariable);
  });

  it('treats a populated environment placeholder as resolved without exposing its value', () => {
    const environmentVariable = 'MODEL_POLICY_TEST_RESOLVED_API_KEY';
    const previousValue = process.env[environmentVariable];
    process.env[environmentVariable] = 'deployment-secret';

    const result = buildDeploymentModelCatalogue(
      createAppConfig({ apiKey: `\${${environmentVariable}}` }),
    );

    if (previousValue === undefined) {
      delete process.env[environmentVariable];
    } else {
      process.env[environmentVariable] = previousValue;
    }

    expect(result.deploymentStatus).toEqual({
      state: 'ready',
      availableModels: 2,
      unavailableModels: 0,
      misconfiguredModels: 0,
    });
    expect(JSON.stringify(result)).not.toContain(environmentVariable);
    expect(JSON.stringify(result)).not.toContain('deployment-secret');
  });

  it('marks an approved model unavailable when it is absent from the deployment', () => {
    const appConfig = createAppConfig();
    appConfig.endpoints!.azureOpenAI!.modelNames = ['gpt-5.1'];

    const result = buildDeploymentModelCatalogue(appConfig);

    expect(result.catalogue.models).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: 'azureOpenAI:gpt-5.6-terra',
          availability: 'unavailable',
          availabilityReasonCode: 'model_not_deployed',
        }),
      ]),
    );
  });

  it('fails explicitly when the deployment policy section is missing', () => {
    const appConfig = createAppConfig();
    appConfig.config.modelPolicy = undefined;

    expect(() => buildDeploymentModelCatalogue(appConfig)).toThrow(
      InvalidDeploymentModelPolicyConfigError,
    );
  });
});
