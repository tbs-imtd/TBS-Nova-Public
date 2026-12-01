const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { SystemRoles } = require('librechat-data-provider');

jest.mock('~/server/middleware', () => ({
  ...jest.requireActual('~/server/middleware'),
  requireJwtAuth: (_req, _res, next) => next(),
}));

let app;
let mongoServer;
let User;
let Notification;
let currentTestUser;
let testUsers;

const createBaseNotification = (userId, overrides = {}) => ({
  status: 'draft',
  titleEn: 'Release note',
  titleFr: 'Note de version',
  bodyEn: 'English release details',
  bodyFr: 'Details de version en francais',
  publishedAt: null,
  expiresAt: null,
  createdBy: userId,
  updatedBy: userId,
  ...overrides,
});

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create({
    instance: {
      ip: '127.0.0.1',
    },
  });
  await mongoose.connect(mongoServer.getUri());

  const dbModels = require('~/db/models');
  User = dbModels.User;
  Notification = dbModels.Notification;

  app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (currentTestUser) {
      req.user = {
        ...(currentTestUser.toObject ? currentTestUser.toObject() : currentTestUser),
        id: currentTestUser._id.toString(),
        _id: currentTestUser._id,
        role: currentTestUser.role,
      };
    }
    next();
  });

  const adminRoutes = require('./admin');
  app.use('/api/admin', adminRoutes);
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  testUsers = {
    admin: await User.create({
      email: 'admin@example.com',
      name: 'Admin',
      role: SystemRoles.ADMIN,
      accountType: 'Pro',
    }),
    user: await User.create({
      email: 'user@example.com',
      name: 'User',
      role: SystemRoles.USER,
      accountType: 'Plus',
    }),
  };
  currentTestUser = testUsers.admin;
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Admin notification routes', () => {
  it('rejects non-admin access', async () => {
    currentTestUser = testUsers.user;

    const response = await request(app).get('/api/admin/notifications');

    expect(response.status).toBe(403);
  });

  it('creates and filters draft notifications', async () => {
    const createResponse = await request(app).post('/api/admin/notifications').send({
      titleEn: 'Release 1',
      titleFr: 'Version 1',
      bodyEn: 'English body',
      bodyFr: 'French body',
    });

    const listResponse = await request(app).get(
      '/api/admin/notifications?status=draft&search=Release',
    );

    expect(createResponse.status).toBe(201);
    expect(createResponse.body.status).toBe('draft');
    expect(createResponse.body.createdBy).toBe(testUsers.admin._id.toString());
    expect(listResponse.status).toBe(200);
    expect(listResponse.body.notifications).toHaveLength(1);
    expect(listResponse.body.notifications[0].titleEn).toBe('Release 1');
  });

  it('requires bilingual content before publishing', async () => {
    const notification = await Notification.create(
      createBaseNotification(testUsers.admin._id, {
        titleEn: 'Incomplete release',
        titleFr: '',
        bodyEn: 'English body',
        bodyFr: '',
      }),
    );

    const response = await request(app).post(
      `/api/admin/notifications/${notification._id}/publish`,
    );

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/required before publishing/i);
  });

  it('publishes and archives notifications through the admin lifecycle', async () => {
    const notification = await Notification.create(
      createBaseNotification(testUsers.admin._id, {
        expiresAt: new Date('2099-03-27T10:00:00.000Z'),
      }),
    );

    const publishResponse = await request(app).post(
      `/api/admin/notifications/${notification._id}/publish`,
    );
    const archiveResponse = await request(app).post(
      `/api/admin/notifications/${notification._id}/archive`,
    );
    const republishResponse = await request(app).post(
      `/api/admin/notifications/${notification._id}/publish`,
    );

    expect(publishResponse.status).toBe(200);
    expect(publishResponse.body.notification.status).toBe('published');
    expect(publishResponse.body.notification.publishedAt).toBeTruthy();

    expect(archiveResponse.status).toBe(200);
    expect(archiveResponse.body.notification.status).toBe('archived');

    expect(republishResponse.status).toBe(400);
    expect(republishResponse.body.message).toMatch(/cannot be published/i);
  });
});
