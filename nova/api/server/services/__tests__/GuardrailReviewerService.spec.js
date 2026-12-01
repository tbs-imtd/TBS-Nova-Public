const path = require('path');

const mockGetAppConfig = jest.fn();
const mockGetPoliciesConfig = jest.fn();
const mockGetPolicyContext = jest.fn();
const mockGetOptions = jest.fn();
const mockInvoke = jest.fn();
const MockChatModelClass = jest.fn(() => ({ invoke: (...args) => mockInvoke(...args) }));
const chatModelProvidersModulePath = path.join(
  path.dirname(require.resolve('@librechat/agents')),
  'llm/providers.cjs',
);

jest.mock('~/server/services/Config/app', () => ({
  getAppConfig: (...args) => mockGetAppConfig(...args),
}));
jest.mock('~/server/services/ModelPolicyService', () => ({
  getEffectiveModelPolicyContext: (...args) => mockGetPolicyContext(...args),
}));
jest.mock('~/server/services/ProtectedBService', () => {
  const actual = jest.requireActual('~/server/services/ProtectedBService');
  return {
    getClassificationPolicy: actual.getClassificationPolicy,
    isAllowedClassificationModel: actual.isAllowedClassificationModel,
    getClassificationPoliciesConfig: (...args) => mockGetPoliciesConfig(...args),
  };
});
jest.mock('~/cache', () => ({ getLogStores: jest.fn() }));
jest.mock('~/models/ProtectedBConfig', () => ({}));
jest.mock('~/server/controllers/ModelController', () => ({ getModelsConfig: jest.fn() }));
jest.mock('~/server/services/Config', () => ({
  getAppConfig: jest.fn(),
  getCachedTools: jest.fn(),
}));
jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  createSafeUser: (user) => user,
  resolveHeaders: ({ headers }) => headers,
  getProviderConfig: () => ({ getOptions: (...args) => mockGetOptions(...args) }),
}));
jest.doMock(chatModelProvidersModulePath, () => ({ getChatModelClass: () => MockChatModelClass }));

const {
  authorizedReviewerEntry,
  resolveGuardrailReviewer,
  storedReviewerModelId,
  createGuardrailReviewAudit,
} = require('../GuardrailReviewerService');

const entry = (fields = {}) => ({
  id: 'pb-reviewer',
  label: 'Reviewer',
  provider: 'azureOpenAI',
  endpoint: 'azureOpenAI',
  model: 'gpt-5.1',
  availability: 'available',
  capabilities: { classifications: ['protected_b', 'unclassified'], supportsVision: true },
  ...fields,
});

const policies = (fields = {}) => ({
  guardrailReviewerModels: { unclassified: null, protected_b: 'pb-reviewer' },
  policies: {
    protected_b: { enabled: true, allowedModels: { azureOpenAI: ['gpt-5.1'] } },
    unclassified: { enabled: true, allowedModels: {} },
  },
  ...fields,
});

const request = () => ({
  user: { id: 'user-1', role: 'USER', tenantId: 'tenant-a', name: 'Person' },
  tenantId: 'tenant-a',
});
const scope = { classification: 'protected_b', actorId: 'user-1', request: request() };

function catalogue(models, effectivePolicy = { source: 'deployment', billing: [] }) {
  mockGetPolicyContext.mockResolvedValue({ catalogue: { models }, effectivePolicy });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockGetAppConfig.mockResolvedValue({ config: { modelPolicy: {} } });
  mockGetPoliciesConfig.mockResolvedValue(policies());
  catalogue([entry()]);
  mockGetOptions.mockResolvedValue({ llmConfig: { azureOpenAIApiInstanceName: 'x' } });
  mockInvoke.mockResolvedValue({ content: '{"decision":"approve"}' });
});

describe('GuardrailReviewerService', () => {
  test.each([
    [undefined, null],
    [{}, null],
    [{ protected_b: '' }, null],
    [{ protected_b: 42 }, null],
    [{ protected_b: ' pb-reviewer ' }, 'pb-reviewer'],
  ])('reads only a non-empty string id (%j)', (stored, expected) => {
    expect(storedReviewerModelId({ guardrailReviewerModels: stored }, 'protected_b')).toBe(
      expected,
    );
  });

  test('no configured reviewer for the classification resolves to none', async () => {
    await expect(
      resolveGuardrailReviewer({ ...scope, classification: 'unclassified' }),
    ).resolves.toBeNull();
    expect(mockGetPolicyContext).not.toHaveBeenCalled();
  });

  test.each([
    ['no bound request', { ...scope, request: undefined }],
    ['a request without a user', { ...scope, request: {} }],
    [
      'a request of another user',
      { ...scope, request: { ...request(), user: { id: 'user-2', role: 'USER' } } },
    ],
    ['an invalid tenant', { ...scope, request: { ...request(), tenantId: 7 } }],
  ])('%s cannot use a configured reviewer', async (_name, input) => {
    await expect(resolveGuardrailReviewer(input)).rejects.toThrow('request_scope_unavailable');
    expect(mockGetPolicyContext).not.toHaveBeenCalled();
  });

  test('the reviewer runs as the authenticated request: its user, tenant, config and classification', async () => {
    process.env.GUARDRAILS_TENANT_ID = 'wire-fallback';
    const appConfig = { config: { modelPolicy: {} }, marker: 'request-config' };
    const reviewer = await resolveGuardrailReviewer({
      ...scope,
      request: { ...request(), config: appConfig },
    });
    expect(reviewer.tenantId).toBe('tenant-a');
    expect(mockGetAppConfig).not.toHaveBeenCalled();
    expect(mockGetPolicyContext).toHaveBeenCalledWith({ appConfig });
    await reviewer.invoke({
      system: 's',
      user: 'u',
      images: [],
      signal: new AbortController().signal,
    });
    const [{ req }] = mockGetOptions.mock.calls[0];
    expect(req).toEqual({
      user: request().user,
      tenantId: 'tenant-a',
      body: { dataClassification: 'protected_b' },
      config: appConfig,
    });
    delete process.env.GUARDRAILS_TENANT_ID;
  });

  test('a single-tenant request resolves its config by role and never borrows a wire tenant', async () => {
    process.env.GUARDRAILS_TENANT_ID = 'wire-fallback';
    const reviewer = await resolveGuardrailReviewer({
      ...scope,
      request: { user: { id: 'user-1', role: 'ADMIN' } },
    });
    expect(reviewer.tenantId).toBeUndefined();
    expect(mockGetAppConfig).toHaveBeenCalledWith({
      role: 'ADMIN',
      userId: 'user-1',
      tenantId: undefined,
    });
    delete process.env.GUARDRAILS_TENANT_ID;
  });

  test('an authorized entry makes a one-shot, tool-free, non-streaming call', async () => {
    const reviewer = await resolveGuardrailReviewer(scope);
    expect(reviewer).toMatchObject({ modelId: 'pb-reviewer', supportsImages: true });
    const answer = await reviewer.invoke({
      system: 'system',
      user: '{"evidence":"x"}',
      images: ['data:image/png;base64,AAAA'],
      signal: new AbortController().signal,
    });
    expect(answer).toBe('{"decision":"approve"}');
    const [options] = MockChatModelClass.mock.calls[0];
    expect(options).toMatchObject({
      model: 'gpt-5.1',
      streaming: false,
      streamUsage: false,
      maxRetries: 0,
      callbacks: [],
    });
    expect(options.tools).toBeUndefined();
    const [messages, callOptions] = mockInvoke.mock.calls[0];
    expect(callOptions.callbacks).toEqual([]);
    expect(messages[1].content).toEqual([
      { type: 'text', text: '{"evidence":"x"}' },
      { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
    ]);
  });

  test('user-provided credentials are refused for the reviewer call', async () => {
    mockGetOptions.mockImplementation(async ({ db }) => {
      await db.getUserKey({ userId: 'user-1', name: 'azureOpenAI' });
      return { llmConfig: {} };
    });
    const reviewer = await resolveGuardrailReviewer(scope);
    await expect(
      reviewer.invoke({ system: 's', user: 'u', images: [], signal: new AbortController().signal }),
    ).rejects.toThrow('user_credentials_refused');
    expect(mockInvoke).not.toHaveBeenCalled();
    const { db } = mockGetOptions.mock.calls[0][0];
    await expect(db.getUserKeyValues()).rejects.toThrow('user_credentials_refused');
  });

  test('provider errors are replaced by a fixed code', async () => {
    mockInvoke.mockRejectedValue(new Error('content_filter: secret provider text'));
    const reviewer = await resolveGuardrailReviewer(scope);
    const failure = reviewer.invoke({
      system: 's',
      user: 'u',
      images: [],
      signal: new AbortController().signal,
    });
    await expect(failure).rejects.toThrow('invocation_failed');
    await expect(failure).rejects.not.toThrow('secret');
  });

  test.each([
    ['no model policy catalogue', () => mockGetAppConfig.mockResolvedValue({ config: {} })],
    ['an unknown id', () => catalogue([entry({ id: 'other' })])],
    ['an ambiguous id', () => catalogue([entry(), entry({ model: 'gpt-6' })])],
    ['an unavailable entry', () => catalogue([entry({ availability: 'misconfigured' })])],
    ['an agents endpoint', () => catalogue([entry({ endpoint: 'agents' })])],
    ['an assistants endpoint', () => catalogue([entry({ endpoint: 'assistants' })])],
    [
      'an entry not tagged for the classification',
      () => catalogue([entry({ capabilities: { classifications: ['unclassified'] } })]),
    ],
    [
      'an unpriced entry under a published policy',
      () => catalogue([entry()], { source: 'published', billing: [{ modelId: 'other' }] }),
    ],
    [
      'a disabled classification policy',
      () =>
        mockGetPoliciesConfig.mockResolvedValue(
          policies({
            policies: {
              protected_b: { enabled: false, allowedModels: { azureOpenAI: ['gpt-5.1'] } },
            },
          }),
        ),
    ],
    [
      'a model the classification policy does not allow',
      () =>
        mockGetPoliciesConfig.mockResolvedValue(
          policies({
            policies: { protected_b: { enabled: true, allowedModels: { azureOpenAI: ['gpt-6'] } } },
          }),
        ),
    ],
    [
      'an unreadable configuration',
      () => mockGetPoliciesConfig.mockRejectedValue(new Error('db down')),
    ],
  ])('%s is never used (the block stands)', async (_name, arrange) => {
    arrange();
    await expect(resolveGuardrailReviewer(scope)).rejects.toThrow();
    expect(MockChatModelClass).not.toHaveBeenCalled();
  });

  test('a listing can reuse one resolved catalogue snapshot for every check', async () => {
    const policyContext = {
      catalogue: { models: [entry()] },
      effectivePolicy: { source: 'deployment', billing: [] },
    };
    for (const classification of ['protected_b', 'unclassified']) {
      await expect(
        authorizedReviewerEntry({
          appConfig: { config: { modelPolicy: {} } },
          config: policies(),
          classification,
          modelId: 'pb-reviewer',
          policyContext,
        }),
      ).resolves.toMatchObject({ id: 'pb-reviewer' });
    }
    expect(mockGetPolicyContext).not.toHaveBeenCalled();
  });

  test('the audit write is an awaited, validated insert that surfaces failures', async () => {
    const exec = jest.fn().mockRejectedValue(new Error('write failed'));
    const updateOne = jest.fn(() => ({ exec }));
    const audit = createGuardrailReviewAudit({ updateOne });
    const record = { tenantId: 'tenant', eventId: 'e', decision: 'approved' };
    await expect(audit(record)).rejects.toThrow('write failed');
    expect(updateOne).toHaveBeenCalledWith(
      { tenantId: 'tenant', eventId: 'e' },
      { $setOnInsert: record },
      expect.objectContaining({ upsert: true, runValidators: true }),
    );
  });
});
