const express = require('express');
const cors = require('cors');
const request = require('supertest');
const cookieParser = require('cookie-parser');
const { bindOAuthPostState } = require('./oauthPostCsrf');
const { createCorsOptions } = require('../utils/corsOptions');
const { createCsrfProtection } = require('./csrfProtection');

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  limiterCache: jest.fn(() => undefined),
}));

const originalEnv = process.env;
let app;
let changes;
beforeEach(() => {
  process.env = {
    ...originalEnv,
    NODE_ENV: 'production',
    DOMAIN_CLIENT: 'https://admin.example',
    DOMAIN_SERVER: 'https://api.example',
    CORS_ALLOWED_ORIGINS: 'https://trusted-client.example',
    JWT_SECRET: 'fixture-oauth-post-signing-key',
  };
  changes = 0;
  app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  app.use(cors(createCorsOptions()));
  app.use(cookieParser());
  app.use(createCsrfProtection());
  for (const scope of ['legacy', 'admin']) {
    for (const provider of ['saml', 'apple']) {
      const prefix = scope === 'admin' ? '/api/admin' : '';
      app.get(
        `/begin/${scope}/${provider}`,
        bindOAuthPostState(`${prefix}/oauth/${provider}/callback`),
        (req, res) => res.json({ state: req.oauthState }),
      );
    }
  }
  app.get('/state', (_req, res) => res.json({ changes }));
  app.post(
    [
      '/oauth/saml/callback',
      '/oauth/apple/callback',
      '/api/admin/oauth/saml/callback',
      '/api/admin/oauth/apple/callback',
    ],
    (req, res) => {
      if (req.get('x-fixture-protocol-result') === 'redirect') {
        return res.redirect('/signed-in');
      }
      return res.status(401).json({ error: 'protocol-validation-required' });
    },
  );
  app.use((_req, res) => {
    changes++;
    res.sendStatus(204);
  });
});
afterEach(() => {
  process.env = originalEnv;
});

it.each([
  ['POST', 'https://evil.example'],
  ['PUT', 'https://admin.example.evil.example'],
  ['PATCH', 'http://admin.example'],
  ['DELETE', 'null'],
])('rejects %s with untrusted Origin %s before any mutation', async (method, origin) => {
  const response = await request(app)
    [method.toLowerCase()]('/change')
    .set('Origin', origin)
    .set('Cookie', 'session=fixture')
    .type('form')
    .send({ value: 'forged' })
    .expect(403);
  expect(response.body.error_code).toBe('CSRF_REJECTED');
  expect(response.body.messageFr).toBeTruthy();
  expect(changes).toBe(0);
});

it('rejects originless ambient cookies and same-site/cross-site fetches', async () => {
  await request(app)
    .post('/change')
    .set('Origin', 'null')
    .set('Referer', 'https://admin.example/admin')
    .send({})
    .expect(403);
  await request(app).post('/change').set('Cookie', 'session=fixture').send({}).expect(403);
  for (const site of ['same-site', 'cross-site']) {
    await request(app).post('/change').set('Sec-Fetch-Site', site).send({}).expect(403);
  }
  await request(app).post('/change').type('form').send({ login: 'forged' }).expect(403);
  expect(changes).toBe(0);
});

it('accepts configured origins, trusted Referer and browser-verified same-origin requests', async () => {
  for (const origin of [
    'https://admin.example',
    'https://api.example',
    'https://trusted-client.example',
  ]) {
    await request(app)
      .post('/change')
      .set('Origin', origin)
      .set('Cookie', 'session=fixture')
      .send({})
      .expect(204);
  }
  await request(app)
    .post('/change')
    .set('Referer', 'https://admin.example/admin')
    .set('Cookie', 'session=fixture')
    .send({})
    .expect(204);
  await request(app)
    .post('/change')
    .set('Sec-Fetch-Site', 'same-origin')
    .set('Cookie', 'session=fixture')
    .send({})
    .expect(204);
  expect(changes).toBe(5);
});

it('preserves explicit native API requests while untrusted Origin still takes precedence', async () => {
  await request(app).post('/change').send({ explicit: 'json' }).expect(204);
  await request(app).post('/change').auth('fixture-token', { type: 'bearer' }).expect(204);
  await request(app)
    .post('/change')
    .auth('fixture-token', { type: 'bearer' })
    .set('Origin', 'https://evil.example')
    .send({})
    .expect(403);
  expect(changes).toBe(2);
});

it('leaves safe reads unchanged and keeps protocol validation on exact POST callbacks', async () => {
  await request(app)
    .get('/state')
    .set('Origin', 'https://evil.example')
    .set('Cookie', 'session=fixture')
    .expect(200, { changes: 0 });
  for (const callback of ['/api/admin/oauth/saml/callback', '/api/admin/oauth/apple/callback']) {
    await request(app)
      .post(callback)
      .set('Origin', 'https://idp.example')
      .type('form')
      .send({})
      .expect(403);
  }
  await request(app)
    .post('/api/admin/oauth/saml/callback/extra')
    .set('Origin', 'https://idp.example')
    .send({})
    .expect(403);
  await request(app)
    .put('/api/admin/oauth/saml/callback')
    .set('Origin', 'https://idp.example')
    .send({})
    .expect(403);
  expect(changes).toBe(0);
});

it.each([
  ['legacy', 'saml'],
  ['legacy', 'apple'],
  ['admin', 'saml'],
  ['admin', 'apple'],
])('requires a browser-bound %s %s flow before protocol verification', async (scope, provider) => {
  const prefix = scope === 'admin' ? '/api/admin' : '';
  const callback = `${prefix}/oauth/${provider}/callback`;
  const cookieName = `__Host-nova_oauth_${provider}${scope === 'admin' ? '_admin' : ''}`;
  const initiated = await request(app).get(`/begin/${scope}/${provider}`).expect(200);
  const cookieHeader = initiated.headers['set-cookie'][0];
  const cookie = cookieHeader.split(';')[0];
  expect(cookieHeader).toContain(`${cookieName}=`);
  expect(cookieHeader).toContain('HttpOnly');
  expect(cookieHeader).toContain('Secure');
  expect(cookieHeader).toContain('SameSite=None');
  expect(cookieHeader).toContain('Path=/');
  const field = provider === 'saml' ? 'RelayState' : 'state';
  const body = { [field]: initiated.body.state };
  await request(app).post(callback).set('Origin', 'https://idp.example').send(body).expect(403);
  await request(app).post(callback).set('Origin', 'https://admin.example').send(body).expect(403);
  await request(app)
    .post(callback)
    .set('Origin', 'https://idp.example')
    .set('Cookie', cookie.replace('__Host-', ''))
    .send(body)
    .expect(403);
  const otherBrowser = await request(app).get(`/begin/${scope}/${provider}`).expect(200);
  await request(app)
    .post(callback)
    .set('Origin', 'https://idp.example')
    .set('Cookie', otherBrowser.headers['set-cookie'][0].split(';')[0])
    .send(body)
    .expect(403);
  await request(app)
    .post(callback)
    .set('Origin', 'https://idp.example')
    .set('Cookie', cookie.replace(/=.*/, '=' + '0'.repeat(32)))
    .send(body)
    .expect(403);
  const valid = await request(app)
    .post(callback)
    .set('Origin', 'https://idp.example')
    .set('Cookie', cookie)
    .type('form')
    .send(body)
    .expect(401, { error: 'protocol-validation-required' });
  expect(valid.headers['set-cookie'][0]).toContain(`${cookieName}=;`);
  expect(changes).toBe(0);
});

it('limits callback attempts including redirects before cookie or MAC validation', async () => {
  const initiated = await request(app).get('/begin/legacy/saml').expect(200);
  const cookie = initiated.headers['set-cookie'][0].split(';')[0];
  for (let index = 0; index < 1000; index++) {
    await request(app)
      .post('/oauth/saml/callback')
      .set('Origin', 'https://idp.example')
      .set('x-fixture-protocol-result', 'redirect')
      .set('Cookie', cookie)
      .type('form')
      .send({ RelayState: initiated.body.state })
      .expect(302);
  }
  const blocked = await request(app)
    .post('/oauth/saml/callback')
    .set('Origin', 'https://idp.example')
    .set('Cookie', cookie)
    .type('form')
    .send({ RelayState: initiated.body.state })
    .expect(429);
  expect(blocked.body.error_code).toBe('OAUTH_RATE_LIMITED');
  expect(blocked.body.messageFr).toBeTruthy();
  expect(blocked.headers['retry-after']).toBeDefined();
  expect(blocked.headers['set-cookie']).toBeUndefined();
}, 60000);

it.each([
  ['http://localhost:3081', 'true'],
  ['https://localhost:3081', 'false'],
])('rejects form-post login early for %s with secure cookies %s', async (origin, secure) => {
  process.env.DOMAIN_SERVER = origin;
  process.env.SESSION_COOKIE_SECURE = secure;
  for (const scope of ['legacy', 'admin']) {
    for (const provider of ['apple', 'saml']) {
      const response = await request(app).get(`/begin/${scope}/${provider}`).expect(503);
      expect(response.body.error_code).toBe('OAUTH_HTTPS_REQUIRED');
      expect(response.body.messageFr).toBeTruthy();
      expect(response.headers['set-cookie']).toBeUndefined();
    }
  }
});

it('supports HTTPS development when secure cookies are explicitly enabled', async () => {
  process.env.NODE_ENV = 'development';
  process.env.DOMAIN_SERVER = 'https://localhost:3081';
  process.env.SESSION_COOKIE_SECURE = 'true';
  const initiated = await request(app).get('/begin/admin/apple').expect(200);
  expect(initiated.headers['set-cookie'][0]).toContain('SameSite=None');
  const cookie = initiated.headers['set-cookie'][0].split(';')[0];
  await request(app)
    .post('/api/admin/oauth/apple/callback')
    .set('Origin', 'https://idp.example')
    .set('Cookie', cookie)
    .type('form')
    .send({ state: initiated.body.state })
    .expect(401, { error: 'protocol-validation-required' });
});
