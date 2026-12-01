const express = require('express');
const request = require('supertest');

jest.mock('@librechat/api', () => ({ limiterCache: jest.fn(() => undefined) }));

const {
  createNotificationMediaLimiter,
  createNotificationMediaAttemptLimiter,
} = require('./notificationMediaLimiter');

it('bounds unauthenticated failures while successful media requests do not consume an IP quota', async () => {
  const app = express();
  app.use(createNotificationMediaAttemptLimiter());
  app.get('/ok', (_req, res) => res.sendStatus(204));
  app.get('/unauthorized', (_req, res) => res.sendStatus(401));
  for (let index = 0; index < 1001; index++) {
    expect((await request(app).get('/ok')).status).toBe(204);
  }
  for (let index = 0; index < 1000; index++) {
    expect((await request(app).get('/unauthorized')).status).toBe(401);
  }
  const blocked = await request(app).get('/unauthorized');
  expect(blocked.status).toBe(429);
  expect(blocked.body.error_code).toBe('MEDIA_RATE_LIMITED');
  expect(blocked.headers['retry-after']).toBeDefined();
});

it('bounds authenticated requests per user without sharing a corporate IP quota', async () => {
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: req.headers['x-fixture-user'] ?? 'first-user' };
    next();
  });
  app.use(createNotificationMediaLimiter());
  app.get('/', (_req, res) => res.sendStatus(204));

  for (let index = 0; index < 120; index++) {
    expect((await request(app).get('/')).status).toBe(204);
  }
  const blocked = await request(app).get('/');
  expect(blocked.status).toBe(429);
  expect(blocked.body).toEqual({
    error_code: 'MEDIA_RATE_LIMITED',
    message: 'Too many media requests. Try again later.',
    messageFr: 'Trop de demandes de médias. Réessayez plus tard.',
  });
  expect(blocked.headers['retry-after']).toBeDefined();
  expect((await request(app).get('/').set('x-fixture-user', 'second-user')).status).toBe(204);
});
