jest.mock('~/server/services/CommandCenter/settings', () => ({
  getCommandCenterSettings: jest.fn(async () => ({ enabled: true })),
}));
const express = require('express');
const request = require('supertest');
const { CacheKeys } = require('librechat-data-provider');

const mockCacheGet = jest.fn();
const mockCacheSet = jest.fn();
const mockGetAppConfig = jest.fn();
const mockGetStandardConversationRetentionDays = jest.fn();
const mockGetResolvedAgentBuilderDefaults = jest.fn();
const mockGetProjectByName = jest.fn();
const mockGetBalanceConfig = jest.fn();
const mockGetClassificationPoliciesConfig = jest.fn();
const mockGetClassificationPolicy = jest.fn();
const mockApplyInteractionModeModelPolicy = jest.fn();
const mockApplyAgentBuilderTranslationModelPolicy = jest.fn();

jest.mock('@librechat/api', () => ({
  getGuardrailReportEmail: jest.requireActual('@librechat/api').getGuardrailReportEmail,
  isEnabled: jest.fn((value) => value === true || value === 'true'),
  getBalanceConfig: (...args) => mockGetBalanceConfig(...args),
  getCloudFrontConfig: jest.fn(() => null),
  resolveBuildInfo: jest.fn(() => ({})),
  sanitizeModelSpecs: jest.fn((specs) => specs),
}));

jest.mock('~/cache', () => ({
  getLogStores: jest.fn(() => ({
    get: (...args) => mockCacheGet(...args),
    set: (...args) => mockCacheSet(...args),
  })),
}));

jest.mock('~/server/services/Config/ldap', () => ({
  getLdapConfig: jest.fn(() => null),
}));

jest.mock('~/server/services/Config/app', () => ({
  getAppConfig: (...args) => mockGetAppConfig(...args),
}));

jest.mock('~/server/services/RetentionPolicyService', () => ({
  getStandardConversationRetentionDays: (...args) =>
    mockGetStandardConversationRetentionDays(...args),
}));

jest.mock('~/server/services/AgentBuilderConfigService', () => ({
  getResolvedAgentBuilderDefaults: (...args) => mockGetResolvedAgentBuilderDefaults(...args),
}));

jest.mock('~/server/services/ModelPolicyService', () => ({
  applyInteractionModeModelPolicy: (...args) => mockApplyInteractionModeModelPolicy(...args),
  applyAgentBuilderTranslationModelPolicy: (...args) =>
    mockApplyAgentBuilderTranslationModelPolicy(...args),
  getModelVisionConfig: async () => undefined,
}));

jest.mock('~/models/Project', () => ({
  getProjectByName: (...args) => mockGetProjectByName(...args),
}));

jest.mock('~/server/services/ProtectedBService', () => ({
  getClassificationPoliciesConfig: (...args) => mockGetClassificationPoliciesConfig(...args),
  getClassificationPolicy: (...args) => mockGetClassificationPolicy(...args),
}));

jest.mock('~/server/middleware/roles/capabilities', () => ({
  hasCapability: jest.fn(),
}));

jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  logger: {
    error: jest.fn(),
  },
}));

const configRoute = require('../config');

describe('GET /api/config agentBuilder caching', () => {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, _res, next) => {
    req.user = { id: 'user-1', role: 'USER' };
    next();
  });
  app.use('/api/config', configRoute);

  beforeEach(() => {
    mockCacheGet.mockReset();
    mockCacheSet.mockReset();
    mockGetAppConfig.mockReset();
    mockGetStandardConversationRetentionDays.mockReset();
    mockGetResolvedAgentBuilderDefaults.mockReset();
    mockGetProjectByName.mockReset();
    mockGetBalanceConfig.mockReset();
    mockGetClassificationPoliciesConfig.mockReset();
    mockGetClassificationPolicy.mockReset();
    mockApplyInteractionModeModelPolicy.mockReset();
    mockApplyAgentBuilderTranslationModelPolicy.mockReset();

    mockGetAppConfig.mockResolvedValue({
      interfaceConfig: {},
      modelSpecs: undefined,
      registration: {},
    });
    mockApplyInteractionModeModelPolicy.mockImplementation(async ({ appConfig }) => appConfig);
    mockApplyAgentBuilderTranslationModelPolicy.mockImplementation(
      async ({ agentBuilder }) => agentBuilder,
    );
    mockGetBalanceConfig.mockReturnValue(undefined);
    mockGetClassificationPoliciesConfig.mockResolvedValue({
      policies: {
        protected_b: {
          enabled: false,
        },
      },
    });
    mockGetClassificationPolicy.mockReturnValue({
      enabled: false,
      allowedModels: [],
      allowedTools: [],
      allowActions: false,
      defaultAgentId: '',
    });
    mockGetStandardConversationRetentionDays.mockResolvedValue(90);
    mockGetProjectByName.mockResolvedValue({
      _id: { toString: () => 'project-1' },
    });
  });

  it('includes agentBuilder in the authenticated startup payload', async () => {
    mockGetResolvedAgentBuilderDefaults.mockResolvedValue({
      builderProvider: 'openAI',
      builderModel: 'gpt-4.1',
      runtimeProvider: 'openAI',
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

    const response = await request(app).get('/api/config');

    expect(require('@librechat/data-schemas').logger.error).not.toHaveBeenCalled();
    expect(response.statusCode).toBe(200);
    expect(response.body.agentBuilder).toEqual({
      builderProvider: 'openAI',
      builderModel: 'gpt-4.1',
      runtimeProvider: 'openAI',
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
    expect(mockCacheSet).not.toHaveBeenCalled();
    expect(mockGetProjectByName).toHaveBeenCalled();
    expect(mockGetAppConfig).toHaveBeenCalled();
    expect(mockGetStandardConversationRetentionDays).toHaveBeenCalled();
  });

  it('does not write agentBuilder into the startup cache', async () => {
    mockGetResolvedAgentBuilderDefaults.mockResolvedValue({
      builderProvider: 'azureOpenAI',
      builderModel: 'gpt-5.4',
      runtimeProvider: 'openAI',
      runtimeModel: 'gpt-4.1',
      translationProvider: 'openAI',
      translationModel: 'gpt-4o-mini',
      showModelPickerToAdmins: true,
      builderProviderFallback: false,
      builderModelFallback: false,
      runtimeProviderFallback: false,
      runtimeModelFallback: false,
      translationProviderFallback: false,
      translationModelFallback: false,
    });

    const response = await request(app).get('/api/config');

    expect(response.statusCode).toBe(200);
    expect(response.body.agentBuilder).toEqual({
      builderProvider: 'azureOpenAI',
      builderModel: 'gpt-5.4',
      runtimeProvider: 'openAI',
      runtimeModel: 'gpt-4.1',
      translationProvider: 'openAI',
      translationModel: 'gpt-4o-mini',
      showModelPickerToAdmins: true,
      builderProviderFallback: false,
      builderModelFallback: false,
      runtimeProviderFallback: false,
      runtimeModelFallback: false,
      translationProviderFallback: false,
      translationModelFallback: false,
    });
    expect(mockCacheGet).not.toHaveBeenCalledWith(CacheKeys.STARTUP_CONFIG);
    expect(mockCacheSet).not.toHaveBeenCalled();
  });
});
