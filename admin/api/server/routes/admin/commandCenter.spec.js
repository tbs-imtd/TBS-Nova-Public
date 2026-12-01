const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const checkAdmin = require('~/server/middleware/roles/admin');
const { CommandCenterConfig } = require('~/db/models');
const router = require('./commandCenter');

let mongo;
const adminId = new mongoose.Types.ObjectId();
function createApp(role) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    req.user = { _id: adminId, role, provider: 'local' };
    next();
  });
  app.use('/settings', checkAdmin, router);
  return app;
}

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});
afterEach(async () => {
  jest.restoreAllMocks();
  await CommandCenterConfig.deleteMany({});
});

it('allows an administrator to persist and read the single global toggle', async () => {
  const app = createApp('ADMIN');
  await request(app).get('/settings').expect(200, { enabled: true });
  await request(app).put('/settings').send({ enabled: false }).expect(200, { enabled: false });
  await request(app).get('/settings').expect(200, { enabled: false });
  await request(app).put('/settings').send({ enabled: true }).expect(200, { enabled: true });
  expect(await CommandCenterConfig.countDocuments()).toBe(1);
  expect((await CommandCenterConfig.findOne().lean()).updatedBy).toEqual(adminId);
});

it('rejects non-administrators without changing the setting', async () => {
  const app = createApp('USER');
  await request(app).get('/settings').expect(403);
  await request(app).put('/settings').send({ enabled: false }).expect(403);
  expect(await CommandCenterConfig.countDocuments()).toBe(0);
});

it.each([{}, { enabled: 'false' }, { enabled: null }, { enabled: false, tenantId: 'other' }])(
  'rejects malformed or extra fields: %j',
  async (payload) => {
    await request(createApp('ADMIN'))
      .put('/settings')
      .send(payload)
      .expect(400, { code: 'INVALID_COMMAND_CENTER_SETTINGS' });
    expect(await CommandCenterConfig.countDocuments()).toBe(0);
  },
);

it('returns a safe failure without claiming the update succeeded', async () => {
  jest
    .spyOn(CommandCenterConfig, 'findOneAndUpdate')
    .mockRejectedValue(new Error('private details'));
  const response = await request(createApp('ADMIN'))
    .put('/settings')
    .send({ enabled: false })
    .expect(503);
  expect(response.body).toEqual({ code: 'COMMAND_CENTER_SETTINGS_UNAVAILABLE' });
});
