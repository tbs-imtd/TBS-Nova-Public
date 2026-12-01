const express = require('express');
const request = require('supertest');

const mockController = jest.fn((_req, res) => res.status(200).json({ totalCredits: 0 }));

jest.mock('../controllers/Balance', () => jest.fn());
jest.mock('../controllers/UsageLimitAdjustment', () => jest.fn());
jest.mock(
  '../controllers/UsageBreakdown',
  () =>
    (...args) =>
      mockController(...args),
);
jest.mock('../middleware/', () => ({
  requireJwtAuth: (req, res, next) => {
    if (req.headers.authorization !== 'Bearer valid') {
      return res.status(401).json({ code: 'unauthorized' });
    }
    req.user = { id: 'user-1' };
    return next();
  },
  messageIpLimiter: (_req, _res, next) => next(),
  messageUserLimiter: (_req, _res, next) => next(),
}));

const app = express();
app.use('/api/balance', require('./balance'));

describe('GET /api/balance/usage-breakdown', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('requires JWT authentication', async () => {
    const response = await request(app).get('/api/balance/usage-breakdown');

    expect(response.status).toBe(401);
    expect(mockController).not.toHaveBeenCalled();
  });

  it('passes an authenticated request to the usage breakdown controller', async () => {
    const response = await request(app)
      .get('/api/balance/usage-breakdown')
      .set('Authorization', 'Bearer valid');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ totalCredits: 0 });
    expect(mockController).toHaveBeenCalledTimes(1);
  });
});
