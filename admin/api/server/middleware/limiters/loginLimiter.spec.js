const express = require('express');
const request = require('supertest');
const { bindOAuthPostState } = require('../oauthPostCsrf');

jest.mock('~/cache', () => ({ logViolation: jest.fn(async () => undefined) }));
jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  limiterCache: jest.fn(() => undefined),
}));

const originalEnv = process.env;
beforeAll(() => {
  process.env = {
    ...originalEnv,
    NODE_ENV: 'production',
    DOMAIN_SERVER: 'https://api.example',
    JWT_SECRET: 'fixture-oauth-login-limit-key',
  };
  delete process.env.LOGIN_MAX;
  delete process.env.LOGIN_WINDOW;
});
afterAll(() => {
  process.env = originalEnv;
});

it('limits OAuth initiation before another nonce cookie is generated', async () => {
  const loginLimiter = require('./loginLimiter');
  const app = express();
  app.get(
    '/start',
    loginLimiter,
    bindOAuthPostState('/api/admin/oauth/saml/callback'),
    (_req, res) => res.sendStatus(204),
  );
  for (let index = 0; index < 7; index++) {
    const response = await request(app).get('/start').expect(204);
    expect(response.headers['set-cookie'][0]).toContain('__Host-nova_oauth_saml_admin=');
  }
  const blocked = await request(app).get('/start').expect(429);
  expect(blocked.headers['set-cookie']).toBeUndefined();
  expect(blocked.headers['retry-after']).toBeDefined();
  expect(blocked.body.messageFr).toBeTruthy();
});
