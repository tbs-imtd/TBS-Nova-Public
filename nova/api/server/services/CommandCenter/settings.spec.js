const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { updateCommandCenterSettings } = require('@librechat/api');
const { CommandCenterConfig } = require('~/db/models');
const requireCommandCenterEnabled = require('~/server/middleware/requireCommandCenterEnabled');
const { getCommandCenterSettings } = require('./settings');

let mongo;
const adminId = new mongoose.Types.ObjectId();
const app = express();
app.use(requireCommandCenterEnabled);
app.get('/dashboard', (_req, res) => res.json({ accessible: true }));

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

it('preserves existing availability and applies Admin updates without a cached value', async () => {
  await expect(getCommandCenterSettings()).resolves.toEqual({ enabled: true });
  await request(app).get('/dashboard').expect(200);
  await updateCommandCenterSettings(CommandCenterConfig, { enabled: false }, adminId);
  await expect(getCommandCenterSettings()).resolves.toEqual({ enabled: false });
  await request(app).get('/dashboard').expect(404, { code: 'COMMAND_CENTER_DISABLED' });
  await updateCommandCenterSettings(CommandCenterConfig, { enabled: true }, adminId);
  await request(app).get('/dashboard').expect(200);
  expect(await CommandCenterConfig.countDocuments()).toBe(1);
  expect((await CommandCenterConfig.findOne().lean()).updatedBy).toEqual(adminId);
});

it('fails closed without disclosing database errors', async () => {
  jest.spyOn(CommandCenterConfig, 'findOne').mockImplementation(() => {
    throw new Error('private connection details');
  });
  const response = await request(app).get('/dashboard').expect(503);
  expect(response.body).toEqual({ code: 'COMMAND_CENTER_UNAVAILABLE' });
});
