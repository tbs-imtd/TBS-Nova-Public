const express = require('express');
const request = require('supertest');
jest.mock('@librechat/api', () => ({ limiterCache: () => undefined }));
const savedEnv = { ...process.env };
afterAll(() => {
  process.env = savedEnv;
});
it('limits each authenticated administrator and separates test and bulk budgets', async () => {
  process.env.ADMIN_EMAIL_SEND_USER_MAX = '1';
  process.env.ADMIN_EMAIL_TEST_USER_MAX = '2';
  const { adminEmailSendLimiter, adminEmailTestLimiter } = require('./adminEmailLimiter');
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: req.headers['x-fixture-actor'] || 'admin-one' };
    next();
  });
  app.post('/send', adminEmailSendLimiter, (_req, res) => res.sendStatus(202));
  app.post('/test', adminEmailTestLimiter, (_req, res) => res.sendStatus(200));
  await request(app).post('/send').expect(202);
  await request(app).post('/send').expect(429, { code: 'ADMIN_EMAIL_RATE_LIMITED' });
  await request(app).post('/send').set('x-fixture-actor', 'admin-two').expect(202);
  await request(app).post('/test').expect(200);
  await request(app).post('/test').expect(200);
  const response = await request(app).post('/test').expect(429);
  expect(response.body).toEqual({ code: 'ADMIN_EMAIL_RATE_LIMITED' });
});
