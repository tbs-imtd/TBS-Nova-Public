const http = require('http');
const express = require('express');
const request = require('supertest');
const handler = require('./notificationCapabilities');
const {
  createNovaProxyAuthMiddleware,
  NOVA_PROXY_TOKEN_TTL_MS,
} = require('~/server/utils/novaProxyAuth');

let server;
let upstreamStatus = 200;
let upstreamBody = { version: 1, media: true, automatic: true };
let seenHeaders;
const generateToken = jest.fn(async () => 'fixture-application-token');
const originalBaseUrl = process.env.NOVA_API_BASE_URL;
const app = express();
app.use((req, _res, next) => {
  req.user = { id: 'fixture-admin', role: 'ADMIN' };
  req.authStrategy = req.get('x-fixture-strategy') || 'jwt';
  next();
});
app.get('/capabilities', createNovaProxyAuthMiddleware(generateToken), handler);

beforeAll(async () => {
  server = http.createServer((req, res) => {
    seenHeaders = req.headers;
    res.writeHead(upstreamStatus, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(upstreamBody));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  process.env.NOVA_API_BASE_URL = `http://127.0.0.1:${server.address().port}`;
});
beforeEach(() => {
  upstreamStatus = 200;
  upstreamBody = { version: 1, media: true, automatic: true };
  generateToken.mockClear();
});
afterAll(async () => {
  process.env.NOVA_API_BASE_URL = originalBaseUrl;
  await new Promise((resolve) => server.close(resolve));
});

it('passes application auth and tenant context through a real HTTP boundary', async () => {
  const response = await request(app)
    .get('/capabilities')
    .set('Authorization', 'Bearer fixture-jwt')
    .set('x-tenant-id', 'fixture-tenant');
  expect(response.status).toBe(200);
  expect(response.body).toEqual(upstreamBody);
  expect(seenHeaders.authorization).toBe('Bearer fixture-jwt');
  expect(seenHeaders['x-tenant-id']).toBe('fixture-tenant');
  expect(generateToken).not.toHaveBeenCalled();
});

it('replaces OpenID reuse tokens with the existing short-lived application token', async () => {
  await request(app)
    .get('/capabilities')
    .set('x-fixture-strategy', 'openidJwt')
    .set('Authorization', 'Bearer fixture-openid-token')
    .expect(200);
  expect(generateToken).toHaveBeenCalledWith(
    { id: 'fixture-admin', role: 'ADMIN' },
    NOVA_PROXY_TOKEN_TTL_MS,
  );
  expect(seenHeaders.authorization).toBe('Bearer fixture-application-token');
});

it('preserves upstream failure status and refuses an invalid success contract', async () => {
  upstreamStatus = 404;
  await request(app).get('/capabilities').set('Authorization', 'Bearer fixture-jwt').expect(404);
  upstreamStatus = 200;
  upstreamBody = { version: 99, unexpectedSecret: 'must-not-be-forwarded' };
  const response = await request(app)
    .get('/capabilities')
    .set('Authorization', 'Bearer fixture-jwt')
    .expect(502);
  expect(JSON.stringify(response.body)).not.toContain('must-not-be-forwarded');
});
