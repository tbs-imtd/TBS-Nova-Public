const express = require('express');
const request = require('supertest');

jest.mock('@librechat/api', () => ({ limiterCache: () => undefined }));
jest.mock('~/cache/logViolation', () => jest.fn().mockResolvedValue(undefined));

const { createFileLimiters } = require('./uploadLimiters');
const logViolation = require('~/cache/logViolation');
const originalEnv = process.env;

const createApp = () => {
  const app = express();
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    req.user = { id: req.get('X-Test-User') };
    next();
  });
  const limiters = createFileLimiters();
  app.post('/upload', ...Object.values(limiters), (req, res) => res.sendStatus(204));
  return app;
};

describe('file upload rate limits', () => {
  beforeEach(() => {
    process.env = {
      ...originalEnv,
      FILE_UPLOAD_IP_MAX: '1',
      FILE_UPLOAD_USER_MAX: '2',
      FILE_UPLOAD_USER_WINDOW: '15',
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  it('gives users sharing an IP independent upload allowances', async () => {
    const app = createApp();
    for (const userId of ['alice', 'alice', 'bob', 'bob']) {
      await request(app)
        .post('/upload')
        .set('X-Test-User', userId)
        .set('X-Forwarded-For', '203.0.113.1')
        .expect(204);
    }
    expect(logViolation).not.toHaveBeenCalled();
  });

  it('still rejects excess uploads for one user across source IPs', async () => {
    const app = createApp();
    for (const ip of ['203.0.113.1', '203.0.113.2']) {
      await request(app)
        .post('/upload')
        .set('X-Test-User', 'alice')
        .set('X-Forwarded-For', ip)
        .expect(204);
    }
    const response = await request(app)
      .post('/upload')
      .set('X-Test-User', 'alice')
      .set('X-Forwarded-For', '203.0.113.3')
      .expect(429);
    expect(response.body).toEqual({
      message: 'Too many file upload requests. Try again later',
    });
    expect(logViolation.mock.calls[0][3]).toMatchObject({
      limiter: 'user',
      max: 2,
      windowInMinutes: 15,
    });
  });
});
