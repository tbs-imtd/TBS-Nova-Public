const express = require('express');
const request = require('supertest');

jest.mock('~/server/middleware/requireJwtAuth', () => (req, _res, next) => {
  req.user = { id: 'synthetic-user', tenantId: 'synthetic-tenant' };
  next();
});
jest.mock('~/server/middleware', () => {
  const pass = (_req, _res, next) => next();
  return {
    createImportLimiters: () => ({ importIpLimiter: pass, importUserLimiter: pass }),
    createForkLimiters: () => ({ forkIpLimiter: pass, forkUserLimiter: pass }),
    validateConvoAccess: pass,
    configMiddleware: pass,
  };
});
// No database: the stored singleton reads as never saved, so screening uses medium thresholds.
jest.mock('~/models/ProtectedBConfig', () => ({
  findOne: jest.fn(() => ({ lean: jest.fn(async () => null) })),
}));
jest.mock('~/server/utils/import/fork', () => ({
  forkConversation: jest.fn(),
  duplicateConversation: jest.fn(),
}));
const { forkConversation, duplicateConversation } = require('~/server/utils/import/fork');
const router = require('../convos');
const originalEnv = { ...process.env };

beforeEach(() => {
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'synthetic-test-token-'.repeat(3);
  process.env.GUARDRAILS_LEDGER_SECRET = 'synthetic-test-ledger-secret-0123456789';
  const result = {
    messages: [
      {
        conversationId: 'synthetic-copy',
        text: 'SYNTHETIC-COPIED-REPORT',
        metadata: { classification: 'protected_b', deepResearch: { sourceAnalysis: true } },
      },
    ],
  };
  forkConversation.mockResolvedValue(result);
  duplicateConversation.mockResolvedValue(result);
  jest.spyOn(globalThis, 'fetch').mockImplementation(async () =>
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

test.each(['fork', 'duplicate'])(
  'the %s response cannot release unscreened copied research',
  async (operation) => {
    const app = express();
    app.use(express.json());
    app.use('/api/convos', router);
    const response = await request(app)
      .post(`/api/convos/${operation}`)
      .send({ conversationId: 'synthetic-original' });
    expect(response.status).toBe(422);
    expect(response.body.code).toBe('guardrail_blocked');
    expect(JSON.stringify(response.body)).not.toContain('SYNTHETIC-COPIED-REPORT');
  },
);
