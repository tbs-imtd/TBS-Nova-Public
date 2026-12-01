const express = require('express');
const request = require('supertest');
const cookieParser = require('cookie-parser');
const { createSpaFallback, isDocumentNavigation, isStaticAssetRequest } = require('../spaFallback');

describe('spaFallback', () => {
  const indexHTML = '<!DOCTYPE html><html lang="en-US"><body>Nova</body></html>';

  it('serves index html for document navigations', async () => {
    const app = express();
    app.use(cookieParser());
    app.use(createSpaFallback(indexHTML));

    const response = await request(app).get('/c/new').set('Accept', 'text/html').expect(200);

    expect(response.headers['content-type']).toContain('text/html');
    expect(response.text).toContain('<body>Nova</body>');
    expect(response.headers['cache-control']).toBe('no-cache, no-store, must-revalidate');
  });

  it('returns 404 for missing media and static assets', async () => {
    const app = express();
    app.use(cookieParser());
    app.use(createSpaFallback(indexHTML));

    const mp3Response = await request(app).get('/silence.mp3').set('Accept', '*/*').expect(404);
    const jsResponse = await request(app)
      .get('/assets/missing.js')
      .set('Accept', '*/*')
      .expect(404);
    const fontResponse = await request(app)
      .get('/fonts/missing.woff2')
      .set('Accept', '*/*')
      .expect(404);

    expect(mp3Response.text).toBe('Not Found');
    expect(jsResponse.text).toBe('Not Found');
    expect(fontResponse.text).toBe('Not Found');
  });

  it('returns 404 for non-document requests', async () => {
    const app = express();
    app.use(cookieParser());
    app.use(createSpaFallback(indexHTML));

    const postResponse = await request(app).post('/c/new').expect(404);
    const jsonResponse = await request(app)
      .get('/c/new')
      .set('Accept', 'application/json')
      .expect(404);

    expect(postResponse.text).toBe('Not Found');
    expect(jsonResponse.text).toBe('Not Found');
  });

  it('replaces html lang from cookie when serving the app shell', async () => {
    const app = express();
    app.use(cookieParser());
    app.use(createSpaFallback(indexHTML));

    const response = await request(app)
      .get('/c/new')
      .set('Accept', 'text/html')
      .set('Cookie', 'lang=fr-CA')
      .expect(200);

    expect(response.text).toContain('lang="fr-CA"');
  });

  it('classifies document and static asset requests', () => {
    expect(isDocumentNavigation({ method: 'GET', headers: { accept: 'text/html' } })).toBe(true);
    expect(isDocumentNavigation({ method: 'POST', headers: { accept: 'text/html' } })).toBe(false);
    expect(isStaticAssetRequest({ path: '/assets/silence.mp3' })).toBe(true);
    expect(isStaticAssetRequest({ path: '/c/new' })).toBe(false);
  });
});
