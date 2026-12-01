const express = require('express');
const request = require('supertest');
const axios = require('axios');

jest.mock('axios', () => ({ request: jest.fn() }));
jest.mock('librechat-data-provider', () =>
  jest.requireActual('../../../../packages/data-provider/dist/index.js'),
);
jest.mock('@librechat/data-schemas', () => ({
  logger: { error: jest.fn() },
}));

describe('admin FinOps policy proxy', () => {
  const originalBaseUrl = process.env.NOVA_API_BASE_URL;
  const timestamp = '2026-08-09T12:00:00.000Z';
  const author = { id: 'admin-1', displayName: 'Nova Administrator' };
  const settings = {
    currency: 'CAD',
    enforcementMode: 'soft_request_boundary',
    organizationMonthlyBudgetCAD: 5000,
    tiers: {
      plus: { monthlyBudgetCAD: 25 },
      pro: { monthlyBudgetCAD: 100 },
    },
    userOverrides: [],
    alerts: {
      thresholdsPercent: [75, 90, 100],
      forecastOverrunEnabled: true,
      recipientEmails: ['finops@example.gc.ca'],
    },
  };
  const commonPolicy = {
    schemaVersion: 1,
    scope: { kind: 'global', key: 'global' },
    version: 1,
    changeSummary: 'Initial Canadian-dollar envelopes',
    settings,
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
    const router = require('./finOpsPolicy');
    const app = express();
    app.use(express.json());
    app.use('/api/admin/finops-policy', router);
    return app;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NOVA_API_BASE_URL = 'http://nova-api.internal:3080';
  });

  afterAll(() => {
    if (originalBaseUrl === undefined) {
      delete process.env.NOVA_API_BASE_URL;
    } else {
      process.env.NOVA_API_BASE_URL = originalBaseUrl;
    }
  });

  it('forwards operator authorization and tenant context', async () => {
    axios.request.mockResolvedValue({
      status: 200,
      data: { draft: draftPolicy, published: publishedPolicy },
    });

    const response = await request(createApp())
      .get('/api/admin/finops-policy/state')
      .set('authorization', 'Bearer operator-token')
      .set('x-tenant-id', 'tenant-a')
      .expect(200);

    expect(axios.request).toHaveBeenCalledWith({
      method: 'GET',
      url: 'http://nova-api.internal:3080/api/admin/finops-policy/state',
      headers: {
        authorization: 'Bearer operator-token',
        'x-tenant-id': 'tenant-a',
      },
      timeout: 10000,
      validateStatus: expect.any(Function),
    });
    expect(response.body).toEqual({ draft: draftPolicy, published: publishedPolicy });
  });

  it.each([
    ['post', '/validate', { validation: { valid: true, issues: [] } }, { settings }],
    ['put', '/draft', { policy: draftPolicy }, { changeSummary: 'Draft update', settings }],
    [
      'delete',
      '/draft',
      { discardedVersion: 1 },
      { expectedVersion: 1, expectedUpdatedAt: timestamp },
    ],
    [
      'post',
      '/publish',
      { policy: publishedPolicy },
      { expectedVersion: 1, expectedUpdatedAt: timestamp },
    ],
    ['get', '/history', { policies: [publishedPolicy] }, undefined],
    [
      'post',
      '/rollback',
      { policy: publishedPolicy },
      { targetVersion: 1, expectedPublishedVersion: 2, changeSummary: 'Restore v1' },
    ],
  ])('forwards and validates the %s %s lifecycle contract', async (method, path, body, payload) => {
    axios.request.mockResolvedValue({ status: 200, data: body });

    let pendingRequest = request(createApp())
      [method](`/api/admin/finops-policy${path}`)
      .set('authorization', 'Bearer operator-token');
    if (payload) {
      pendingRequest = pendingRequest.send(payload);
    }
    const response = await pendingRequest.expect(200);

    expect(axios.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: method.toUpperCase(),
        url: `http://nova-api.internal:3080/api/admin/finops-policy${path}`,
        ...(payload ? { data: payload } : {}),
      }),
    );
    expect(response.body).toEqual(body);
  });

  it('rejects a successful upstream response outside the public contract', async () => {
    axios.request.mockResolvedValue({
      status: 200,
      data: { draft: null, published: null, apiKey: 'must-not-cross-the-boundary' },
    });

    const response = await request(createApp())
      .get('/api/admin/finops-policy/state')
      .set('authorization', 'Bearer operator-token')
      .expect(502);

    expect(response.body.error_code).toBe('NOVA_FINOPS_POLICY_CONTRACT_INVALID');
    expect(JSON.stringify(response.body)).not.toContain('must-not-cross-the-boundary');
  });

  it('returns a stable 502 contract when Nova is unavailable', async () => {
    axios.request.mockRejectedValue(new Error('connect ECONNREFUSED'));

    const response = await request(createApp())
      .get('/api/admin/finops-policy/state')
      .set('authorization', 'Bearer operator-token')
      .expect(502);

    expect(response.body).toEqual({
      error: 'Nova FinOps policy service is unavailable',
      error_code: 'NOVA_FINOPS_POLICY_UNAVAILABLE',
    });
  });
});
