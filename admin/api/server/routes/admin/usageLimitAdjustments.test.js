const express = require('express');
const request = require('supertest');
const axios = require('axios');

jest.mock('axios');
jest.mock('~/server/utils/novaApiBaseUrl', () => ({
  getNovaApiBaseUrl: () => 'http://nova-api.internal:3080',
}));

const listResponse = {
  requests: [
    {
      id: '66d0d8747dff861c321bf123',
      user: {
        id: '66d0d8747dff861c321bf456',
        name: 'Example User',
        email: 'user@example.gc.ca',
      },
      resetUsage: true,
      upgradeToPro: false,
      outcome: 'applied',
      createdAt: '2026-08-28T12:00:00.000Z',
      appliedAt: '2026-08-28T12:00:01.000Z',
    },
  ],
  nextCursor: null,
};

const createApp = () => {
  const app = express();
  app.use(express.json());
  app.use('/api/admin/usage-limit-adjustments', require('./usageLimitAdjustments'));
  return app;
};

describe('admin usage limit adjustments proxy', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('forwards bounded query parameters and authentication to Nova', async () => {
    axios.request.mockResolvedValue({ status: 200, data: listResponse });

    const response = await request(createApp())
      .get('/api/admin/usage-limit-adjustments?limit=10&outcome=applied')
      .set('authorization', 'Bearer application-token')
      .set('x-tenant-id', 'tenant-a');

    expect(response.status).toBe(200);
    expect(response.body).toEqual(listResponse);
    expect(axios.request).toHaveBeenCalledWith(
      expect.objectContaining({
        method: 'GET',
        url: 'http://nova-api.internal:3080/api/admin/usage-limit-adjustments',
        headers: {
          authorization: 'Bearer application-token',
          'x-tenant-id': 'tenant-a',
        },
        params: { limit: 10, outcome: 'applied' },
        timeout: 10000,
      }),
    );
  });

  it('preserves Nova error statuses', async () => {
    axios.request.mockResolvedValue({ status: 404, data: { code: 'not_found' } });

    const response = await request(createApp()).get(
      '/api/admin/usage-limit-adjustments/66d0d8747dff861c321bf123',
    );

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ code: 'not_found' });
  });

  it('reads and updates the monthly reset configuration', async () => {
    const config = {
      maxUsageResetsPerMonth: 3,
      updatedAt: '2026-09-02T12:00:00.000Z',
      updatedBy: '66d0d8747dff861c321bf999',
    };
    axios.request.mockResolvedValue({ status: 200, data: config });

    const getResponse = await request(createApp()).get('/api/admin/usage-limit-adjustments/config');
    const putResponse = await request(createApp())
      .put('/api/admin/usage-limit-adjustments/config')
      .send({ maxUsageResetsPerMonth: 3 });

    expect(getResponse.status).toBe(200);
    expect(putResponse.status).toBe(200);
    expect(axios.request).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        method: 'GET',
        url: 'http://nova-api.internal:3080/api/admin/usage-limit-adjustments/config',
      }),
    );
    expect(axios.request).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        method: 'PUT',
        url: 'http://nova-api.internal:3080/api/admin/usage-limit-adjustments/config',
        data: { maxUsageResetsPerMonth: 3 },
      }),
    );
  });

  it('rejects invalid reset configuration before calling Nova', async () => {
    const response = await request(createApp())
      .put('/api/admin/usage-limit-adjustments/config')
      .send({ maxUsageResetsPerMonth: 0 });

    expect(response.status).toBe(400);
    expect(axios.request).not.toHaveBeenCalled();
  });

  it('rejects malformed successful responses', async () => {
    axios.request.mockResolvedValue({ status: 200, data: { requests: 'invalid' } });

    const response = await request(createApp()).get('/api/admin/usage-limit-adjustments');

    expect(response.status).toBe(502);
    expect(response.body.error_code).toBe('NOVA_USAGE_LIMIT_ADJUSTMENT_CONTRACT_INVALID');
  });
});
