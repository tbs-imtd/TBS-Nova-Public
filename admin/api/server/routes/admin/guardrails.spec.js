const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const checkAdmin = require('~/server/middleware/roles/admin');
const router = require('./guardrails');

let mongo;
const today = new Date().toISOString().slice(0, 10);
const query = { from: today, to: today };
function createApp(role, tenantId = 'a') {
  const app = express();
  app.use((req, _res, next) => {
    req.user = { role, provider: 'local', tenantId };
    next();
  });
  app.use('/guardrails', checkAdmin, router);
  return app;
}
beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});
afterEach(() => jest.restoreAllMocks());

it('protects both report endpoints with the existing admin boundary', async () => {
  const summary = await request(createApp('USER')).get('/guardrails').query(query);
  const events = await request(createApp('USER'))
    .get('/guardrails/events')
    .query({ ...query, userId: 'user' })
    .expect(403);
  expect(summary.status).toBe(403);
  expect(events.status).toBe(403);
});

it('rejects unknown guardrail types on both endpoints', async () => {
  const app = createApp('ADMIN');
  const report = await request(app)
    .get('/guardrails')
    .query({ ...query, rule: 'unrecognized' });
  const events = await request(app)
    .get('/guardrails/events')
    .query({ ...query, userId: 'user', rule: 'unrecognized' });
  expect(report.status).toBe(400);
  expect(events.status).toBe(400);
});
it('accepts Eastern time, sort and search filters but rejects reversed or unsupported values', async () => {
  const app = createApp('ADMIN');
  await request(app)
    .get('/guardrails')
    .query({ ...query, fromTime: '08:00', toTime: '17:59', sort: 'latest_desc', search: 'a.*' })
    .expect(200);
  await request(app)
    .get('/guardrails/events')
    .query({ ...query, userId: 'user', fromTime: '08:00', sort: 'oldest' })
    .expect(200);
  const invalid = [
    { fromTime: '18:00', toTime: '08:00' },
    { fromTime: '8:00' },
    { sort: 'email_asc' },
    { search: 'x'.repeat(101) },
    { search: { $regex: '.*' } },
  ];
  for (const values of invalid) {
    const response = await request(app)
      .get('/guardrails')
      .query({ ...query, ...values });
    expect(response.status).toBe(400);
    expect(response.body.message.fr).toBeDefined();
  }
  await request(app)
    .get('/guardrails/events')
    .query({ ...query, userId: 'user', sort: 'name_asc' })
    .expect(400);
});
it('rejects tenant injection and missing authenticated scope without trusting a header', async () => {
  const injected = await request(createApp('ADMIN'))
    .get('/guardrails')
    .query({ ...query, tenantId: 'b' })
    .expect(400);
  expect(injected.status).toBe(400);
  const original = process.env.GUARDRAILS_TENANT_ID;
  delete process.env.GUARDRAILS_TENANT_ID;
  try {
    await request(createApp('ADMIN', null))
      .get('/guardrails')
      .set('X-Tenant-Id', 'a')
      .query(query)
      .expect(503);
  } finally {
    if (original === undefined) delete process.env.GUARDRAILS_TENANT_ID;
    else process.env.GUARDRAILS_TENANT_ID = original;
  }
});
it('returns scoped data with no-store headers and safe bilingual failures', async () => {
  const app = createApp('ADMIN');
  const response = await request(app).get('/guardrails').query(query).expect(200);
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.body.totalBlocks).toBe(0);
  await request(app)
    .get('/guardrails')
    .query({ ...query, cursor: 'not-a-cursor' })
    .expect(400);
  jest.spyOn(mongoose.connection.db, 'collection').mockImplementation(() => {
    throw new Error('private-credentials');
  });
  const failure = await request(app).get('/guardrails').query(query).expect(503);
  expect(failure.body.message.en).toBeDefined();
  expect(failure.body.message.fr).toBeDefined();
  expect(JSON.stringify(failure.body)).not.toContain('private-credentials');
});
