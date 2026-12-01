const express = require('express');
const request = require('supertest');

const mockRequireJwtAuth = jest.fn((req, _res, next) => {
  req.user = { id: 'admin-1', role: 'ADMIN', tenantId: 'tenant-a' };
  next();
});
const mockCheckAdmin = jest.fn((_req, _res, next) => next());
const mockGetUsageLimitAdjustments = jest.fn((_req, res) =>
  res.status(200).json({ requests: [], nextCursor: null }),
);
const mockGetUsageLimitAdjustment = jest.fn((_req, res) => res.status(200).json({ request: {} }));
const mockGetUsageLimitAdjustmentConfig = jest.fn((_req, res) =>
  res.status(200).json({ maxUsageResetsPerMonth: 1 }),
);
const mockUpdateUsageLimitAdjustmentConfig = jest.fn((_req, res) =>
  res.status(200).json({ maxUsageResetsPerMonth: 2 }),
);

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (...args) => mockRequireJwtAuth(...args),
  checkAdmin: (...args) => mockCheckAdmin(...args),
}));
jest.mock('~/server/controllers/UsageLimitAdjustmentAdmin', () => ({
  getUsageLimitAdjustmentConfig: (...args) => mockGetUsageLimitAdjustmentConfig(...args),
  getUsageLimitAdjustments: (...args) => mockGetUsageLimitAdjustments(...args),
  getUsageLimitAdjustment: (...args) => mockGetUsageLimitAdjustment(...args),
  updateUsageLimitAdjustmentConfig: (...args) => mockUpdateUsageLimitAdjustmentConfig(...args),
}));

describe('admin usage limit adjustment routes', () => {
  const createApp = () => {
    const app = express();
    app.use('/api/admin/usage-limit-adjustments', require('./usageLimitAdjustments'));
    return app;
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('protects and serves the list endpoint', async () => {
    const response = await request(createApp()).get('/api/admin/usage-limit-adjustments');

    expect(response.status).toBe(200);
    expect(mockRequireJwtAuth).toHaveBeenCalled();
    expect(mockCheckAdmin).toHaveBeenCalled();
    expect(mockGetUsageLimitAdjustments).toHaveBeenCalled();
  });

  it('protects and serves the detail endpoint', async () => {
    const response = await request(createApp()).get(
      '/api/admin/usage-limit-adjustments/66d0d8747dff861c321bf123',
    );

    expect(response.status).toBe(200);
    expect(mockRequireJwtAuth).toHaveBeenCalled();
    expect(mockCheckAdmin).toHaveBeenCalled();
    expect(mockGetUsageLimitAdjustment).toHaveBeenCalled();
  });

  it('protects and serves the config endpoints before the request-id route', async () => {
    const getResponse = await request(createApp()).get('/api/admin/usage-limit-adjustments/config');
    const putResponse = await request(createApp())
      .put('/api/admin/usage-limit-adjustments/config')
      .send({ maxUsageResetsPerMonth: 2 });

    expect(getResponse.status).toBe(200);
    expect(putResponse.status).toBe(200);
    expect(mockGetUsageLimitAdjustmentConfig).toHaveBeenCalled();
    expect(mockUpdateUsageLimitAdjustmentConfig).toHaveBeenCalled();
    expect(mockGetUsageLimitAdjustment).not.toHaveBeenCalled();
  });
});
