const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { SystemRoles } = require('librechat-data-provider');

jest.mock('~/server/middleware', () => ({
  ...jest.requireActual('~/server/middleware'),
  requireJwtAuth: (_req, _res, next) => next(),
  checkAdmin: (_req, _res, next) => next(),
}));

let app;
let mongoServer;
let User;
let Notification;
let currentTestUser;

const createBaseNotification = (userId, overrides = {}) => ({
  status: 'draft',
  type: 'general',
  version: null,
  titleEn: 'Draft notification',
  titleFr: 'Brouillon de notification',
  bodyEn: 'English draft body',
  bodyFr: 'Corps francais du brouillon',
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

  const notificationsRoutes = require('./notifications');
  app.use('/api/admin/notifications', notificationsRoutes);
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  currentTestUser = await User.create({
    email: 'admin@example.com',
    name: 'Admin',
    role: SystemRoles.ADMIN,
    accountType: 'Pro',
  });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Admin notification routes', () => {
  it('limits media mutations before file handling and isolates administrators sharing an IP', async () => {
    const invalidMedia = '/api/admin/notifications/not-an-id/media/not-a-uuid';
    for (let index = 0; index < 120; index++) {
      await request(app).delete(invalidMedia).expect(400);
    }
    const blocked = await request(app)
      .post('/api/admin/notifications/not-an-id/media')
      .attach('file', Buffer.from('not a valid image'), 'fixture.png')
      .expect(429);
    expect(blocked.body.error_code).toBe('MEDIA_RATE_LIMITED');
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(await Notification.countDocuments()).toBe(0);
    currentTestUser = await User.create({
      email: 'another-admin@example.com',
      name: 'Another administrator',
      role: SystemRoles.ADMIN,
      accountType: 'Pro',
    });
    await request(app).delete(invalidMedia).expect(400);
  });

  it('creates release notes with stored type and version metadata', async () => {
    const response = await request(app).post('/api/admin/notifications').send({
      type: 'release_note',
      version: 'v2.4.0',
      titleEn: 'Release 2.4',
      titleFr: 'Version 2.4',
      bodyEn: 'English details',
      bodyFr: 'Details francais',
    });

    expect(response.status).toBe(201);
    expect(response.body).toEqual(
      expect.objectContaining({
        status: 'draft',
        type: 'release_note',
        version: 'v2.4.0',
      }),
    );
  });

  it('filters admin notifications by type and treats legacy records as general', async () => {
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'General update',
      }),
    );
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        type: 'release_note',
        version: 'v1.9.0',
        titleEn: 'Release note',
      }),
    );
    const legacyInsert = await Notification.collection.insertOne({
      status: 'draft',
      titleEn: 'Legacy item',
      titleFr: 'Element existant',
      bodyEn: 'Legacy body',
      bodyFr: 'Corps existant',
      publishedAt: null,
      expiresAt: null,
      createdBy: currentTestUser._id,
      updatedBy: currentTestUser._id,
      createdAt: new Date('2026-03-27T09:00:00.000Z'),
      updatedAt: new Date('2026-03-27T09:00:00.000Z'),
    });

    const generalResponse = await request(app).get('/api/admin/notifications?type=general');
    const releaseResponse = await request(app).get('/api/admin/notifications?type=release_note');

    expect(generalResponse.status).toBe(200);
    expect(generalResponse.body.notifications).toHaveLength(2);
    expect(
      generalResponse.body.notifications.find(
        (notification) => notification.id === legacyInsert.insertedId.toString(),
      ),
    ).toEqual(
      expect.objectContaining({
        type: 'general',
        version: null,
      }),
    );

    expect(releaseResponse.status).toBe(200);
    expect(releaseResponse.body.notifications).toHaveLength(1);
    expect(releaseResponse.body.notifications[0]).toEqual(
      expect.objectContaining({
        titleEn: 'Release note',
        type: 'release_note',
        version: 'v1.9.0',
      }),
    );
  });

  it('excludes recipient-targeted agent share notifications from admin listings', async () => {
    const recipientId = new mongoose.Types.ObjectId();
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'Admin item',
        source: 'admin',
        delivery: 'broadcast',
      }),
    );
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        source: 'agent_share',
        delivery: 'recipient',
        recipientUserId: recipientId,
        actorUserId: currentTestUser._id,
        titleEn: 'Shared agent item',
        publishedAt: new Date('2026-03-27T11:00:00.000Z'),
      }),
    );

    const response = await request(app).get('/api/admin/notifications');

    expect(response.status).toBe(200);
    expect(response.body.notifications).toHaveLength(1);
    expect(response.body.notifications[0]).toEqual(
      expect.objectContaining({
        titleEn: 'Admin item',
        source: 'admin',
      }),
    );
  });

  it('returns a bilingual conflict and preserves an edit made during publishing', async () => {
    const notification = await Notification.create(createBaseNotification(currentTestUser._id));
    const model = require('~/models/Notification');
    const findNotification = model.findAdminNotificationById;
    const read = jest
      .spyOn(model, 'findAdminNotificationById')
      .mockImplementationOnce(async (id) => {
        const snapshot = await findNotification(id);
        await Notification.updateOne(
          { _id: notification._id },
          {
            $set: {
              titleEn: 'Concurrent edit',
              updatedAt: new Date(new Date(snapshot.updatedAt).getTime() + 1000),
            },
          },
          { timestamps: false },
        );
        return snapshot;
      });

    try {
      const response = await request(app).post(
        `/api/admin/notifications/${notification._id.toString()}/publish`,
      );
      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        error_code: 'NOTIFICATION_CONFLICT',
        message: 'The notification changed. Reload it and try again.',
        messageFr: 'La notification a changé. Rechargez-la et réessayez.',
      });
      const stored = await Notification.findById(notification._id).lean();
      expect(stored.titleEn).toBe('Concurrent edit');
      expect(stored.status).toBe('draft');
      expect(stored.publishedAt).toBeNull();
    } finally {
      read.mockRestore();
    }
  });

  it('rejects publishing release notes that are missing a version', async () => {
    const releaseNote = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        type: 'release_note',
        version: null,
        titleEn: 'Release without version',
        titleFr: 'Version sans numero',
        bodyEn: 'English body',
        bodyFr: 'Corps francais',
      }),
    );

    const response = await request(app).post(
      `/api/admin/notifications/${releaseNote._id.toString()}/publish`,
    );

    expect(response.status).toBe(400);
    expect(response.body.message).toBe('Release notes require a version before publishing');
  });

  it('persists scheduledFor on create and exposes it through the API response', async () => {
    const scheduled = new Date('2099-01-01T12:00:00.000Z');
    const response = await request(app).post('/api/admin/notifications').send({
      type: 'general',
      titleEn: 'Future broadcast',
      titleFr: 'Diffusion future',
      bodyEn: 'En body',
      bodyFr: 'Corps fr',
      scheduledFor: scheduled.toISOString(),
    });

    expect(response.status).toBe(201);
    expect(response.body.scheduledFor).toBe(scheduled.toISOString());

    const stored = await Notification.findById(response.body.id).lean();
    expect(stored.scheduledFor.toISOString()).toBe(scheduled.toISOString());
  });

  it('clears scheduledFor when explicitly set to null on update', async () => {
    const draft = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        scheduledFor: new Date('2099-01-01T12:00:00.000Z'),
      }),
    );

    const response = await request(app)
      .put(`/api/admin/notifications/${draft._id.toString()}`)
      .send({ scheduledFor: null });

    expect(response.status).toBe(200);
    expect(response.body.scheduledFor).toBeNull();

    const stored = await Notification.findById(draft._id).lean();
    expect(stored.scheduledFor).toBeNull();
  });

  it('rejects invalid scheduledFor values', async () => {
    const response = await request(app).post('/api/admin/notifications').send({
      type: 'general',
      titleEn: 'Title',
      titleFr: 'Titre',
      bodyEn: 'Body',
      bodyFr: 'Corps',
      scheduledFor: 'not-a-date',
    });

    expect(response.status).toBe(400);
    expect(response.body.message).toBe('scheduledFor must be a valid date');
  });

  it('returns not found when admin routes target an agent share notification', async () => {
    const shareNotification = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        source: 'agent_share',
        delivery: 'recipient',
        recipientUserId: new mongoose.Types.ObjectId(),
        actorUserId: currentTestUser._id,
        titleEn: 'Agent share item',
        publishedAt: new Date('2026-03-27T11:00:00.000Z'),
      }),
    );

    const response = await request(app).post(
      `/api/admin/notifications/${shareNotification._id.toString()}/publish`,
    );

    expect(response.status).toBe(404);
    expect(response.body.message).toBe('Notification not found');
  });
});

describe('release media publishing contract', () => {
  const mediaId = 'f324acdb-96f5-4abc-8c98-e20e8a48be21';
  const fileId = '0a0d6218-5cf6-4d93-b048-ae2ca4318502';
  const variant = { fileId, description: 'Sanitized demonstration', captions: '', transcript: '' };
  const media = {
    id: mediaId,
    kind: 'image',
    en: variant,
    fr: { ...variant, description: 'Démonstration anonymisée' },
  };
  const file = { id: fileId, kind: 'image', mimeType: 'image/png', bytes: 100 };
  const reference = `[[nova-media:${mediaId}]]`;

  it('permits complete bilingual shared media and the auto-display option', async () => {
    const note = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        type: 'release_note',
        version: '1',
        mediaFiles: [file],
      }),
    );
    const updated = await request(app)
      .put(`/api/admin/notifications/${note.id}`)
      .send({
        media: [media],
        bodyEn: reference,
        bodyFr: reference,
        autoShow: true,
      })
      .expect(200);
    expect(updated.body.autoShow).toBe(true);
    expect(updated.body.media[0].fr.description).toBe('Démonstration anonymisée');
    const published = await request(app)
      .post(`/api/admin/notifications/${note.id}/publish`)
      .expect(200);
    expect(published.body.notification.media[0].en.fileId).toBe(fileId);
  });

  it('rejects foreign media, incomplete alternatives, and invalid edits to published releases', async () => {
    const note = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        type: 'release_note',
        version: '1',
        mediaFiles: [file],
      }),
    );
    const foreign = {
      ...media,
      en: { ...variant, fileId: '8a980291-5413-4b36-a25f-7341a13aa01e' },
    };
    await request(app)
      .put(`/api/admin/notifications/${note.id}`)
      .send({ media: [foreign] })
      .expect(400);
    await request(app)
      .put(`/api/admin/notifications/${note.id}`)
      .send({ media: [{ ...media, fr: undefined }], bodyEn: reference, bodyFr: reference })
      .expect(200);
    await request(app).post(`/api/admin/notifications/${note.id}/publish`).expect(400);
    await request(app)
      .put(`/api/admin/notifications/${note.id}`)
      .send({ media: [media] })
      .expect(200);
    await request(app).post(`/api/admin/notifications/${note.id}/publish`).expect(200);
    await request(app)
      .put(`/api/admin/notifications/${note.id}`)
      .send({ bodyFr: 'Missing the French media reference' })
      .expect(400);
    const current = await Notification.findById(note.id).lean();
    expect(current.bodyFr).toBe(reference);
  });

  it('refuses deleting referenced or previously published assets before accessing storage', async () => {
    const note = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        type: 'release_note',
        version: '1',
        mediaFiles: [file],
        media: [media],
      }),
    );
    await request(app).delete(`/api/admin/notifications/${note.id}/media/${fileId}`).expect(409);
    await Notification.updateOne(
      { _id: note._id },
      { $set: { media: [], publishedAt: new Date() } },
    );
    await request(app).delete(`/api/admin/notifications/${note.id}/media/${fileId}`).expect(409);
    expect((await Notification.findById(note.id)).mediaFiles).toHaveLength(1);
  });
});
