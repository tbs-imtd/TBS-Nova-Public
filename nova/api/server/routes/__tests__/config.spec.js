const mockGetCommandCenterSettings = jest.fn(() => ({ enabled: true }));
jest.mock('~/server/services/CommandCenter/settings', () => ({
  getCommandCenterSettings: (...args) => mockGetCommandCenterSettings(...args),
}));

jest.mock('~/cache/getLogStores');

const mockGetAppConfig = jest.fn();
const mockApplyInteractionModeModelPolicy = jest.fn(async ({ appConfig }) => appConfig);
const mockApplyAgentBuilderTranslationModelPolicy = jest.fn(
  async ({ agentBuilder }) => agentBuilder,
);
const mockGetModelVisionConfig = jest.fn();
jest.mock('~/server/services/Config/app', () => ({
  getAppConfig: (...args) => mockGetAppConfig(...args),
}));

jest.mock('~/server/services/ModelPolicyService', () => ({
  applyInteractionModeModelPolicy: (...args) => mockApplyInteractionModeModelPolicy(...args),
  applyAgentBuilderTranslationModelPolicy: (...args) =>
    mockApplyAgentBuilderTranslationModelPolicy(...args),
  getModelVisionConfig: (...args) => mockGetModelVisionConfig(...args),
}));

jest.mock('~/server/services/Config/ldap', () => ({
  getLdapConfig: jest.fn(() => null),
}));

const mockHasCapability = jest.fn();
jest.mock('~/server/middleware/roles/capabilities', () => ({
  hasCapability: (...args) => mockHasCapability(...args),
}));

const mockGetStandardConversationRetentionDays = jest.fn(() => 90);
jest.mock('~/server/services/RetentionPolicyService', () => ({
  getStandardConversationRetentionDays: (...args) =>
    mockGetStandardConversationRetentionDays(...args),
}));

const mockGetClassificationPoliciesConfig = jest.fn(() => ({
  policies: [],
}));
const mockGetClassificationPolicy = jest.fn(() => ({
  enabled: false,
  allowedModels: [],
  allowedTools: [],
  allowActions: false,
  defaultAgentId: null,
}));
jest.mock('~/server/services/ProtectedBService', () => ({
  getClassificationPoliciesConfig: (...args) => mockGetClassificationPoliciesConfig(...args),
  getClassificationPolicy: (...args) => mockGetClassificationPolicy(...args),
}));

const mockGetProjectByName = jest.fn(() => null);
jest.mock('~/models/Project', () => ({
  getProjectByName: (...args) => mockGetProjectByName(...args),
}));

const mockGetResolvedAgentBuilderDefaults = jest.fn(() => undefined);
jest.mock('~/server/services/AgentBuilderConfigService', () => ({
  getResolvedAgentBuilderDefaults: (...args) => mockGetResolvedAgentBuilderDefaults(...args),
}));

const mockGetTenantId = jest.fn(() => undefined);
jest.mock('@librechat/data-schemas', () => ({
  ...jest.requireActual('@librechat/data-schemas'),
  getTenantId: (...args) => mockGetTenantId(...args),
}));

const mockGetCloudFrontConfig = jest.fn(() => null);
const mockResolveBuildInfo = jest.fn(() => ({
  commit: null,
  commitShort: null,
  branch: null,
  buildDate: null,
}));
jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  getCloudFrontConfig: (...args) => mockGetCloudFrontConfig(...args),
  resolveBuildInfo: (...args) => mockResolveBuildInfo(...args),
}));

const request = require('supertest');
const express = require('express');
const configRoute = require('../config');

function createApp(user) {
  const app = express();
  app.disable('x-powered-by');
  if (user) {
    app.use((req, _res, next) => {
      req.user = user;
      next();
    });
  }
  app.use('/api/config', configRoute);
  return app;
}

const baseAppConfig = {
  registration: { socialLogins: ['google', 'github'] },
  interfaceConfig: {
    privacyPolicy: { externalUrl: 'https://example.com/privacy' },
    termsOfService: { externalUrl: 'https://example.com/tos' },
    modelSelect: true,
  },
  turnstileConfig: { siteKey: 'test-key' },
  modelSpecs: { list: [{ name: 'test-spec' }] },
  webSearch: { searchProvider: 'tavily' },
};

const mockUser = {
  id: 'user123',
  role: 'USER',
  tenantId: undefined,
};

afterEach(() => {
  jest.resetAllMocks();
  mockGetCommandCenterSettings.mockReturnValue({ enabled: true });
  mockApplyInteractionModeModelPolicy.mockImplementation(async ({ appConfig }) => appConfig);
  mockApplyAgentBuilderTranslationModelPolicy.mockImplementation(
    async ({ agentBuilder }) => agentBuilder,
  );
  mockGetStandardConversationRetentionDays.mockReturnValue(90);
  mockGetClassificationPoliciesConfig.mockReturnValue({ policies: [] });
  mockGetClassificationPolicy.mockReturnValue({
    enabled: false,
    allowedModels: [],
    allowedTools: [],
    allowActions: false,
    defaultAgentId: null,
  });
  mockGetProjectByName.mockReturnValue(null);
  mockGetResolvedAgentBuilderDefaults.mockReturnValue(undefined);
  mockResolveBuildInfo.mockReturnValue({
    commit: null,
    commitShort: null,
    branch: null,
    buildDate: null,
  });
  delete process.env.APP_TITLE;
  delete process.env.CHECK_BALANCE;
  delete process.env.START_BALANCE;
  delete process.env.CONVERSATION_IMPORT_MAX_FILE_SIZE_BYTES;
  delete process.env.ALLOW_REGISTRATION;
  delete process.env.ALLOW_SOCIAL_LOGIN;
  delete process.env.ALLOW_PASSWORD_RESET;
  delete process.env.DOMAIN_SERVER;
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.OPENID_CLIENT_ID;
  delete process.env.OPENID_CLIENT_SECRET;
  delete process.env.OPENID_ISSUER;
  delete process.env.OPENID_SESSION_SECRET;
  delete process.env.GITHUB_CLIENT_ID;
  delete process.env.GITHUB_CLIENT_SECRET;
  delete process.env.DISCORD_CLIENT_ID;
  delete process.env.DISCORD_CLIENT_SECRET;
  delete process.env.SAML_ENTRY_POINT;
  delete process.env.SAML_ISSUER;
  delete process.env.SAML_CERT;
  delete process.env.SAML_SESSION_SECRET;
  delete process.env.ALLOW_ACCOUNT_DELETION;
  delete process.env.ANALYTICS_GTM_ID;
  delete process.env.CUSTOM_FOOTER;
  delete process.env.HELP_AND_FAQ_URL;
  delete process.env.NOVA_ADMIN_URL;
  delete process.env.GUARDRAIL_REPORT_EMAIL;
});

describe('GET /api/config', () => {
  describe('unauthenticated (no req.user)', () => {
    it('should call getAppConfig with baseOnly when no tenant context', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockGetTenantId.mockReturnValue(undefined);
      const app = createApp(null);

      await request(app).get('/api/config');

      expect(mockGetAppConfig).toHaveBeenCalledWith({ baseOnly: true });
    });

    it('should call getAppConfig with tenantId when tenant context is present', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockGetTenantId.mockReturnValue('tenant-abc');
      const app = createApp(null);

      await request(app).get('/api/config');

      expect(mockGetAppConfig).toHaveBeenCalledWith({ tenantId: 'tenant-abc' });
    });

    it('should map tenant-scoped config fields in unauthenticated response', async () => {
      const tenantConfig = {
        ...baseAppConfig,
        registration: { socialLogins: ['saml'] },
        turnstileConfig: { siteKey: 'tenant-key' },
      };
      mockGetAppConfig.mockResolvedValue(tenantConfig);
      mockGetTenantId.mockReturnValue('tenant-abc');
      const app = createApp(null);

      const response = await request(app).get('/api/config');

      expect(response.statusCode).toBe(200);
      expect(response.body.socialLogins).toEqual(['saml']);
      expect(response.body.turnstile).toEqual({ siteKey: 'tenant-key' });
      expect(response.body).not.toHaveProperty('modelSpecs');
    });

    it('should return minimal payload without authenticated-only fields', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      const app = createApp(null);

      const response = await request(app).get('/api/config');

      expect(response.statusCode).toBe(200);
      expect(response.body).not.toHaveProperty('modelSpecs');
      expect(response.body).not.toHaveProperty('balance');
      expect(response.body).not.toHaveProperty('webSearch');
      expect(response.body).not.toHaveProperty('bundlerURL');
      expect(response.body).not.toHaveProperty('staticBundlerURL');
      expect(response.body).not.toHaveProperty('sharePointFilePickerEnabled');
      expect(response.body).not.toHaveProperty('sharePointBaseUrl');
      expect(response.body).not.toHaveProperty('sharePointPickerGraphScope');
      expect(response.body).not.toHaveProperty('sharePointPickerSharePointScope');
      expect(response.body).not.toHaveProperty('conversationImportMaxFileSize');
      expect(response.body).not.toHaveProperty('guardrailReportEmail');
    });

    it('should strip authenticated-only informational fields from unauthenticated response (#12688)', async () => {
      process.env.ANALYTICS_GTM_ID = 'GTM-XYZ';
      process.env.CUSTOM_FOOTER = 'internal footer text';
      process.env.HELP_AND_FAQ_URL = 'https://internal.example.com/faq';
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      const app = createApp(null);

      const response = await request(app).get('/api/config');

      expect(response.statusCode).toBe(200);
      expect(response.body).not.toHaveProperty('showBirthdayIcon');
      expect(response.body).not.toHaveProperty('helpAndFaqURL');
      expect(response.body).not.toHaveProperty('sharedLinksEnabled');
      expect(response.body).not.toHaveProperty('publicSharedLinksEnabled');
      expect(response.body).not.toHaveProperty('analyticsGtmId');
      expect(response.body).not.toHaveProperty('openidReuseTokens');
      expect(response.body).not.toHaveProperty('allowAccountDeletion');
      expect(response.body).not.toHaveProperty('customFooter');
    });

    it('should include public share fields while excluding authenticated-only fields', async () => {
      process.env.ANALYTICS_GTM_ID = 'GTM-XYZ';
      process.env.CUSTOM_FOOTER = 'public footer text';
      process.env.HELP_AND_FAQ_URL = 'https://internal.example.com/faq';
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      const app = createApp(null);

      const response = await request(app).get('/api/config?context=share');

      expect(response.statusCode).toBe(200);
      expect(response.body.analyticsGtmId).toBe('GTM-XYZ');
      expect(response.body.customFooter).toBe('public footer text');
      expect(response.body).not.toHaveProperty('bundlerURL');
      expect(response.body).not.toHaveProperty('staticBundlerURL');
      expect(response.body).not.toHaveProperty('helpAndFaqURL');
      expect(response.body).not.toHaveProperty('allowAccountDeletion');
    });

    it('should not expose Protected B settings before login or in share context', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockGetClassificationPoliciesConfig.mockReturnValue({
        policies: {},
        cabinetConfidenceCaveatEnabled: true,
      });
      const app = createApp(null);

      for (const path of ['/api/config', '/api/config?context=share']) {
        const response = await request(app).get(path);

        expect(response.statusCode).toBe(200);
        expect(response.body).not.toHaveProperty('protectedB');
        expect(JSON.stringify(response.body)).not.toContain('cabinetConfidenceCaveatEnabled');
      }
    });

    it('should include socialLogins and turnstile from base config', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      const app = createApp(null);

      const response = await request(app).get('/api/config');

      expect(response.body.socialLogins).toEqual(['google', 'github']);
      expect(response.body.turnstile).toEqual({ siteKey: 'test-key' });
    });

    it('should include only privacyPolicy and termsOfService from interface config', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      const app = createApp(null);

      const response = await request(app).get('/api/config');

      expect(response.body.interface).toEqual({
        privacyPolicy: { externalUrl: 'https://example.com/privacy' },
        termsOfService: { externalUrl: 'https://example.com/tos' },
      });
      expect(response.body.interface).not.toHaveProperty('modelSelect');
    });

    it('should not include interface if no privacyPolicy or termsOfService', async () => {
      mockGetAppConfig.mockResolvedValue({
        ...baseAppConfig,
        interfaceConfig: { modelSelect: true },
      });
      const app = createApp(null);

      const response = await request(app).get('/api/config');

      expect(response.body).not.toHaveProperty('interface');
    });

    it('should include shared env var fields', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      process.env.APP_TITLE = 'Test App';
      const app = createApp(null);

      const response = await request(app).get('/api/config');

      expect(response.body.appTitle).toBe('Test App');
      expect(response.body).toHaveProperty('emailLoginEnabled');
      expect(response.body).toHaveProperty('serverDomain');
    });

    it('should omit CloudFront cookie refresh from unauthenticated response (#12688)', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockGetCloudFrontConfig.mockReturnValue({
        domain: 'https://cdn.example.com',
        imageSigning: 'cookies',
        cookieDomain: '.example.com',
        privateKey: 'test-private-key',
        keyPairId: 'K123ABC',
      });
      const app = createApp(null);

      const response = await request(app).get('/api/config');

      expect(response.body).not.toHaveProperty('cloudFront');
    });

    it('should return 500 when getAppConfig throws', async () => {
      mockGetAppConfig.mockRejectedValue(new Error('Config service failure'));
      const app = createApp(null);

      const response = await request(app).get('/api/config');

      expect(response.statusCode).toBe(500);
      expect(response.body).toHaveProperty('error');
    });
  });

  describe('authenticated (req.user exists)', () => {
    it('exposes only a valid plain guardrail-reporting mailbox after login', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      const app = createApp(mockUser);
      const defaultConfig = await request(app).get('/api/config');
      expect(defaultConfig.body.guardrailReportEmail).toBe('user-b451814b@example.gc.ca');

      process.env.GUARDRAIL_REPORT_EMAIL = 'guardrail-support@example.test';
      const configured = await request(app).get('/api/config');
      expect(configured.body.guardrailReportEmail).toBe('guardrail-support@example.test');

      process.env.GUARDRAIL_REPORT_EMAIL = 'guardrail-support@example.test?bcc=other@example.test';
      const invalid = await request(app).get('/api/config');
      expect(invalid.body).not.toHaveProperty('guardrailReportEmail');
      expect(JSON.stringify(invalid.body)).not.toContain('other@example.test');
    });

    it('should call getAppConfig with role, userId, and tenantId', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockGetTenantId.mockReturnValue('fallback-tenant');
      const app = createApp(mockUser);

      await request(app).get('/api/config');

      expect(mockGetAppConfig).toHaveBeenCalledWith({
        role: 'USER',
        userId: 'user123',
        tenantId: 'fallback-tenant',
      });
    });

    it('should prefer user tenantId over getTenantId fallback', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockGetTenantId.mockReturnValue('fallback-tenant');
      const app = createApp({ ...mockUser, tenantId: 'user-tenant' });

      await request(app).get('/api/config');

      expect(mockGetAppConfig).toHaveBeenCalledWith({
        role: 'USER',
        userId: 'user123',
        tenantId: 'user-tenant',
      });
    });

    it('should include modelSpecs, balance, and webSearch', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      process.env.CHECK_BALANCE = 'true';
      process.env.START_BALANCE = '10000';
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body.modelSpecs).toEqual({ list: [{ name: 'test-spec' }] });
      expect(response.body.balance).toEqual({ enabled: true, startBalance: 10000 });
      expect(response.body.webSearch).toEqual({ searchProvider: 'tavily' });
    });

    it('publishes catalogue image-input support and still loads when it is unavailable', async () => {
      const modelVision = { models: { azureOpenAI: { 'cohere-command-a': false } } };
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockGetModelVisionConfig.mockResolvedValueOnce(modelVision);
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');
      expect(response.statusCode).toBe(200);
      expect(response.body.modelVision).toEqual(modelVision);

      mockGetModelVisionConfig.mockRejectedValueOnce(new Error('catalogue unavailable'));
      const fallback = await request(app).get('/api/config');
      expect(fallback.statusCode).toBe(200);
      expect(fallback.body.modelVision).toBeUndefined();
    });

    it('should strip private prompt fields from model spec presets', async () => {
      mockGetAppConfig.mockResolvedValue({
        ...baseAppConfig,
        modelSpecs: {
          enforce: false,
          prioritize: true,
          list: [
            {
              name: 'guarded-spec',
              label: 'Guarded Spec',
              skills: ['private-skill'],
              preset: {
                endpoint: 'openAI',
                model: 'gpt-4o',
                promptPrefix: 'private prompt prefix',
                instructions: 'private assistant instructions',
                additional_instructions: 'private additional instructions',
                system: 'private bedrock system',
                context: 'private context',
                examples: [{ input: { content: 'a' }, output: { content: 'b' } }],
                greeting: 'Hello',
              },
            },
          ],
        },
      });
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.statusCode).toBe(200);
      expect(response.body.modelSpecs.list[0].preset).toEqual({
        endpoint: 'openAI',
        model: 'gpt-4o',
        greeting: 'Hello',
      });
      expect(response.body.modelSpecs.list[0]).not.toHaveProperty('skills');
    });

    it('should include full interface config', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body.interface).toEqual({
        ...baseAppConfig.interfaceConfig,
        runCode: false,
        deepResearch: false,
        protectedBResearch: false,
      });
    });

    it('should expose runCode when the resolved app config enables it', async () => {
      mockGetAppConfig.mockResolvedValue({
        ...baseAppConfig,
        interfaceConfig: {
          ...baseAppConfig.interfaceConfig,
          runCode: true,
        },
      });
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body.interface.runCode).toBe(true);
    });

    it('defaults Deep Research startup config to Azure standard mode', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body.deepResearch).toMatchObject({
        enabled: false,
        defaultSearchProvider: 'azure_deep_research',
        defaultMode: 'default',
        defaultReportDepth: 'standard',
        sourceProfile: 'canada_first',
      });
    });

    it.each([
      ['stored on', { cabinetConfidenceCaveatEnabled: true }, true],
      ['stored off', { cabinetConfidenceCaveatEnabled: false }, false],
      ['missing', {}, false],
    ])(
      'exposes the Admin Cabinet Confidence caveat setting when %s',
      async (_label, storedConfig, expected) => {
        mockGetAppConfig.mockResolvedValue(baseAppConfig);
        mockGetClassificationPoliciesConfig.mockReturnValue({ policies: {}, ...storedConfig });

        const response = await request(createApp(mockUser)).get('/api/config');

        expect(response.statusCode).toBe(200);
        expect(response.body.protectedB.cabinetConfidenceCaveatEnabled).toBe(expected);
        expect(response.body.classificationPolicies).not.toHaveProperty(
          'cabinetConfidenceCaveatEnabled',
        );
      },
    );

    it('should include authenticated-only env var fields', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      process.env.CONVERSATION_IMPORT_MAX_FILE_SIZE_BYTES = '5000000';
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body).not.toHaveProperty('bundlerURL');
      expect(response.body).not.toHaveProperty('staticBundlerURL');
      expect(response.body.conversationImportMaxFileSize).toBe(5000000);
    });

    it('should include post-login informational fields', async () => {
      process.env.ANALYTICS_GTM_ID = 'GTM-XYZ';
      process.env.CUSTOM_FOOTER = 'authenticated footer text';
      process.env.NOVA_ADMIN_URL = 'https://admin.example.test/';
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body).toHaveProperty('helpAndFaqURL');
      expect(response.body).toHaveProperty('sharedLinksEnabled');
      expect(response.body).toHaveProperty('publicSharedLinksEnabled');
      expect(response.body).toHaveProperty('showBirthdayIcon');
      expect(response.body).toHaveProperty('openidReuseTokens');
      expect(response.body.analyticsGtmId).toBe('GTM-XYZ');
      expect(response.body.customFooter).toBe('authenticated footer text');
      expect(response.body.adminCenterUrl).toBe('https://admin.example.test');
    });

    it('should advertise CloudFront cookie refresh when signed-cookie mode is active', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockGetCloudFrontConfig.mockReturnValue({
        domain: 'https://cdn.example.com',
        imageSigning: 'cookies',
        cookieDomain: '.example.com',
        privateKey: 'test-private-key',
        keyPairId: 'K123ABC',
      });
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body.cloudFront).toEqual({
        cookieRefresh: {
          endpoint: '/api/auth/cloudfront/refresh',
          domain: 'https://cdn.example.com',
        },
      });
    });

    it('should omit CloudFront cookie refresh when signed-cookie mode is inactive', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockGetCloudFrontConfig.mockReturnValue({
        domain: 'https://cdn.example.com',
        imageSigning: 'url',
      });
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body).not.toHaveProperty('cloudFront');
    });

    it('should omit CloudFront cookie refresh when cookie mode cannot mint cookies', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockGetCloudFrontConfig.mockReturnValue({
        domain: 'https://cdn.example.com',
        imageSigning: 'cookies',
      });
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body).not.toHaveProperty('cloudFront');
    });

    it('should merge per-user balance override into config', async () => {
      mockGetAppConfig.mockResolvedValue({
        ...baseAppConfig,
        balance: {
          enabled: true,
          startBalance: 50000,
        },
      });
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body.balance).toEqual(
        expect.objectContaining({
          enabled: true,
          startBalance: 50000,
        }),
      );
    });

    it('should set allowAccountDeletion to false for authenticated users without ACCESS_ADMIN', async () => {
      process.env.ALLOW_ACCOUNT_DELETION = 'false';
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockHasCapability.mockResolvedValue(false);
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body.allowAccountDeletion).toBe(false);
      expect(mockHasCapability).toHaveBeenCalled();
    });

    it('should override allowAccountDeletion to true for users with ACCESS_ADMIN capability', async () => {
      process.env.ALLOW_ACCOUNT_DELETION = 'false';
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockHasCapability.mockResolvedValue(true);
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body.allowAccountDeletion).toBe(true);
      expect(mockHasCapability).toHaveBeenCalled();
    });

    it('should not call hasCapability when allowAccountDeletion is already true', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body.allowAccountDeletion).toBe(true);
      expect(mockHasCapability).not.toHaveBeenCalled();
    });

    it('should return 500 when getAppConfig throws', async () => {
      mockGetAppConfig.mockRejectedValue(new Error('Config service failure'));
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.statusCode).toBe(500);
      expect(response.body).toHaveProperty('error');
    });
  });

  describe('buildInfo payload', () => {
    const populatedBuildInfo = {
      commit: 'abcdef1234567890abcdef1234567890abcdef12',
      commitShort: 'abcdef1',
      branch: 'dev',
      buildDate: '2026-04-20T12:00:00Z',
    };

    it('includes buildInfo in authenticated response when interface flag is not explicitly disabled', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockResolveBuildInfo.mockReturnValue(populatedBuildInfo);
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body.buildInfo).toEqual(populatedBuildInfo);
    });

    it('omits buildInfo when interface.buildInfo is false', async () => {
      mockGetAppConfig.mockResolvedValue({
        ...baseAppConfig,
        interfaceConfig: { ...baseAppConfig.interfaceConfig, buildInfo: false },
      });
      mockResolveBuildInfo.mockReturnValue(populatedBuildInfo);
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body).not.toHaveProperty('buildInfo');
    });

    it('omits buildInfo when all resolver fields are null', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockResolveBuildInfo.mockReturnValue({
        commit: null,
        commitShort: null,
        branch: null,
        buildDate: null,
      });
      const app = createApp(mockUser);

      const response = await request(app).get('/api/config');

      expect(response.body).not.toHaveProperty('buildInfo');
    });

    it('includes buildInfo in unauthenticated response when flag is not disabled', async () => {
      mockGetAppConfig.mockResolvedValue(baseAppConfig);
      mockResolveBuildInfo.mockReturnValue(populatedBuildInfo);
      const app = createApp(null);

      const response = await request(app).get('/api/config');

      expect(response.body.buildInfo).toEqual(populatedBuildInfo);
    });

    it('omits buildInfo in unauthenticated response when interface.buildInfo is false', async () => {
      mockGetAppConfig.mockResolvedValue({
        ...baseAppConfig,
        interfaceConfig: { ...baseAppConfig.interfaceConfig, buildInfo: false },
      });
      mockResolveBuildInfo.mockReturnValue(populatedBuildInfo);
      const app = createApp(null);

      const response = await request(app).get('/api/config');

      expect(response.body).not.toHaveProperty('buildInfo');
    });

    it('propagates interface.buildInfo=false in unauthenticated response so clients can hide About tab', async () => {
      mockGetAppConfig.mockResolvedValue({
        ...baseAppConfig,
        interfaceConfig: { ...baseAppConfig.interfaceConfig, buildInfo: false },
      });
      const app = createApp(null);

      const response = await request(app).get('/api/config');

      expect(response.body.interface).toBeDefined();
      expect(response.body.interface.buildInfo).toBe(false);
    });

    it('does not add interface.buildInfo=true to unauthenticated response (default stays implicit)', async () => {
      mockGetAppConfig.mockResolvedValue({
        ...baseAppConfig,
        interfaceConfig: { privacyPolicy: { externalUrl: 'https://x' }, buildInfo: true },
      });
      const app = createApp(null);

      const response = await request(app).get('/api/config');

      expect(response.body.interface).toBeDefined();
      expect(response.body.interface).not.toHaveProperty('buildInfo');
    });

    it('includes interface block with only buildInfo=false when nothing else is set', async () => {
      mockGetAppConfig.mockResolvedValue({
        ...baseAppConfig,
        interfaceConfig: { buildInfo: false },
      });
      const app = createApp(null);

      const response = await request(app).get('/api/config');

      expect(response.body.interface).toEqual({ buildInfo: false });
    });
  });
});

it('publishes the global Command Center setting only after authentication', async () => {
  mockGetAppConfig.mockResolvedValue(baseAppConfig);
  mockGetCommandCenterSettings.mockResolvedValue({ enabled: false });
  const authenticated = await request(createApp(mockUser)).get('/api/config');
  expect(authenticated.status).toBe(200);
  expect(authenticated.body.commandCenter).toEqual({ enabled: false });
  const anonymous = await request(createApp()).get('/api/config');
  expect(anonymous.body).not.toHaveProperty('commandCenter');
});
