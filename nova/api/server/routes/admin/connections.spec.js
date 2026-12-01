const mockRequireJwtAuth = jest.fn((_req, _res, next) => next());
const mockCheckAdmin = jest.fn((_req, _res, next) => next());
const mockGetConnectionStatus = jest.fn();
const mockLoggerError = jest.fn();

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (...args) => mockRequireJwtAuth(...args),
  checkAdmin: (...args) => mockCheckAdmin(...args),
  configMiddleware: (req, _res, next) => {
    req.config = { endpoints: {} };
    next();
  },
}));
jest.mock('~/server/services/ConnectionStatusService', () => ({
  getConnectionStatus: (...args) => mockGetConnectionStatus(...args),
}));
jest.mock('@librechat/data-schemas', () => ({
  logger: { error: (...args) => mockLoggerError(...args) },
}));

const request = require('supertest');
const express = require('express');
const router = require('./connections');

describe('GET /api/connections/status', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('requires authentication and administrator access before returning uncached status', async () => {
    const payload = {
      status: 'operational',
      checkedAt: '2026-09-09T12:00:00.000Z',
      release: { id: 'release-123', version: 'v2.0.0' },
      summary: { connected: 1, failed: 0, not_configured: 0 },
      connections: [],
    };
    mockGetConnectionStatus.mockResolvedValue(payload);
    const app = express();
    app.use('/api/connections', router);

    const response = await request(app).get('/api/connections/status').expect(200);

    expect(mockRequireJwtAuth).toHaveBeenCalledTimes(1);
    expect(mockCheckAdmin).toHaveBeenCalledTimes(1);
    expect(mockGetConnectionStatus).toHaveBeenCalledWith(process.env, { endpoints: {} });
    expect(response.headers['cache-control']).toBe('no-store, no-cache, must-revalidate');
    expect(response.body).toEqual(payload);
  });

  it('returns a sanitized server error when the status service fails', async () => {
    mockGetConnectionStatus.mockRejectedValue(new Error('secret provider detail'));
    const app = express();
    app.use('/api/connections', router);

    const response = await request(app).get('/api/connections/status').expect(500);

    expect(response.body).toEqual({ message: 'Unable to check environment connections' });
    expect(JSON.stringify(response.body)).not.toContain('secret provider detail');
    expect(JSON.stringify(mockLoggerError.mock.calls)).not.toContain('secret provider detail');
  });
});
