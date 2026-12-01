const express = require('express');
const cors = require('cors');
const request = require('supertest');
const { createCorsOptions, isCorsOriginAllowed, normalizeOrigin } = require('../corsOptions');

describe('corsOptions', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.NODE_ENV = 'production';
    delete process.env.CORS_ALLOWED_ORIGINS;
    delete process.env.DOMAIN_CLIENT;
    delete process.env.DOMAIN_SERVER;
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  it('normalizes URL origins', () => {
    expect(normalizeOrigin('https://example.com/path?q=1')).toBe('https://example.com');
    expect(normalizeOrigin('https://example.com/')).toBe('https://example.com');
  });

  it('reflects configured origins instead of sending wildcard CORS', async () => {
    process.env.CORS_ALLOWED_ORIGINS = 'https://nova-dev.example.gc.ca';

    const app = express();
    app.use(cors(createCorsOptions()));
    app.get('/test', (_req, res) => res.send('OK'));

    const response = await request(app)
      .get('/test')
      .set('Origin', 'https://nova-dev.example.gc.ca')
      .expect(200);

    expect(response.headers['access-control-allow-origin']).toBe(
      'https://nova-dev.example.gc.ca',
    );
  });

  it('omits CORS headers for disallowed origins in production', async () => {
    process.env.CORS_ALLOWED_ORIGINS = 'https://nova-dev.example.gc.ca';

    const app = express();
    app.use(cors(createCorsOptions()));
    app.get('/test', (_req, res) => res.send('OK'));

    const response = await request(app)
      .get('/test')
      .set('Origin', 'https://evil.example')
      .expect(200);

    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('uses the same allow-list for manual streaming headers', () => {
    process.env.CORS_ALLOWED_ORIGINS = 'https://nova-dev.example.gc.ca';

    expect(isCorsOriginAllowed('https://nova-dev.example.gc.ca')).toBe(true);
    expect(isCorsOriginAllowed('https://evil.example')).toBe(false);
  });
});
