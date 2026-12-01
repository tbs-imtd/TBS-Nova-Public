const express = require('express');
const request = require('supertest');
const axios = require('axios');
const catalogueResponseFixture = require('../../../../packages/data-provider/src/__fixtures__/model-policy-catalogue.response.json');
const mockInvalidatePublishedModelPolicyCache = jest.fn();
const mockLogger = { error: jest.fn() };

jest.mock('axios', () => ({ request: jest.fn() }));
jest.mock('librechat-data-provider', () =>
  jest.requireActual('../../../../packages/data-provider/dist/index.js'),
);
jest.mock('~/server/services/NovaModelPolicyService', () => ({
  invalidatePublishedModelPolicyCache: (...args) =>
    mockInvalidatePublishedModelPolicyCache(...args),
}));
jest.mock('@librechat/data-schemas', () => ({
  logger: mockLogger,
}));

describe('admin model policy proxy', () => {
  const originalBaseUrl = process.env.NOVA_API_BASE_URL;
  const timestamp = '2026-08-07T12:00:00.000Z';
  const author = { id: 'admin-1', displayName: 'Nova Administrator' };
  const commonPolicy = {
    schemaVersion: 1,
    scope: { kind: 'global', key: 'global' },
    version: 1,
    catalogueVersion: catalogueResponseFixture.catalogue.catalogueVersion,
    changeSummary: 'Initial model policy',
    assignments: catalogueResponseFixture.catalogue.fallbackAssignments,
    billing: [
      {
        modelId: 'azureOpenAI:gpt-5.1',
        ptuBacked: true,
        pricing: { inputCadPerMillion: 1.5, outputCadPerMillion: 12 },
      },
    ],
    createdBy: author,
    createdAt: timestamp,
    updatedBy: author,
    updatedAt: timestamp,
  };
  const draftPolicy = { ...commonPolicy, status: 'draft' };
  const publishedPolicy = {
    ...commonPolicy,
    status: 'published',
    publishedBy: author,
    publishedAt: timestamp,
  };

  const createApp = () => {
    const router = require('./modelPolicy');
    const app = express();
    app.use(express.json());
    app.use('/api/admin/model-policy', router);
    return app;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockInvalidatePublishedModelPolicyCache.mockResolvedValue(undefined);
    process.env.NOVA_API_BASE_URL = 'http://nova-api.internal:3080';
  });

  afterAll(() => {
    if (originalBaseUrl === undefined) {
      delete process.env.NOVA_API_BASE_URL;
    } else {
      process.env.NOVA_API_BASE_URL = originalBaseUrl;
    }
  });

  it('forwards the operator bearer token and returns only Nova catalogue output', async () => {
    axios.request.mockResolvedValue({
      status: 200,
      data: catalogueResponseFixture,
    });

    const response = await request(createApp())
      .get('/api/admin/model-policy/catalogue')
      .set('authorization', 'Bearer operator-token')
      .set('x-tenant-id', 'tenant-a')
      .expect(200);

    expect(axios.request).toHaveBeenCalledWith({
      method: 'GET',
      url: 'http://nova-api.internal:3080/api/admin/model-policy/catalogue',
      headers: {
        authorization: 'Bearer operator-token',
        'x-tenant-id': 'tenant-a',
      },
      timeout: 10000,
      validateStatus: expect.any(Function),
    });
    expect(response.body).toEqual(catalogueResponseFixture);
  });

  it('passes Nova validation status and body through without interpreting policy', async () => {
    axios.request.mockResolvedValue({
      status: 200,
      data: {
        validation: {
          valid: false,
          issues: [
            {
              code: 'missing_assignment',
              path: ['assignments', 'work_default'],
              messageKey: 'model_policy.validation.missing_assignment',
              assignmentKey: 'work_default',
            },
          ],
        },
      },
    });
    const payload = { catalogueVersion: 'a'.repeat(64), assignments: {}, billing: [] };

    const response = await request(createApp())
      .post('/api/admin/model-policy/validate')
      .set('authorization', 'Bearer operator-token')
      .send(payload)
      .expect(200);

    expect(axios.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'POST',
        data: payload,
        url: 'http://nova-api.internal:3080/api/admin/model-policy/validate',
      }),
    );
    expect(response.body.validation.valid).toBe(false);
  });

  it('returns a stable 502 contract when Nova is unreachable', async () => {
    axios.request.mockRejectedValue(new Error('connect ECONNREFUSED'));

    const response = await request(createApp())
      .get('/api/admin/model-policy/catalogue')
      .set('authorization', 'Bearer operator-token')
      .expect(502);

    expect(response.body).toEqual({
      error: 'Nova model policy service is unavailable',
      error_code: 'NOVA_MODEL_POLICY_UNAVAILABLE',
    });
  });

  it('rejects a successful Nova response containing fields outside the public contract', async () => {
    axios.request.mockResolvedValue({
      status: 200,
      data: {
        ...catalogueResponseFixture,
        apiKey: 'must-not-cross-the-boundary',
      },
    });

    const response = await request(createApp())
      .get('/api/admin/model-policy/catalogue')
      .set('authorization', 'Bearer operator-token')
      .expect(502);

    expect(response.body.error_code).toBe('NOVA_MODEL_POLICY_CONTRACT_INVALID');
    expect(JSON.stringify(response.body)).not.toContain('must-not-cross-the-boundary');
  });

  it.each([
    ['get', '/state', { draft: draftPolicy, published: publishedPolicy }, undefined],
    ['put', '/draft', { policy: draftPolicy }, { changeSummary: 'Draft update' }],
    [
      'delete',
      '/draft',
      { discardedVersion: 1 },
      { expectedVersion: 1, expectedUpdatedAt: timestamp },
    ],
    ['post', '/publish', { policy: publishedPolicy }, { expectedVersion: 1 }],
    ['get', '/history', { policies: [publishedPolicy] }, undefined],
    ['post', '/rollback', { policy: publishedPolicy }, { targetVersion: 1 }],
  ])(
    'forwards and validates the %s %s lifecycle contract',
    async (method, path, upstreamBody, payload) => {
      axios.request.mockResolvedValue({ status: 200, data: upstreamBody });

      let pendingRequest = request(createApp())
        [method](`/api/admin/model-policy${path}`)
        .set('authorization', 'Bearer operator-token');
      if (payload) {
        pendingRequest = pendingRequest.send(payload);
      }
      const response = await pendingRequest.expect(200);

      expect(axios.request).toHaveBeenCalledWith(
        expect.objectContaining({
          method: method.toUpperCase(),
          url: `http://nova-api.internal:3080/api/admin/model-policy${path}`,
          ...(payload ? { data: payload } : {}),
        }),
      );
      expect(response.body).toEqual(upstreamBody);
      expect(mockInvalidatePublishedModelPolicyCache).toHaveBeenCalledTimes(
        path === '/publish' || path === '/rollback' ? 1 : 0,
      );
    },
  );

  it.each([
    ['/publish', { policy: publishedPolicy }],
    ['/rollback', { policy: publishedPolicy }],
  ])('preserves successful %s responses when cache invalidation fails', async (path, body) => {
    axios.request.mockResolvedValue({ status: 200, data: body });
    mockInvalidatePublishedModelPolicyCache.mockRejectedValue(new Error('cache unavailable'));

    const response = await request(createApp())
      .post(`/api/admin/model-policy${path}`)
      .set('authorization', 'Bearer operator-token')
      .send({ expectedVersion: 1 })
      .expect(200);

    expect(response.body).toEqual(body);
    expect(mockLogger.error).toHaveBeenCalledWith(
      '[admin/modelPolicy] Failed to invalidate the published policy cache',
      expect.objectContaining({ message: 'cache unavailable', path }),
    );
  });

  it('does not invalidate the cache when Nova rejects publication', async () => {
    axios.request.mockResolvedValue({ status: 409, data: { error: 'conflict' } });

    await request(createApp())
      .post('/api/admin/model-policy/publish')
      .set('authorization', 'Bearer operator-token')
      .send({ expectedVersion: 1 })
      .expect(409);

    expect(mockInvalidatePublishedModelPolicyCache).not.toHaveBeenCalled();
  });

  it('does not invalidate the cache for an invalid successful publish contract', async () => {
    axios.request.mockResolvedValue({
      status: 200,
      data: { policy: { ...publishedPolicy, apiKey: 'must-not-cross-the-boundary' } },
    });

    await request(createApp())
      .post('/api/admin/model-policy/publish')
      .set('authorization', 'Bearer operator-token')
      .send({ expectedVersion: 1 })
      .expect(502);

    expect(mockInvalidatePublishedModelPolicyCache).not.toHaveBeenCalled();
  });
});
