const express = require('express');
const request = require('supertest');
const { securityHeaders } = require('../securityHeaders');

describe('securityHeaders', () => {
  it('sets CSP and cross-origin security headers', async () => {
    const app = express();
    app.use(securityHeaders);
    app.get('/', (_req, res) => res.send('OK'));

    const response = await request(app).get('/').expect(200);

    expect(response.headers['content-security-policy']).toContain("script-src 'self'");
    expect(response.headers['content-security-policy']).toContain(
      "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
    );
    expect(response.headers['content-security-policy']).toContain("font-src 'self' data:");
    expect(response.headers['content-security-policy']).toContain("img-src 'self' data: blob:");
    expect(response.headers['content-security-policy']).toContain("media-src 'self' blob:");
    expect(response.headers['content-security-policy']).toContain('https://cdn.jsdelivr.net');
    expect(response.headers['content-security-policy']).toContain('https://*.codesandbox.io');
    expect(response.headers['cross-origin-embedder-policy']).toBe('unsafe-none');
    expect(response.headers['cross-origin-opener-policy']).toBe('same-origin');
    expect(response.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(response.headers['referrer-policy']).toBe('strict-origin-when-cross-origin');
  });
});
