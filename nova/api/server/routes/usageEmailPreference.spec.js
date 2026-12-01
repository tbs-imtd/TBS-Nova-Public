const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const passport = require('passport');
const jwt = require('jsonwebtoken');
const { Strategy, ExtractJwt } = require('passport-jwt');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { User, UsageEmailUnsubscribe } = require('~/db/models');
const { issueUsageEmailUnsubscribe } = require('@librechat/api');
const router = require('./usageEmailPreference');
let mongo;
const secret = 'usage-email-route-fixture-only';
const app = express();
app.use(express.json());
app.use(passport.initialize());
app.use('/api/user/usage-email', router);
const auth = (user) => `Bearer ${jwt.sign({ id: user.id }, secret, { expiresIn: '5m' })}`;
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  passport.use(
    'jwt',
    new Strategy(
      { jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(), secretOrKey: secret },
      async (payload, done) => {
        try {
          done(null, await User.findById(payload.id));
        } catch (error) {
          done(error);
        }
      },
    ),
  );
});
afterEach(async () => {
  await User.deleteMany({});
  await UsageEmailUnsubscribe.deleteMany({});
});
afterAll(async () => {
  passport.unuse('jwt');
  await mongoose.disconnect();
  await mongo.stop();
});

it('requires a signed login and changes only that user with a strict boolean payload', async () => {
  const user = await User.create({ email: 'user@example.com' });
  const other = await User.create({ email: 'other@example.com' });
  await request(app).get('/api/user/usage-email').expect(401);
  await request(app).patch('/api/user/usage-email').send({ enabled: false }).expect(401);
  await request(app)
    .get('/api/user/usage-email')
    .set('Authorization', auth(user))
    .expect(200, { enabled: true });
  for (const payload of [
    { enabled: 'false' },
    { enabled: false, userId: other.id },
    { enabled: false, tenantId: 'other' },
  ]) {
    await request(app)
      .patch('/api/user/usage-email')
      .set('Authorization', auth(user))
      .send(payload)
      .expect(400);
  }
  await request(app)
    .patch('/api/user/usage-email')
    .set('Authorization', auth(user))
    .send({ enabled: false })
    .expect(200, { enabled: false });
  await request(app)
    .get('/api/user/usage-email')
    .set('Authorization', auth(other))
    .expect(200, { enabled: true });
  expect(await User.findById(user._id).lean()).toMatchObject({ usageEmailsEnabled: false });
});

it('unsubscribes without login, rejects invalid links, and never mutates through GET', async () => {
  const user = await User.create({ email: 'user@example.com' });
  const link = await issueUsageEmailUnsubscribe(
    { User, UsageEmailUnsubscribe },
    { userId: user._id, tenantId: null },
    'https://nova.example',
  );
  const token = new URL(link).hash.slice(1);
  await request(app).get('/api/user/usage-email/unsubscribe').query({ token }).expect(404);
  expect((await User.findById(user._id).lean()).usageEmailsEnabled).toBe(true);
  await request(app)
    .post('/api/user/usage-email/unsubscribe')
    .send({ token: 'invalid' })
    .expect(400, { code: 'INVALID_USAGE_EMAIL_LINK' });
  const response = await request(app)
    .post('/api/user/usage-email/unsubscribe')
    .send({ token })
    .expect(200, { enabled: false });
  expect(response.headers['cache-control']).toBe('no-store');
  await request(app).post('/api/user/usage-email/unsubscribe').send({ token }).expect(200);
  await request(app)
    .get('/api/user/usage-email')
    .set('Authorization', auth(user))
    .expect(200, { enabled: false });
  await request(app)
    .patch('/api/user/usage-email')
    .set('Authorization', auth(user))
    .send({ enabled: true })
    .expect(200);
  await request(app).post('/api/user/usage-email/unsubscribe').send({ token }).expect(400);
});
