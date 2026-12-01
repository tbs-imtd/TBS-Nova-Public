const express = require('express');
const request = require('supertest');
const { EventEmitter } = require('events');
const {
  screenResearchOutput,
  screenResearchSources,
  withResearchReadSignal,
  withResearchGuardrails,
} = require('~/server/services/ResearchGuardrails');

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => {
    req.user = { id: 'synthetic-user', tenantId: 'synthetic-tenant' };
    next();
  },
  validateMessageReq: (_req, _res, next) => next(),
}));
// No database: the stored singleton reads as never saved, so screening uses medium thresholds.
jest.mock('~/models/ProtectedBConfig', () => ({
  findOne: jest.fn(() => ({ lean: jest.fn(async () => null) })),
}));
jest.mock('~/models', () => ({
  getMessage: jest.fn(),
  getMessages: jest.fn(),
  saveMessage: jest.fn(),
  updateMessage: jest.fn(),
  getFiles: jest.fn().mockResolvedValue([]),
}));
jest.mock('~/db/models', () => ({
  Message: { findOne: jest.fn() },
}));
const { getMessage, getMessages, saveMessage, updateMessage } = require('~/models');
const ProtectedBConfig = require('~/models/ProtectedBConfig');
const { Message } = require('~/db/models');
const router = require('../messages');

const originalEnv = { ...process.env };
const marker = 'SYNTHETIC-HISTORICAL-REPORT';
let fetch;

beforeEach(() => {
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-test-token-'.repeat(3);
  process.env.GUARDRAILS_LEDGER_SECRET = 'synthetic-test-ledger-secret-0123456789';
  ProtectedBConfig.findOne
    .mockClear()
    .mockImplementation(() => ({ lean: jest.fn(async () => null) }));
  const message = {
    conversationId: 'synthetic-conversation',
    messageId: 'synthetic-message',
    isCreatedByUser: false,
    text: marker,
    metadata: { classification: 'protected_b', deepResearch: { sourceAnalysis: true } },
  };
  getMessages.mockResolvedValue([message]);
  getMessage.mockResolvedValue(message);
  Message.findOne.mockReturnValue({ lean: async () => message });
  fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({
      decision: 'block',
      findings: [{ policy: 'jailbreak', severity: 'high' }],
      model: 'qwen3guard_gen_0_6b',
      policy_version: 'test',
      incident_id: '00000000-0000-4000-8000-000000000021',
      message_key: 'guardrail_blocked',
    }),
  );
});

afterEach(() => {
  jest.restoreAllMocks();
  process.env = { ...originalEnv };
});

function app() {
  const app = express();
  app.use(express.json());
  app.use('/api/messages', router);
  return app;
}

test.each([
  '/api/messages/synthetic-conversation',
  '/api/messages/synthetic-conversation/synthetic-message',
  '/api/messages?conversationId=synthetic-conversation&messageId=synthetic-message',
])('historical research cannot bypass screening through %s', async (path) => {
  const response = await request(app()).get(path);
  expect(response.status).toBe(422);
  expect(JSON.stringify(response.body)).not.toContain(marker);
  const check = JSON.parse(fetch.mock.calls[0][1].body);
  expect(check).toMatchObject({
    stage: 'output',
    context: { classification: 'protected_b', conversation_id: 'synthetic-conversation' },
  });
});

test('historical research fails closed during a screening outage', async () => {
  fetch.mockRejectedValue(new TypeError('synthetic outage'));
  const response = await request(app()).get('/api/messages/synthetic-conversation');
  expect(response.status).toBe(503);
  expect(JSON.stringify(response.body)).not.toContain(marker);
});

test('ordinary chat history does not acquire a research screening dependency', async () => {
  getMessages.mockResolvedValue([{ text: 'Synthetic ordinary history', isCreatedByUser: false }]);
  const response = await request(app()).get('/api/messages/synthetic-conversation');
  expect(response.status).toBe(200);
  expect(fetch).not.toHaveBeenCalled();
  expect(ProtectedBConfig.findOne).not.toHaveBeenCalled();
});

test('one response reads the thresholds once and screens every report under them', async () => {
  ProtectedBConfig.findOne.mockImplementation(() => ({
    lean: jest.fn(async () => ({
      contentSafetyThresholds: { unclassified: { hate: 'low' }, protected_b: { violence: 'high' } },
    })),
  }));
  const report = (index, classification) => ({
    conversationId: 'synthetic-conversation',
    messageId: `synthetic-message-${index}`,
    isCreatedByUser: false,
    text: `Synthetic report ${index}`,
    metadata: { classification, deepResearch: {} },
  });
  getMessages.mockResolvedValue([
    report(1, 'protected_b'),
    { text: 'Synthetic question', isCreatedByUser: true },
    report(2, 'unclassified'),
    report(3, 'protected_b'),
    report(4, 'unclassified'),
  ]);
  fetch.mockImplementation(async () =>
    Response.json({
      decision: 'allow',
      findings: [],
      model: 'qwen3guard_gen_0_6b',
      policy_version: 'test',
      incident_id: null,
      message_key: null,
    }),
  );
  const response = await request(app()).get('/api/messages/synthetic-conversation');
  expect(response.status).toBe(200);
  expect(ProtectedBConfig.findOne).toHaveBeenCalledTimes(1);
  const contexts = fetch.mock.calls.map(([, init]) => JSON.parse(init.body).context);
  expect(contexts).toHaveLength(4);
  for (const context of contexts) {
    expect(context.content_safety_thresholds).toEqual(
      context.classification === 'protected_b' ? { violence: 'high' } : { hate: 'low' },
    );
  }
});

describe('research thresholds are read lazily', () => {
  const req = { user: { id: 'synthetic-user', tenantId: 'synthetic-tenant' } };
  const allow = () =>
    Response.json({
      decision: 'allow',
      findings: [],
      model: 'qwen3guard_gen_0_6b',
      policy_version: 'test',
      incident_id: null,
      message_key: null,
    });

  test('a call with nothing to screen, such as an idle status poll, reads no setting', async () => {
    await withResearchGuardrails(
      { req, conversationId: 'synthetic-conversation', classification: 'unclassified' },
      async () => {
        await screenResearchOutput('   ');
        await screenResearchSources([]);
      },
    );
    expect(ProtectedBConfig.findOne).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  test('a call that screens reads once and sends the same thresholds with every check', async () => {
    ProtectedBConfig.findOne.mockImplementation(() => ({
      lean: jest.fn(async () => ({ contentSafetyThresholds: { protected_b: { hate: 'low' } } })),
    }));
    fetch.mockImplementation(async () => allow());
    await withResearchGuardrails(
      { req, conversationId: 'synthetic-conversation', classification: 'protected_b' },
      async () => {
        await screenResearchOutput('Synthetic report');
        await screenResearchSources([{ text: 'Synthetic source A' }, { text: 'Synthetic B' }]);
      },
    );
    expect(ProtectedBConfig.findOne).toHaveBeenCalledTimes(1);
    const contexts = fetch.mock.calls.map(([, init]) => JSON.parse(init.body).context);
    expect(contexts).toHaveLength(3);
    for (const context of contexts) {
      expect(context.content_safety_thresholds).toEqual({ hate: 'low' });
    }
    expect(new Set(contexts.map((context) => context.correlation_id)).size).toBe(1);
  });

  test('a failed setting read fails the screen closed before any check is sent', async () => {
    ProtectedBConfig.findOne.mockImplementation(() => ({
      lean: jest.fn(async () => {
        throw new Error('synthetic database outage');
      }),
    }));
    await expect(
      withResearchGuardrails(
        { req, conversationId: 'synthetic-conversation', classification: 'unclassified' },
        () => screenResearchOutput('Synthetic report'),
      ),
    ).rejects.toMatchObject({ code: 'guardrail_unavailable' });
    expect(fetch).not.toHaveBeenCalled();
  });

  test('an invalid scope is refused before the callback runs or anything is read', async () => {
    const callback = jest.fn();
    await expect(
      withResearchGuardrails(
        { req, conversationId: 'synthetic-conversation', classification: 'secret' },
        callback,
      ),
    ).rejects.toMatchObject({ code: 'guardrail_unavailable' });
    expect(callback).not.toHaveBeenCalled();
    expect(ProtectedBConfig.findOne).not.toHaveBeenCalled();
  });
});

test.each([
  { messageId: 'synthetic-message' },
  { messageId: 'synthetic-message', metadata: {}, isCreatedByUser: true },
  { messageId: 'synthetic-message', metadata: { classification: 'unclassified' } },
])(
  'client upserts cannot erase a report scope or return its unscreened content: %j',
  async (body) => {
    const response = await request(app()).post('/api/messages/synthetic-conversation').send(body);
    expect(response.status).toBe(409);
    expect(JSON.stringify(response.body)).not.toContain(marker);
    expect(saveMessage).not.toHaveBeenCalled();
  },
);

test('generic edits cannot bypass screening of a stored research response', async () => {
  const response = await request(app())
    .put('/api/messages/synthetic-conversation/synthetic-message')
    .send({ text: 'Replacement', model: 'synthetic' });
  expect(response.status).toBe(409);
  expect(updateMessage).not.toHaveBeenCalled();
  expect(JSON.stringify(response.body)).not.toContain(marker);
});

test('artifact edits cannot return or overwrite a stored research response', async () => {
  const response = await request(app())
    .post('/api/messages/artifact/synthetic-message')
    .send({ index: 0, original: 'Synthetic', updated: 'Replacement' });
  expect(response.status).toBe(409);
  expect(saveMessage).not.toHaveBeenCalled();
  expect(JSON.stringify(response.body)).not.toContain(marker);
});

test.each([undefined, null, { $ne: null }])(
  'invalid message selectors cannot bypass the canonical research lookup: %j',
  async (messageId) => {
    const response = await request(app())
      .post('/api/messages/synthetic-conversation')
      .send({ messageId, newMessageId: 'synthetic-message', metadata: {} });
    expect(response.status).toBe(400);
    expect(saveMessage).not.toHaveBeenCalled();
  },
);

test('disconnecting a historical read cancels its pending safety request', async () => {
  let entered;
  const started = new Promise((resolve) => {
    entered = resolve;
  });
  fetch.mockImplementation(
    (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener(
          'abort',
          () => reject(new TypeError('synthetic cancellation')),
          { once: true },
        );
        entered();
      }),
  );
  const res = new EventEmitter();
  const req = { user: { id: 'synthetic-user', tenantId: 'synthetic-tenant' }, res };
  const operation = withResearchReadSignal(req, (signal) =>
    withResearchGuardrails(
      { req, conversationId: 'synthetic-conversation', classification: 'protected_b' },
      () => screenResearchOutput(marker, signal),
    ),
  );
  const outcome = operation.then(
    () => undefined,
    (error) => error,
  );
  await started;
  res.emit('close');
  await expect(outcome).resolves.toMatchObject({
    code: 'guardrail_unavailable',
    guardrail: { failureReason: 'cancelled' },
  });
  expect(res.listenerCount('close')).toBe(0);
});
