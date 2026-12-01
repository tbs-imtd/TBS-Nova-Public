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
let NotificationRead;
let currentTestUser;

const createBaseNotification = (userId, overrides = {}) => ({
  status: 'published',
  type: 'general',
  version: null,
  titleEn: 'Release note',
  titleFr: 'Note de version',
  bodyEn: 'English release details',
  bodyFr: 'Details de version en francais',
  publishedAt: new Date('2026-03-27T10:00:00.000Z'),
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
  NotificationRead = dbModels.NotificationRead;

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
  app.use('/api/notifications', notificationsRoutes);
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  currentTestUser = await User.create({
    email: 'user@example.com',
    name: 'User',
    role: SystemRoles.USER,
    accountType: 'Plus',
  });
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('Notification routes', () => {
  it('returns broadcast notifications plus recipient-targeted agent share notifications', async () => {
    const otherUser = await User.create({
      email: 'other@example.com',
      name: 'Other User',
      role: SystemRoles.USER,
      accountType: 'Plus',
    });
    const broadcastNotification = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'Broadcast release',
        titleFr: 'Diffusion generale',
      }),
    );
    const targetedNotification = await Notification.create(
      createBaseNotification(otherUser._id, {
        source: 'agent_share',
        delivery: 'recipient',
        recipientUserId: currentTestUser._id,
        actorUserId: otherUser._id,
        resourceType: 'agent',
        resourceId: new mongoose.Types.ObjectId(),
        actionPath: '/c/new?agent_id=agent_abc123',
        titleEn: 'Agent shared with you',
        titleFr: 'Agent partage avec vous',
        bodyEn:
          'A colleague shared an agent with you.\n\n[Open agent](/c/new?agent_id=agent_abc123)',
        bodyFr:
          "Un collegue a partage un agent avec vous.\n\n[Ouvrir l'agent](/c/new?agent_id=agent_abc123)",
        publishedAt: new Date('2026-03-27T11:00:00.000Z'),
      }),
    );
    await Notification.create(
      createBaseNotification(otherUser._id, {
        source: 'agent_share',
        delivery: 'recipient',
        recipientUserId: otherUser._id,
        actorUserId: currentTestUser._id,
        titleEn: 'Someone else shared an agent',
        publishedAt: new Date('2026-03-27T12:00:00.000Z'),
      }),
    );

    const response = await request(app).get('/api/notifications?limit=10');

    expect(response.status).toBe(200);
    expect(response.body.notifications).toHaveLength(2);
    expect(response.body.notifications.map((notification) => notification.id)).toEqual([
      targetedNotification._id.toString(),
      broadcastNotification._id.toString(),
    ]);
    expect(response.body.notifications[0]).toEqual(
      expect.objectContaining({
        source: 'agent_share',
        delivery: 'recipient',
        recipientUserId: currentTestUser._id.toString(),
        actionPath: '/c/new?agent_id=agent_abc123',
      }),
    );
    expect(response.body.notifications[1]).toEqual(
      expect.objectContaining({
        source: 'admin',
        delivery: 'broadcast',
      }),
    );
  });

  it('returns only visible published notifications and includes per-user read state', async () => {
    const visibleOlder = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'Older release',
        titleFr: 'Ancienne version',
        publishedAt: new Date('2026-03-27T09:00:00.000Z'),
      }),
    );
    const visibleNewest = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        type: 'release_note',
        version: 'v2.0.0',
        titleEn: 'Newest release',
        titleFr: 'Nouvelle version',
        publishedAt: new Date('2026-03-27T10:00:00.000Z'),
      }),
    );
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        status: 'draft',
        titleEn: 'Draft release',
        publishedAt: null,
      }),
    );
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        status: 'archived',
        titleEn: 'Archived release',
      }),
    );
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'Future release',
        publishedAt: new Date('2099-03-27T10:00:00.000Z'),
      }),
    );
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'Expired release',
        expiresAt: new Date('2026-03-27T09:30:00.000Z'),
      }),
    );
    await NotificationRead.create({
      notificationId: visibleOlder._id,
      userId: currentTestUser._id,
      readAt: new Date('2026-03-27T10:30:00.000Z'),
    });

    const response = await request(app).get('/api/notifications?limit=10');

    expect(response.status).toBe(200);
    expect(response.body.nextCursor).toBeNull();
    expect(response.body.notifications).toHaveLength(2);
    expect(response.body.notifications.map((notification) => notification.titleEn)).toEqual([
      visibleNewest.titleEn,
      visibleOlder.titleEn,
    ]);
    expect(response.body.notifications[0].type).toBe('release_note');
    expect(response.body.notifications[0].version).toBe('v2.0.0');
    expect(response.body.notifications[1].type).toBe('general');
    expect(response.body.notifications[1].version).toBeNull();
    expect(response.body.notifications[0].isRead).toBe(false);
    expect(response.body.notifications[1].isRead).toBe(true);
    expect(response.body.notifications[1].readAt).toBe('2026-03-27T10:30:00.000Z');
  });

  it('hides notifications scheduled for the future and surfaces them once the schedule passes', async () => {
    const visibleNow = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'Visible now',
        publishedAt: new Date('2026-03-27T09:00:00.000Z'),
        scheduledFor: null,
      }),
    );
    const visibleAfterPastSchedule = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'Past schedule',
        publishedAt: new Date('2026-03-27T09:30:00.000Z'),
        scheduledFor: new Date('2026-03-27T09:45:00.000Z'),
      }),
    );
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'Future schedule',
        publishedAt: new Date('2026-03-27T10:00:00.000Z'),
        scheduledFor: new Date('2099-01-01T00:00:00.000Z'),
      }),
    );

    const response = await request(app).get('/api/notifications?limit=10');
    const countResponse = await request(app).get('/api/notifications/unread-count');

    expect(response.status).toBe(200);
    expect(response.body.notifications.map((notification) => notification.id).sort()).toEqual(
      [visibleNow._id.toString(), visibleAfterPastSchedule._id.toString()].sort(),
    );
    expect(countResponse.status).toBe(200);
    expect(countResponse.body.count).toBe(2);
  });

  it('treats legacy notifications without scheduledFor as immediately visible', async () => {
    const legacyInsert = await Notification.collection.insertOne({
      status: 'published',
      type: 'general',
      source: 'admin',
      delivery: 'broadcast',
      titleEn: 'Legacy without schedule',
      titleFr: 'Legacy sans planification',
      bodyEn: 'Legacy body',
      bodyFr: 'Corps legacy',
      publishedAt: new Date('2026-03-27T08:30:00.000Z'),
      expiresAt: null,
      createdBy: currentTestUser._id,
      updatedBy: currentTestUser._id,
      createdAt: new Date('2026-03-27T08:00:00.000Z'),
      updatedAt: new Date('2026-03-27T08:30:00.000Z'),
    });

    const response = await request(app).get('/api/notifications?limit=10');

    expect(response.status).toBe(200);
    const ids = response.body.notifications.map((notification) => notification.id);
    expect(ids).toContain(legacyInsert.insertedId.toString());
    const legacyNotification = response.body.notifications.find(
      (notification) => notification.id === legacyInsert.insertedId.toString(),
    );
    expect(legacyNotification.scheduledFor).toBeNull();
  });

  it('filters by notification type and treats legacy notifications as general', async () => {
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'General update',
      }),
    );
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        type: 'release_note',
        version: 'v3.1.0',
        titleEn: 'Release note',
      }),
    );
    const legacyInsert = await Notification.collection.insertOne({
      status: 'published',
      titleEn: 'Legacy notification',
      titleFr: 'Notification existante',
      bodyEn: 'Legacy body',
      bodyFr: 'Corps existant',
      publishedAt: new Date('2026-03-27T08:30:00.000Z'),
      expiresAt: null,
      createdBy: currentTestUser._id,
      updatedBy: currentTestUser._id,
      createdAt: new Date('2026-03-27T08:00:00.000Z'),
      updatedAt: new Date('2026-03-27T08:30:00.000Z'),
    });

    const generalResponse = await request(app).get('/api/notifications?type=general');
    const releaseResponse = await request(app).get('/api/notifications?type=release_note');

    expect(generalResponse.status).toBe(200);
    expect(generalResponse.body.notifications).toHaveLength(2);
    expect(generalResponse.body.notifications.map((notification) => notification.titleEn)).toEqual([
      'General update',
      'Legacy notification',
    ]);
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
        version: 'v3.1.0',
      }),
    );
  });

  it('counts only visible unread notifications', async () => {
    const otherUser = await User.create({
      email: 'other@example.com',
      name: 'Other User',
      role: SystemRoles.USER,
      accountType: 'Plus',
    });
    const readNotification = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'Read release',
      }),
    );
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'Unread release',
        publishedAt: new Date('2026-03-27T09:45:00.000Z'),
      }),
    );
    await Notification.create(
      createBaseNotification(otherUser._id, {
        source: 'agent_share',
        delivery: 'recipient',
        recipientUserId: currentTestUser._id,
        actorUserId: otherUser._id,
        titleEn: 'Shared agent',
        publishedAt: new Date('2026-03-27T09:50:00.000Z'),
      }),
    );
    await Notification.create(
      createBaseNotification(otherUser._id, {
        source: 'agent_share',
        delivery: 'recipient',
        recipientUserId: otherUser._id,
        actorUserId: currentTestUser._id,
        titleEn: 'Hidden from current user',
        publishedAt: new Date('2026-03-27T09:55:00.000Z'),
      }),
    );
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        status: 'draft',
        titleEn: 'Draft release',
        publishedAt: null,
      }),
    );
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'Expired release',
        expiresAt: new Date('2026-03-27T09:30:00.000Z'),
      }),
    );
    await NotificationRead.create({
      notificationId: readNotification._id,
      userId: currentTestUser._id,
      readAt: new Date('2026-03-27T10:30:00.000Z'),
    });

    const response = await request(app).get('/api/notifications/unread-count');

    expect(response.status).toBe(200);
    expect(response.body.count).toBe(2);
  });

  it('marks notifications as read idempotently and rejects hidden notifications', async () => {
    const otherUser = await User.create({
      email: 'other@example.com',
      name: 'Other User',
      role: SystemRoles.USER,
      accountType: 'Plus',
    });
    const visibleNotification = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'Visible release',
      }),
    );
    const hiddenNotification = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        status: 'draft',
        titleEn: 'Hidden release',
        publishedAt: null,
      }),
    );
    const targetedForOtherUser = await Notification.create(
      createBaseNotification(otherUser._id, {
        source: 'agent_share',
        delivery: 'recipient',
        recipientUserId: otherUser._id,
        actorUserId: currentTestUser._id,
        titleEn: 'Not for current user',
      }),
    );

    const firstResponse = await request(app).post(
      `/api/notifications/${visibleNotification._id}/read`,
    );
    const secondResponse = await request(app).post(
      `/api/notifications/${visibleNotification._id}/read`,
    );
    const hiddenResponse = await request(app).post(
      `/api/notifications/${hiddenNotification._id}/read`,
    );
    const wrongRecipientResponse = await request(app).post(
      `/api/notifications/${targetedForOtherUser._id}/read`,
    );

    expect(firstResponse.status).toBe(200);
    expect(secondResponse.status).toBe(200);
    expect(firstResponse.body.notificationId).toBe(visibleNotification._id.toString());
    expect(hiddenResponse.status).toBe(404);
    expect(wrongRecipientResponse.status).toBe(404);

    const readRecords = await NotificationRead.find({
      notificationId: visibleNotification._id,
      userId: currentTestUser._id,
    }).lean();

    expect(readRecords).toHaveLength(1);
  });

  it('marks every visible unread notification as read in one idempotent batch', async () => {
    const otherUser = await User.create({
      email: 'other@example.com',
      name: 'Other User',
      role: SystemRoles.USER,
      accountType: 'Plus',
    });
    const visibleBroadcast = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'Visible broadcast',
      }),
    );
    const visibleRecipient = await Notification.create(
      createBaseNotification(otherUser._id, {
        source: 'agent_share',
        delivery: 'recipient',
        recipientUserId: currentTestUser._id,
        actorUserId: otherUser._id,
        titleEn: 'Visible recipient notification',
      }),
    );
    const alreadyRead = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        titleEn: 'Already read',
      }),
    );
    const hiddenDraft = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        status: 'draft',
        publishedAt: null,
        titleEn: 'Hidden draft',
      }),
    );
    const hiddenScheduled = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        scheduledFor: new Date('2099-01-01T00:00:00.000Z'),
        titleEn: 'Hidden scheduled notification',
      }),
    );
    const wrongRecipient = await Notification.create(
      createBaseNotification(otherUser._id, {
        source: 'agent_share',
        delivery: 'recipient',
        recipientUserId: otherUser._id,
        actorUserId: currentTestUser._id,
        titleEn: 'Wrong recipient',
      }),
    );
    const originalReadAt = new Date('2026-03-27T10:30:00.000Z');
    await NotificationRead.create({
      notificationId: alreadyRead._id,
      userId: currentTestUser._id,
      readAt: originalReadAt,
    });

    const firstResponse = await request(app).post('/api/notifications/read-all');
    const secondResponse = await request(app).post('/api/notifications/read-all');
    const unreadCountResponse = await request(app).get('/api/notifications/unread-count');

    expect(firstResponse.status).toBe(200);
    expect(firstResponse.body.markedCount).toBe(2);
    expect(firstResponse.body.readAt).toEqual(expect.any(String));
    expect(secondResponse.status).toBe(200);
    expect(secondResponse.body.markedCount).toBe(0);
    expect(unreadCountResponse.body.count).toBe(0);

    const currentUserReads = await NotificationRead.find({ userId: currentTestUser._id }).lean();
    expect(currentUserReads).toHaveLength(3);
    expect(currentUserReads.map((record) => record.notificationId.toString()).sort()).toEqual(
      [visibleBroadcast._id, visibleRecipient._id, alreadyRead._id]
        .map((notificationId) => notificationId.toString())
        .sort(),
    );
    expect(
      currentUserReads.find((record) => record.notificationId.equals(alreadyRead._id)).readAt,
    ).toEqual(originalReadAt);
    expect(
      await NotificationRead.countDocuments({
        notificationId: { $in: [hiddenDraft._id, hiddenScheduled._id, wrongRecipient._id] },
        userId: currentTestUser._id,
      }),
    ).toBe(0);
  });
});

describe('automatic release HTTP boundary', () => {
  it('selects visible opted-in releases, ignores bulk read, and keeps acknowledgement durable', async () => {
    const older = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        type: 'release_note',
        version: '1',
        autoShow: true,
        publishedAt: new Date('2026-03-25T10:00:00Z'),
      }),
    );
    const newest = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        type: 'release_note',
        version: '2',
        autoShow: true,
      }),
    );
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        type: 'release_note',
        autoShow: true,
        publishedAt: new Date('2026-03-28T10:00:00Z'),
        scheduledFor: new Date('2099-01-01'),
      }),
    );
    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        type: 'release_note',
        autoShow: true,
        publishedAt: new Date('2026-03-29T10:00:00Z'),
        expiresAt: new Date('2020-01-01'),
      }),
    );
    const first = await request(app).get('/api/notifications/automatic');
    expect(first.status).toBe(200);
    expect(first.body.notification.id).toBe(newest.id);
    await request(app).post('/api/notifications/read-all').expect(200);
    expect((await request(app).get('/api/notifications/automatic')).body.notification.id).toBe(
      newest.id,
    );
    const claimed = await request(app)
      .post('/api/notifications/automatic/claim')
      .send({ notificationId: newest.id })
      .expect(200);
    expect(claimed.body.claim.notification.id).toBe(newest.id);
    await request(app)
      .post(`/api/notifications/automatic/${newest.id}/acknowledge`)
      .send({})
      .expect(200);
    await Notification.updateOne({ _id: newest._id }, { $set: { status: 'archived' } });
    expect((await request(app).get('/api/notifications/automatic')).body.notification).toBeNull();
    expect((await Notification.findById(older._id)).status).toBe('published');
  });

  it('refuses acknowledgement and claims for another recipient or a scheduled draft', async () => {
    const hidden = await Notification.create(
      createBaseNotification(currentTestUser._id, {
        type: 'release_note',
        autoShow: true,
        delivery: 'recipient',
        recipientUserId: new mongoose.Types.ObjectId(),
      }),
    );
    await request(app)
      .post(`/api/notifications/automatic/${hidden.id}/acknowledge`)
      .send({})
      .expect(404);
    expect(
      (
        await request(app)
          .post('/api/notifications/automatic/claim')
          .send({ notificationId: hidden.id })
      ).body.claim,
    ).toBeNull();
  });
});
