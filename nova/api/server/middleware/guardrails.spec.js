jest.mock('~/cache', () => ({
  getLogStores: jest.fn(() => ({ get: jest.fn(), set: jest.fn(), delete: jest.fn() })),
}));
jest.mock('~/models/ProtectedBConfig', () => ({ findOne: jest.fn() }));
jest.mock('~/server/controllers/ModelController', () => ({ getModelsConfig: jest.fn() }));
jest.mock('~/server/services/Config', () => ({
  getAppConfig: jest.fn(),
  getCachedTools: jest.fn(),
}));

const { guardrailScope, guardrailBranch } = require('@librechat/api');
const ProtectedBConfig = require('~/models/ProtectedBConfig');
const guardrails = require('./guardrails');

const originalEnv = { ...process.env };

test('skill attribution reaches the caller without putting the skill ID in operational logs', () => {
  const { GuardrailError } = require('@librechat/api');
  const warn = jest.spyOn(require('@librechat/data-schemas').logger, 'warn');
  const skillId = '1234567890abcdef12345678';
  const failure = new GuardrailError('guardrail_blocked', {
    errorId: '80528c92-38a0-4f82-a0fa-e8640745ad91',
    ruleIds: ['jailbreak'],
    evaluationMs: 4,
    blockOrigin: 'custom_skill',
    skillId,
  });
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  guardrails.rejectGuardrailRequest(response, failure);
  expect(response.json.mock.calls[0][0].guardrail.skillId).toBe(skillId);
  expect(JSON.stringify(warn.mock.calls)).toContain('custom_skill');
  expect(JSON.stringify(warn.mock.calls)).not.toContain(skillId);
});

test('returns safe unavailability diagnostics through the real chat middleware', async () => {
  const errorId = '80528c92-38a0-4f82-a0fa-e8640745ad90';
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json(
      {
        decision: 'error',
        findings: [],
        policy_version: 'test',
        model: 'gpt-5.1',
        safety_provider: 'azure',
        incident_id: errorId,
        evaluation_ms: 1200,
        message_key: 'guardrail_unavailable',
        failure_reason: 'content_filter',
        private_details: 'private synthetic response',
      },
      { status: 503 },
    ),
  );
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  await guardrails(
    {
      user: { id: 'actor', tenantId: 'tenant' },
      body: { text: 'private synthetic input' },
    },
    response,
    next,
  );
  expect(next).not.toHaveBeenCalled();
  expect(response.status).toHaveBeenCalledWith(503);
  expect(response.json.mock.calls[0][0]).toMatchObject({
    code: 'guardrail_unavailable',
    guardrail: {
      errorId,
      occurredAt: expect.any(String),
      stage: 'input',
      failureReason: 'content_filter',
      httpStatus: 503,
    },
  });
  expect(JSON.stringify(response.json.mock.calls)).not.toContain('private synthetic');
});

test('returns the incident reference, triggered rule and service duration in the chat rejection', async () => {
  const errorId = '80528c92-38a0-4f82-a0fa-e8640745ad90';
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      decision: 'block',
      findings: [{ policy: 'jailbreak', severity: 'high' }],
      model: 'qwen3guard_gen_0_6b',
      policy_version: 'test',
      incident_id: errorId,
      evaluation_ms: 1326,
      message_key: 'guardrail_blocked',
    }),
  );
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  await guardrails(
    { user: { id: 'actor', tenantId: 'tenant' }, body: { text: 'private synthetic content' } },
    response,
    next,
  );
  expect(next).not.toHaveBeenCalled();
  expect(response.status).toHaveBeenCalledWith(422);
  expect(response.json.mock.calls[0][0]).toMatchObject({
    code: 'guardrail_blocked',
    message: {
      en: require('../../../client/src/locales/en/translation.json').com_error_guardrail_blocked,
      fr: require('../../../client/src/locales/fr/translation.json').com_error_guardrail_blocked,
    },
    guardrail: {
      errorId,
      occurredAt: expect.any(String),
      ruleIds: ['jailbreak'],
      evaluationMs: 1326,
    },
  });
  expect(JSON.stringify(response.json.mock.calls)).not.toContain('private synthetic content');
});
test.each(['azure_content_filter', 'invalid_evaluator_decision'])(
  'returns a specific bilingual message for %s without approving the request',
  async (reason) => {
    const errorId = '80528c92-38a0-4f82-a0fa-e8640745ad90';
    jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json(
        {
          decision: 'error',
          findings: [],
          model: 'gpt-5.1',
          safety_provider: 'azure',
          policy_version: 'test',
          incident_id: errorId,
          evaluation_ms: 1234,
          message_key: 'guardrail_unavailable',
          reason,
        },
        { status: 503 },
      ),
    );
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    await guardrails(
      { user: { id: 'actor', tenantId: 'tenant' }, body: { text: 'synthetic request' } },
      response,
      next,
    );
    expect(response.status).toHaveBeenCalledWith(reason === 'azure_content_filter' ? 422 : 502);
    expect(next).not.toHaveBeenCalled();
    const body = response.json.mock.calls[0][0];
    expect(body.guardrail).toMatchObject({ errorId, reason });
    const en = require('../../../client/src/locales/en/translation.json');
    const fr = require('../../../client/src/locales/fr/translation.json');
    const key = `com_error_guardrail_${reason}`;
    expect(body.message).toEqual({ en: en[key], fr: fr[key] });
  },
);

test.each([
  ['development', 'true'],
  ['production', undefined],
])(
  'never requests or returns exact-match diagnostics in the input rejection (NODE_ENV=%s)',
  async (nodeEnv, optIn) => {
    process.env.NODE_ENV = nodeEnv;
    if (optIn === undefined) {
      delete process.env.GUARDRAILS_DEV_MATCH_DIAGNOSTICS;
    } else {
      process.env.GUARDRAILS_DEV_MATCH_DIAGNOSTICS = optIn;
    }
    const errorId = '80528c92-38a0-4f82-a0fa-e8640745ad91';
    // Even a stale service that returns matches cannot get them past Nova.
    const detector = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        decision: 'block',
        findings: [{ policy: 'jailbreak', severity: 'high', detector: 'safety_model' }],
        model: 'qwen3guard_gen_0_6b',
        policy_version: 'test',
        incident_id: errorId,
        evaluation_ms: 4,
        message_key: 'guardrail_blocked',
        dev_match_diagnostics: [
          { detector: 'person_name', text: 'Synthetic Matchname', truncated: false },
        ],
      }),
    );
    const warn = jest.spyOn(require('@librechat/data-schemas').logger, 'warn');
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await guardrails(
      // A browser cannot opt in either: request flags and headers are ignored.
      {
        user: { id: 'actor', tenantId: 'tenant' },
        headers: { 'x-guardrails-dev-match-diagnostics': 'true' },
        body: { text: 'Synthetic Matchname', dev_match_diagnostics: true },
      },
      response,
      jest.fn(),
    );
    const sent = JSON.parse(String(detector.mock.calls[0][1].body));
    const body = response.json.mock.calls[0][0];
    expect(sent).not.toHaveProperty('dev_match_diagnostics');
    expect(response.status).toHaveBeenCalledWith(422);
    expect(Object.keys(body).sort()).toEqual(['code', 'error', 'guardrail', 'message']);
    expect(body.guardrail).toMatchObject({ errorId, detectors: ['safety_model'] });
    expect(JSON.stringify(body)).not.toContain('Matchname');
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain('Matchname');
  },
);

/** The stored singleton the Admin Center writes; `null` is a deployment that never saved one. */
function storeConfig(doc) {
  ProtectedBConfig.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(doc) });
}

beforeEach(() => {
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'test-only-token-'.repeat(3);
  process.env.GUARDRAILS_LEDGER_SECRET = 'fake-middleware-ledger-secret-0123456789';
  storeConfig(null);
});
afterEach(() => {
  process.env = { ...originalEnv };
  jest.restoreAllMocks();
});

test.each([false, true])('classification comes from server resolution: %s', async (resolved) => {
  const request = {
    user: { id: 'actor', tenantId: 'tenant', language: 'fr' },
    body: { text: 'Bonjour', dataClassification: 'protected_b' },
    classificationPoliciesConfig: resolved ? { policies: {} } : undefined,
    ip: '127.0.0.1',
  };
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const detector = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      decision: 'allow',
      findings: [],
      model: 'qwen3guard_gen_0_6b',
      policy_version: 'test',
      incident_id: null,
      message_key: null,
    }),
  );
  const next = jest.fn(() => {
    expect(guardrailScope.getStore()).toMatchObject({
      actor_id: 'actor',
      tenant_id: 'tenant',
      language: 'fr',
      classification: resolved ? 'protected_b' : 'unclassified',
    });
  });
  await guardrails(request, response, next);
  expect(next).toHaveBeenCalledTimes(1);
  expect(detector).toHaveBeenCalledTimes(1);
  expect(guardrailScope.getStore()).toBeUndefined();
});

test('uses the configured dev tenant for a legacy user without a tenant ID', async () => {
  process.env.GUARDRAILS_TENANT_ID = 'legacy';
  const request = {
    user: { id: 'actor', language: 'en' },
    body: { text: 'Hello' },
  };
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      decision: 'allow',
      findings: [],
      model: 'qwen3guard_gen_0_6b',
      policy_version: 'test',
      incident_id: null,
      message_key: null,
    }),
  );
  const next = jest.fn(() => {
    expect(guardrailScope.getStore().tenant_id).toBe('legacy');
  });

  await guardrails(request, response, next);

  expect(next).toHaveBeenCalledTimes(1);
  expect(response.status).not.toHaveBeenCalled();
});

test('permits stored file references while retaining the authenticated guardrail scope', async () => {
  const request = {
    user: { id: 'actor', tenantId: 'tenant', language: 'en' },
    body: {
      text: 'Explain this document',
      files: [{ file_id: 'synthetic-file', filename: 'report.txt' }],
    },
  };
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const detector = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({
      decision: 'allow',
      findings: [],
      model: 'qwen3guard_gen_0_6b',
      policy_version: 'test',
      incident_id: null,
      message_key: null,
    }),
  );
  const next = jest.fn(() => expect(guardrailScope.getStore()?.tenant_id).toBe('tenant'));
  await guardrails(request, response, next);
  expect(next).toHaveBeenCalledTimes(1);
  expect(response.status).not.toHaveBeenCalled();
  expect(JSON.parse(detector.mock.calls[0][1].body).text).toBe('Explain this document\nreport.txt');
});

test('fails closed for a tenantless user when the fallback is not configured', async () => {
  delete process.env.GUARDRAILS_TENANT_ID;
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();

  await guardrails(
    { user: { id: 'actor' }, body: { text: 'private synthetic content' } },
    response,
    next,
  );

  expect(next).not.toHaveBeenCalled();
  expect(response.status).toHaveBeenCalledWith(503);
  expect(response.json.mock.calls[0][0].code).toBe('guardrail_unavailable');
  expect(JSON.stringify(response.json.mock.calls)).not.toContain('private synthetic content');
});

test('invalid configuration returns bilingual failure without echoing the body', async () => {
  process.env.GUARDRAILS_ENABLED = 'invalid';
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  await guardrails({ body: { text: 'private synthetic content' } }, response, next);
  expect(next).not.toHaveBeenCalled();
  expect(response.status).toHaveBeenCalledWith(503);
  expect(response.json.mock.calls[0][0]).toMatchObject({
    code: 'guardrail_unavailable',
    message: { en: expect.any(String), fr: expect.any(String) },
  });
  expect(JSON.stringify(response.json.mock.calls)).not.toContain('private synthetic content');
});

describe('chat input beyond one evaluation', () => {
  const large = 'synthetic policy guidance '.repeat(4_000);
  const request = (text) => ({
    user: { id: 'actor', tenantId: 'tenant', language: 'en' },
    body: { text, parentMessageId: 'parent-1', messageId: 'message-1', isRegenerate: true },
  });

  test('defers oversized chat input to the job without evaluating any part of it here', async () => {
    const detector = jest.spyOn(globalThis, 'fetch');
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const req = request(large);
    let branch;
    const next = jest.fn(() => {
      branch = guardrailBranch(guardrailScope.getStore());
    });
    await guardrails(req, response, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(detector).not.toHaveBeenCalled();
    expect(response.status).not.toHaveBeenCalled();
    expect(req.guardrailPreparation.text).toBe(large);
    // The branch identity binds parent, message and regeneration, never content.
    expect(JSON.parse(branch)).toEqual(['parent-1', 'message-1', null, null, true, false, false]);
  });

  test('refuses a message too large to save before anything is screened', async () => {
    const detector = jest.spyOn(globalThis, 'fetch');
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    // Three UTF-8 bytes per character: within the character bound, beyond a message document.
    const req = request('预算报告'.repeat(625_000));
    await guardrails(req, response, next);
    expect(next).not.toHaveBeenCalled();
    expect(detector).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(502);
    expect(response.json.mock.calls[0][0].guardrail).toMatchObject({
      reason: 'message_too_large',
      stage: 'input',
    });
    expect(req.guardrailPreparation).toBeUndefined();
  });

  test('input that fits is still evaluated whole and never deferred', async () => {
    const detector = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        decision: 'allow',
        findings: [],
        model: 'qwen3guard_gen_0_6b',
        policy_version: 'test',
        incident_id: null,
        message_key: null,
      }),
    );
    const req = request('A short question.');
    const next = jest.fn();
    await guardrails(req, { status: jest.fn().mockReturnThis(), json: jest.fn() }, next);
    expect(detector).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.guardrailPreparation).toBeUndefined();
  });

  test.each([
    ['the retired whole strategy', { GUARDRAILS_CONTEXT_STRATEGY: 'whole' }],
    [
      'the retired segmentation prototype',
      { NODE_ENV: 'development', GUARDRAILS_EXPERIMENTAL_SEGMENTATION: 'true' },
    ],
  ])('%s cannot avoid preparation of oversized input', async (_label, env) => {
    Object.assign(process.env, env);
    const detector = jest.spyOn(globalThis, 'fetch');
    const req = request(large);
    const next = jest.fn();
    await guardrails(req, { status: jest.fn().mockReturnThis(), json: jest.fn() }, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(detector).not.toHaveBeenCalled();
    expect(req.guardrailPreparation.text).toBe(large);
  });

  test.each([
    ['a missing ledger secret', { GUARDRAILS_LEDGER_SECRET: '' }],
    [
      'a missing ledger secret with the retired whole',
      {
        GUARDRAILS_LEDGER_SECRET: '',
        GUARDRAILS_CONTEXT_STRATEGY: 'whole',
      },
    ],
  ])('%s refuses oversized input before anything runs', async (_label, env) => {
    Object.assign(process.env, env);
    const detector = jest.spyOn(globalThis, 'fetch');
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    const req = request(large);
    await guardrails(req, response, next);
    expect(next).not.toHaveBeenCalled();
    expect(detector).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(503);
    expect(response.json.mock.calls[0][0].guardrail.reason).toBeUndefined();
    expect(req.guardrailPreparation).toBeUndefined();
  });
});

describe('conversation scope', () => {
  const allow = () =>
    // A response body is read once, so each evaluation gets its own.
    jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      Response.json({
        decision: 'allow',
        findings: [],
        model: 'qwen3guard_gen_0_6b',
        policy_version: 'test',
        incident_id: null,
        message_key: null,
      }),
    );
  const scoped = async (body) => {
    const req = { user: { id: 'actor', tenantId: 'tenant', language: 'en' }, body };
    let conversation;
    const next = jest.fn(() => {
      conversation = guardrailScope.getStore().conversation_id;
    });
    await guardrails(req, { status: jest.fn().mockReturnThis(), json: jest.fn() }, next);
    expect(next).toHaveBeenCalledTimes(1);
    return { req, conversation };
  };

  test.each([
    ['the new placeholder', { conversationId: 'new' }],
    ['no conversation', {}],
    ['an empty conversation', { conversationId: '' }],
  ])('%s is scoped to the ID the controller will persist', async (_label, fields) => {
    allow();
    // A client cannot choose the generated ID.
    const first = await scoped({ text: 'Hello', generatedConversationId: 'chosen', ...fields });
    const second = await scoped({ text: 'Hello', ...fields });
    expect(first.conversation).toMatch(/^[0-9a-f-]{36}$/);
    expect(first.req.generatedConversationId).toBe(first.conversation);
    // Separate new chats by the same actor never share records.
    expect(second.conversation).not.toBe(first.conversation);
    // The body is unchanged, so the controller still treats the request as a new chat.
    expect(first.req.body.conversationId).toBe(fields.conversationId);
    // The next turn names the persisted ID and keeps its scope.
    const next = await scoped({ text: 'Again', conversationId: first.conversation });
    expect(next.conversation).toBe(first.conversation);
    expect(next.req.generatedConversationId).toBeUndefined();
  });

  test.each([
    ['an existing conversation', { conversationId: 'conversation-1' }, 'conversation-1'],
    ['a regeneration', { conversationId: 'conversation-1', isRegenerate: true }, 'conversation-1'],
    ['the OpenAI-compatible field', { conversation_id: 'conversation-2' }, 'conversation-2'],
  ])('%s keeps its ID', async (_label, fields, expected) => {
    allow();
    const { req, conversation } = await scoped({ text: 'Hello', ...fields });
    expect(conversation).toBe(expected);
    expect(req.generatedConversationId).toBeUndefined();
  });

  test('disabled guardrails leave the controller to generate the ID', async () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    const req = { user: { id: 'actor' }, body: { text: 'Hello', conversationId: 'new' } };
    const next = jest.fn();
    await guardrails(req, {}, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.generatedConversationId).toBeUndefined();
  });
});

describe('Admin Center Content Safety thresholds', () => {
  const stored = {
    singletonKey: 'default',
    contentSafetyThresholds: {
      unclassified: { hate: 'high', sexual: 'medium', violence: 'low', selfHarm: 'high' },
      protected_b: { hate: 'low', sexual: 'low', violence: 'medium', selfHarm: 'low' },
    },
  };
  const allow = () =>
    Response.json({
      decision: 'allow',
      findings: [],
      model: 'qwen3guard_gen_0_6b',
      policy_version: 'test',
      incident_id: null,
      message_key: null,
    });
  const sentContext = (detector) => JSON.parse(String(detector.mock.calls[0][1].body)).context;

  test('an Unclassified request sends the Unclassified levels read when it starts', async () => {
    storeConfig(stored);
    const detector = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => allow());
    const next = jest.fn(() => {
      expect(guardrailScope.getStore().content_safety_thresholds).toEqual({
        hate: 'high',
        sexual: 'medium',
        violence: 'low',
        self_harm: 'high',
      });
    });
    await guardrails(
      { user: { id: 'actor', tenantId: 'tenant' }, body: { text: 'Synthetic request' } },
      { status: jest.fn().mockReturnThis(), json: jest.fn() },
      next,
    );
    expect(next).toHaveBeenCalledTimes(1);
    expect(sentContext(detector)).toMatchObject({
      classification: 'unclassified',
      content_safety_thresholds: {
        hate: 'high',
        sexual: 'medium',
        violence: 'low',
        self_harm: 'high',
      },
    });
  });

  test('a Protected B request sends the Protected B levels of its resolved policies config', async () => {
    const { formatProtectedBConfig } = require('~/server/services/ProtectedBService');
    const detector = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => allow());
    const next = jest.fn();
    await guardrails(
      {
        user: { id: 'actor', tenantId: 'tenant' },
        body: { text: 'Synthetic request', dataClassification: 'protected_b' },
        classificationPoliciesConfig: formatProtectedBConfig(stored),
      },
      { status: jest.fn().mockReturnThis(), json: jest.fn() },
      next,
    );
    expect(next).toHaveBeenCalledTimes(1);
    // The request's own snapshot decides; the singleton is not read again.
    expect(ProtectedBConfig.findOne).not.toHaveBeenCalled();
    expect(sentContext(detector)).toMatchObject({
      classification: 'protected_b',
      content_safety_thresholds: {
        hate: 'low',
        sexual: 'low',
        violence: 'medium',
        self_harm: 'low',
      },
    });
  });

  test.each([
    ['never saved', null],
    ['saved before thresholds existed', { singletonKey: 'default', policies: {} }],
    [
      'invalid',
      {
        contentSafetyThresholds: {
          unclassified: { hate: 'off', sexual: 2, violence: 'none', selfHarm: null },
        },
      },
    ],
  ])(
    'a %s setting sends no thresholds, so the default (medium) applies to every category',
    async (_name, doc) => {
      storeConfig(doc);
      const detector = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => allow());
      const next = jest.fn(() => {
        expect(guardrailScope.getStore().content_safety_thresholds).toBeNull();
      });
      await guardrails(
        { user: { id: 'actor', tenantId: 'tenant' }, body: { text: 'Synthetic request' } },
        { status: jest.fn().mockReturnThis(), json: jest.fn() },
        next,
      );
      expect(next).toHaveBeenCalledTimes(1);
      expect(sentContext(detector)).not.toHaveProperty('content_safety_thresholds');
    },
  );

  test('only the saved, valid categories are sent; the rest use the default (medium)', async () => {
    storeConfig({
      contentSafetyThresholds: { unclassified: { violence: 'low', hate: 'off' } },
    });
    const detector = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => allow());
    await guardrails(
      { user: { id: 'actor', tenantId: 'tenant' }, body: { text: 'Synthetic request' } },
      { status: jest.fn().mockReturnThis(), json: jest.fn() },
      jest.fn(),
    );
    expect(sentContext(detector).content_safety_thresholds).toEqual({ violence: 'low' });
  });

  test('an unreadable setting fails closed before anything is screened', async () => {
    ProtectedBConfig.findOne.mockReturnValue({
      lean: jest.fn().mockRejectedValue(new Error('synthetic database outage')),
    });
    const detector = jest.spyOn(globalThis, 'fetch');
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();
    await guardrails(
      { user: { id: 'actor', tenantId: 'tenant' }, body: { text: 'Synthetic request' } },
      response,
      next,
    );
    expect(next).not.toHaveBeenCalled();
    expect(detector).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(503);
    expect(response.json.mock.calls[0][0].code).toBe('guardrail_unavailable');
    expect(JSON.stringify(response.json.mock.calls)).not.toContain('synthetic database outage');
  });
});

describe('Admin Center jailbreak policy', () => {
  const { invalidateGuardrailCapabilities } = require('@librechat/api');
  const stored = {
    singletonKey: 'default',
    jailbreakPolicy: { unclassified: 'strict', protected_b: 'strict' },
  };
  const profile = {
    model: 'azure-content-safety',
    safety_provider: 'azure',
    model_version: '2024-09-01',
    reasoning_effort: null,
  };
  /** The deployed service: capabilities with `extra`, and an allow for every evaluation. */
  const service = (extra) =>
    jest.spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
      new URL(String(input)).pathname === '/v1/capabilities'
        ? Response.json({
            fingerprint: '0123456789abcdef0123456789abcdef',
            policy_version: 'test',
            safety_provider: 'azure',
            profiles: { unclassified: profile, protected_b: profile },
            max_text_characters: 64000,
            max_input_tokens: null,
            incremental: true,
            attestation_ttl_seconds: 3600,
            max_review_segments: 64,
            ...extra,
          })
        : Response.json({
            decision: 'allow',
            findings: [],
            model: 'qwen3guard_gen_0_6b',
            policy_version: 'test',
            incident_id: null,
            message_key: null,
          }),
    );
  const evaluated = (detector) =>
    detector.mock.calls
      .filter(([input]) => new URL(String(input)).pathname === '/v1/evaluate')
      .map(([, init]) => JSON.parse(String(init.body)).context);
  const run = (req) => {
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn(() => guardrailScope.getStore().jailbreak_policy);
    return guardrails(
      { user: { id: 'actor', tenantId: 'tenant' }, body: { text: 'Synthetic request' }, ...req },
      response,
      next,
    ).then(() => ({ response, next }));
  };

  beforeEach(() => invalidateGuardrailCapabilities());

  test('an unsaved policy scopes standard and sends nothing new', async () => {
    const detector = service({});
    const { next } = await run({});
    expect(next).toHaveReturnedWith('standard');
    expect(evaluated(detector)[0]).not.toHaveProperty('jailbreak_policy');
  });

  test('a saved strict policy reaches a service that advertises it, per classification', async () => {
    const { formatProtectedBConfig } = require('~/server/services/ProtectedBService');
    const detector = service({ jailbreak_policy: true });
    const { next } = await run({
      body: { text: 'Synthetic request', dataClassification: 'protected_b' },
      classificationPoliciesConfig: formatProtectedBConfig({
        ...stored,
        jailbreakPolicy: { unclassified: 'standard', protected_b: 'strict' },
      }),
    });
    expect(next).toHaveReturnedWith('strict');
    expect(evaluated(detector)[0]).toMatchObject({
      classification: 'protected_b',
      jailbreak_policy: 'strict',
    });
  });

  test('strict against an older service fails closed and is never screened as standard', async () => {
    storeConfig(stored);
    const detector = service({});
    const { response, next } = await run({});
    expect(next).not.toHaveBeenCalled();
    expect(evaluated(detector)).toEqual([]);
    expect(response.status).toHaveBeenCalledWith(503);
    expect(response.json.mock.calls[0][0].code).toBe('guardrail_unavailable');
  });
});

describe('Admin Center per-classification screening switch', () => {
  const {
    guardrailsEnabled,
    evaluateGuardrail,
    guardrailsDeploymentEnabled,
    guardrailScreeningOffClassification,
  } = require('@librechat/api');
  const { formatProtectedBConfig } = require('~/server/services/ProtectedBService');
  const allow = () =>
    Response.json({
      decision: 'allow',
      findings: [],
      model: 'qwen3guard_gen_0_6b',
      policy_version: 'test',
      incident_id: null,
      message_key: null,
    });
  /** A request whose classification the server resolved from a stored policies config. */
  const resolved = (dataClassification, doc, body = {}) => ({
    user: { id: 'actor', tenantId: 'tenant' },
    body: { text: 'Synthetic request', dataClassification, ...body },
    classificationPoliciesConfig: formatProtectedBConfig({ singletonKey: 'default', ...doc }),
  });
  const run = async (request, downstream = () => undefined) => {
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const seen = {};
    const next = jest.fn(() => {
      seen.screened = guardrailsEnabled();
      seen.deployment = guardrailsDeploymentEnabled();
      seen.offClassification = guardrailScreeningOffClassification();
      seen.context = guardrailScope.getStore();
      return downstream();
    });
    await guardrails(request, response, next);
    return { response, next, seen };
  };

  test.each([
    ['unclassified', { unclassified: false, protected_b: true }],
    ['protected_b', { unclassified: true, protected_b: false }],
  ])(
    'off for %s: that classification passes unscreened, the other is still screened',
    async (classification, switches) => {
      const other = classification === 'protected_b' ? 'unclassified' : 'protected_b';
      const doc = { guardrailsEnabledByClassification: switches };
      const detector = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => allow());

      const off = await run(resolved(classification, doc), () =>
        // A later boundary of the same request (tool output, model output) inspects nothing.
        evaluateGuardrail('synthetic later boundary', 'output'),
      );
      expect(off.next).toHaveBeenCalledTimes(1);
      expect(off.seen).toEqual({
        screened: false,
        deployment: true,
        offClassification: classification,
        context: undefined,
      });
      await off.next.mock.results[0].value;
      expect(detector).not.toHaveBeenCalled();

      const on = await run(resolved(other, doc));
      expect(on.next).toHaveBeenCalledTimes(1);
      expect(on.seen).toMatchObject({ screened: true, offClassification: undefined });
      expect(on.seen.context.classification).toBe(other);
      expect(detector).toHaveBeenCalledTimes(1);
    },
  );

  test('the client cannot select an unscreened classification or switch', async () => {
    const detector = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => allow());
    storeConfig({ guardrailsEnabledByClassification: { unclassified: true, protected_b: false } });
    // Claims Protected B without server resolution: resolved as Unclassified, still screened.
    const claimed = await run({
      user: { id: 'actor', tenantId: 'tenant' },
      body: {
        text: 'Synthetic request',
        dataClassification: 'protected_b',
        guardrailsEnabled: false,
        guardrailsEnabledByClassification: { unclassified: false },
      },
    });
    expect(claimed.seen.screened).toBe(true);
    expect(claimed.seen.context.classification).toBe('unclassified');
    // Body fields never override the stored switch of a resolved request either.
    const forged = await run(
      resolved(
        'unclassified',
        { guardrailsEnabledByClassification: { unclassified: true } },
        { guardrailsEnabledByClassification: { unclassified: false } },
      ),
    );
    expect(forged.seen.screened).toBe(true);
    expect(detector).toHaveBeenCalledTimes(2);
  });

  test.each([
    ['never saved', undefined],
    ['the string "false"', { unclassified: 'false', protected_b: 'false' }],
    ['zero', { unclassified: 0, protected_b: 0 }],
    ['null', { unclassified: null, protected_b: null }],
    ['an array', [false, false]],
  ])('screens both classifications when the switch is %s', async (_name, switches) => {
    const detector = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => allow());
    const doc = switches === undefined ? {} : { guardrailsEnabledByClassification: switches };
    for (const classification of ['unclassified', 'protected_b']) {
      const { seen } = await run(resolved(classification, doc));
      expect(seen.screened).toBe(true);
    }
    expect(detector).toHaveBeenCalledTimes(2);
  });

  test('reads the stored switch when no policies config was resolved', async () => {
    storeConfig({ guardrailsEnabledByClassification: { unclassified: false } });
    const detector = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => allow());
    const { seen } = await run({
      user: { id: 'actor', tenantId: 'tenant' },
      body: { text: 'Synthetic request' },
    });
    expect(seen).toMatchObject({ screened: false, offClassification: 'unclassified' });
    expect(ProtectedBConfig.findOne).toHaveBeenCalledTimes(1);
    expect(detector).not.toHaveBeenCalled();
  });

  test('an unreadable switch fails closed: the request is refused, never unscreened', async () => {
    ProtectedBConfig.findOne.mockReturnValue({
      lean: jest.fn().mockRejectedValue(new Error('synthetic database outage')),
    });
    const detector = jest.spyOn(globalThis, 'fetch');
    const { response, next } = await run({
      user: { id: 'actor', tenantId: 'tenant' },
      body: { text: 'Synthetic request' },
    });
    expect(next).not.toHaveBeenCalled();
    expect(detector).not.toHaveBeenCalled();
    expect(response.status).toHaveBeenCalledWith(503);
    expect(JSON.stringify(response.json.mock.calls)).not.toContain('synthetic database outage');
  });

  test('the decision is a per-request snapshot: a later Admin Center change does not alter it', async () => {
    const detector = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => allow());
    const { next } = await run(
      resolved('unclassified', { guardrailsEnabledByClassification: { unclassified: false } }),
      async () => {
        // Turned back on while the request is still running.
        storeConfig({ guardrailsEnabledByClassification: { unclassified: true } });
        await new Promise((resolve) => setTimeout(resolve, 1));
        expect(guardrailsEnabled()).toBe(false);
        await evaluateGuardrail('synthetic later boundary', 'output');
      },
    );
    await next.mock.results[0].value;
    expect(detector).not.toHaveBeenCalled();
  });

  test('a deployment without guardrails is unaffected by the switch', async () => {
    process.env.GUARDRAILS_ENABLED = 'false';
    const { seen, next } = await run(
      resolved('protected_b', { guardrailsEnabledByClassification: { protected_b: true } }),
    );
    expect(next).toHaveBeenCalledTimes(1);
    expect(seen).toMatchObject({
      screened: false,
      deployment: false,
      offClassification: undefined,
    });
  });
});
