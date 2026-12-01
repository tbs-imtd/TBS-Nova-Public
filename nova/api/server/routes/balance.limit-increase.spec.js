const express = require('express');
const request = require('supertest');

const mockController = jest.fn((_req, res) => res.status(200).json({ applied: true }));

jest.mock('../controllers/Balance', () => jest.fn());
jest.mock(
  '../controllers/UsageLimitAdjustment',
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
app.use(express.json());
app.use('/api/balance', require('./balance'));

describe('POST /api/balance/limit-increase', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('requires JWT authentication', async () => {
    const response = await request(app).post('/api/balance/limit-increase').send({
      resetUsage: true,
      upgradeToPro: false,
      justification: 'Need capacity.',
    });

    expect(response.status).toBe(401);
    expect(mockController).not.toHaveBeenCalled();
  });

  it('passes an authenticated request to the adjustment controller', async () => {
    const response = await request(app)
      .post('/api/balance/limit-increase')
      .set('Authorization', 'Bearer valid')
      .send({
        resetUsage: true,
        upgradeToPro: false,
        justification: 'Need capacity.',
      });

    expect(response.status).toBe(200);
    expect(mockController).toHaveBeenCalledTimes(1);
  });
});
