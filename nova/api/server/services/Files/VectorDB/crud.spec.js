jest.mock('axios', () => ({
  delete: jest.fn(),
  post: jest.fn(),
  isAxiosError: (error) => error?.isAxiosError === true,
}));
jest.mock('@librechat/api', () => ({
  logAxiosError: jest.fn(),
  generateShortLivedToken: jest.fn(() => 'test-token'),
}));
jest.mock('@librechat/data-schemas', () => ({ logger: { warn: jest.fn() } }));
jest.mock('~/server/services/ServiceUsageService', () => ({
  createRagMeteringRequest: jest.fn(() => ({ headers: {} })),
  recordRagServiceUsage: jest.fn(),
}));
jest.mock('fs', () => ({
  ...jest.requireActual('fs'),
  createReadStream: jest.fn(() => 'synthetic-stream'),
}));
jest.mock('form-data', () =>
  jest.fn(() => ({ append: jest.fn(), getHeaders: jest.fn(() => ({})) })),
);
const axios = require('axios');
const { deleteVectors, uploadVectors } = require('./crud');
const { logAxiosError } = require('@librechat/api');
const { logger } = require('@librechat/data-schemas');

const originalUrl = process.env.RAG_API_URL;
afterAll(() => {
  if (originalUrl === undefined) {
    delete process.env.RAG_API_URL;
  } else {
    process.env.RAG_API_URL = originalUrl;
  }
});
beforeEach(() => {
  jest.clearAllMocks();
  process.env.RAG_API_URL = 'http://rag.test';
});

it.each([
  { rule: 'jailbreak', status: 422 },
  { rule: 'protected_material', status: 422 },
  { rule: undefined, status: 502 },
  { rule: 'jailbreak', status: 400, code: 'content_safety_rejected' },
  { rule: 'protected_material', status: 400, code: 'content_safety_rejected' },
  { rule: 'hate', status: 400, code: 'content_safety_rejected' },
  { rule: undefined, status: 503, code: 'content_safety_unavailable' },
])(
  'forwards safe upload metadata for $status / $rule without provider details',
  async ({ rule, status, code }) => {
    const errorId = '387882c7-9682-4b5c-9897-ed73ead71546';
    axios.post.mockRejectedValueOnce({
      isAxiosError: true,
      message: 'synthetic-private-provider-error',
      response: {
        status,
        data: { code, detail: 'synthetic-private-provider-body' },
        headers: {
          'x-nova-guardrail-error-id': errorId,
          ...(rule ? { 'x-nova-guardrail-rule-id': rule } : {}),
          'x-nova-guardrail-evaluation-ms': '1326',
        },
      },
    });
    await expect(
      uploadVectors({
        req: { user: { id: 'synthetic-user' } },
        file: { path: '/fixture' },
        file_id: 'synthetic-file',
      }),
    ).rejects.toMatchObject({
      librechatUpstreamUpload: true,
      guardrail: { errorId, ruleIds: rule ? [rule] : [], evaluationMs: 1326 },
    });
    expect(logAxiosError).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      `guardrails.upload.rejected error_reference=${errorId} rule_ids=${rule ?? 'none'} evaluation_ms=1326`,
    );
  },
);

it.each([
  { status: 400, code: 'content_safety_rejected' },
  { status: 503, code: 'content_safety_unavailable' },
])(
  'does not expose a current-service safety body without diagnostics ($status)',
  async ({ status, code }) => {
    axios.post.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status, data: { code, detail: 'synthetic-private-provider-body' } },
    });
    await expect(
      uploadVectors({
        req: { user: { id: 'synthetic-user' } },
        file: { path: '/fixture' },
        file_id: 'synthetic-file',
      }),
    ).rejects.toMatchObject({
      message: 'Upload safety checks unavailable.',
      guardrail: { errorId: expect.any(String), ruleIds: [], evaluationMs: null },
    });
    expect(logAxiosError).not.toHaveBeenCalled();
  },
);

it('does not report a triggered rule for a current-service provider outage', async () => {
  axios.post.mockRejectedValueOnce({
    isAxiosError: true,
    response: {
      status: 503,
      data: { code: 'content_safety_unavailable', detail: 'synthetic-private-provider-body' },
      headers: {
        'x-nova-guardrail-error-id': '387882c7-9682-4b5c-9897-ed73ead71546',
        'x-nova-guardrail-rule-id': 'jailbreak',
        'x-nova-guardrail-evaluation-ms': '1326',
      },
    },
  });
  await expect(
    uploadVectors({
      req: { user: { id: 'synthetic-user' } },
      file: { path: '/fixture' },
      file_id: 'synthetic-file',
    }),
  ).rejects.toMatchObject({
    message: 'Upload safety checks unavailable.',
    guardrail: { errorId: expect.any(String), ruleIds: [], evaluationMs: null },
  });
  expect(logAxiosError).not.toHaveBeenCalled();
});

it.each([
  { 'x-nova-guardrail-error-id': 'synthetic-private-document' },
  {
    'x-nova-guardrail-error-id': '387882c7-9682-4b5c-9897-ed73ead71546',
    'x-nova-guardrail-rule-id': 'synthetic-private-document',
  },
  {
    'x-nova-guardrail-error-id': '387882c7-9682-4b5c-9897-ed73ead71546',
    'x-nova-guardrail-evaluation-ms': '-1',
  },
  {
    'x-nova-guardrail-error-id': '387882c7-9682-4b5c-9897-ed73ead71546',
    'x-nova-guardrail-evaluation-ms': '1.5',
  },
])(
  'rejects malformed upload diagnostic headers without echoing provider content',
  async (headers) => {
    axios.post.mockRejectedValueOnce({
      isAxiosError: true,
      response: {
        status: 422,
        data: { detail: 'synthetic-private-document' },
        headers,
      },
    });
    await expect(
      uploadVectors({
        req: { user: { id: 'synthetic-user' } },
        file: { path: '/fixture' },
        file_id: 'synthetic-file',
      }),
    ).rejects.toMatchObject({
      message: 'Upload safety checks unavailable.',
      guardrail: { errorId: expect.any(String), ruleIds: [], evaluationMs: null },
    });
    expect(logAxiosError).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringMatching(
        /^guardrails\.upload\.diagnostics_invalid error_reference=[a-f0-9-]{36} rule_ids=none evaluation_ms=unavailable$/,
      ),
    );
  },
);

it.each([
  { status: 422, detail: 'Upload blocked by Content Safety (jailbreak).', rule: 'jailbreak' },
  {
    status: 422,
    detail: 'Upload blocked by Content Safety (protected_material).',
    rule: 'protected_material',
  },
  {
    status: 502,
    detail: 'Content Safety check failed: Content Safety call failed (401): synthetic-private-body',
  },
])(
  'maps the legacy RAG $status safety refusal to stable metadata',
  async ({ status, detail, rule }) => {
    axios.post.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status, data: { detail } },
    });
    const error = await uploadVectors({
      req: { user: { id: 'synthetic-user' } },
      file: { path: '/fixture' },
      file_id: 'synthetic-file',
    }).catch((err) => err);
    expect(error).toMatchObject({
      message: rule ? 'Upload blocked by Content Safety.' : 'Upload safety checks unavailable.',
      librechatUpstreamUpload: true,
      guardrail: { errorId: expect.any(String), ruleIds: rule ? [rule] : [], evaluationMs: null },
    });
    expect(error.upstreamHttpStatus).toBe(status === 422 ? 422 : undefined);
    expect(JSON.stringify(error)).not.toContain('synthetic-private-body');
    expect(logAxiosError).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      `guardrails.upload.rejected source=legacy_rag error_reference=${error.guardrail.errorId} rule_ids=${rule ?? 'none'} evaluation_ms=unavailable`,
    );
  },
);

it.each([
  { status: 422, detail: 'Unable to extract text from synthetic.pdf' },
  { status: 422, detail: 'Upload blocked by Content Safety (self_harm).' },
  { status: 422, detail: 'Upload blocked by Content Safety (jailbreak). trailing' },
  { status: 422, detail: ['Upload blocked by Content Safety (jailbreak).'] },
  { status: 400, detail: 'Upload blocked by Content Safety (jailbreak).' },
  { status: 502, detail: 'Bad gateway' },
  { status: 500, detail: 'Content Safety check failed: synthetic' },
])(
  'does not treat other legacy $status responses as safety outcomes',
  async ({ status, detail }) => {
    axios.post.mockRejectedValueOnce({
      isAxiosError: true,
      response: { status, data: { detail } },
    });
    const error = await uploadVectors({
      req: { user: { id: 'synthetic-user' } },
      file: { path: '/fixture' },
      file_id: 'synthetic-file',
    }).catch((err) => err);
    expect(error.guardrail).toBeUndefined();
    expect(logAxiosError).toHaveBeenCalled();
  },
);

it.each([
  new Error('connection reset'),
  Object.assign(new Error('request timed out'), { code: 'ETIMEDOUT' }),
  Object.assign(new Error('forbidden'), { response: { status: 403 } }),
])('preserves vector failures for retry: %s', async (error) => {
  axios.delete.mockRejectedValueOnce(error);
  await expect(
    deleteVectors({ user: { id: 'owner' } }, { file_id: 'file', embedded: true }),
  ).rejects.toMatchObject({
    message: 'Vector deletion failed',
    status: error.response?.status,
    code: error.code,
  });
});

it('accepts an already absent vector document', async () => {
  axios.delete.mockRejectedValueOnce({ response: { status: 404 } });
  await expect(
    deleteVectors({ user: { id: 'owner' } }, { file_id: 'file', embedded: true }),
  ).resolves.toBeUndefined();
});

it('retains embedded files when RAG configuration is unavailable', async () => {
  delete process.env.RAG_API_URL;
  await expect(
    deleteVectors({ user: { id: 'owner' } }, { file_id: 'file', embedded: true }),
  ).rejects.toThrow('not configured');
  expect(axios.delete).not.toHaveBeenCalled();
});
