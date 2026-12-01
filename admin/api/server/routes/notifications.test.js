const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { SystemRoles } = require('librechat-data-provider');

jest.mock('~/server/middleware', () => ({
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

  it('returns bilingual agent model migration alerts only to the targeted owner', async () => {
    const otherUser = await User.create({
      email: 'other-owner@example.com',
      name: 'Other Owner',
      role: SystemRoles.USER,
      accountType: 'Plus',
    });
    const agentObjectId = new mongoose.Types.ObjectId();

    await Notification.create(
      createBaseNotification(currentTestUser._id, {
        source: 'agent_share',
        delivery: 'recipient',
        recipientUserId: currentTestUser._id,
        titleEn: 'Agent model updated by administrator',
        titleFr: 'Modèle d’agent mis à jour par l’administrateur',
        bodyEn:
          'An administrator updated **Policy Agent** to `openAI/gpt-4o-mini` for support and service-continuity reasons.\n\n[Review agent](/agents/agent_policy/edit?tab=configure)',
        bodyFr:
          'Un administrateur a mis à jour **Agent Politique** vers `openAI/gpt-4o-mini` pour des raisons de soutien et de continuité du service.\n\n[Examiner l’agent](/agents/agent_policy/edit?tab=configure)',
        resourceType: 'agent',
        resourceId: agentObjectId,
        actionPath: '/agents/agent_policy/edit?tab=configure',
        eventKey: `agent_model_migration:${currentTestUser._id}:openAI:gpt-4o-mini:${Date.now()}`,
      }),
    );
    await Notification.create(
      createBaseNotification(otherUser._id, {
        source: 'agent_share',
        delivery: 'recipient',
        recipientUserId: otherUser._id,
        titleEn: 'Agent model updated by administrator',
        titleFr: 'Modèle d’agent mis à jour par l’administrateur',
        bodyEn: 'Other owner migration alert',
        bodyFr: 'Alerte de migration pour un autre propriétaire',
        resourceType: 'agent',
        resourceId: new mongoose.Types.ObjectId(),
      }),
    );

    const response = await request(app).get('/api/notifications');

    expect(response.status).toBe(200);
    expect(response.body.notifications).toHaveLength(1);
    expect(response.body.notifications[0]).toEqual(
      expect.objectContaining({
        titleEn: 'Agent model updated by administrator',
        titleFr: 'Modèle d’agent mis à jour par l’administrateur',
        delivery: 'recipient',
        source: 'agent_share',
      }),
    );
    expect(response.body.notifications[0].bodyEn).toContain('Policy Agent');
    expect(response.body.notifications[0].bodyEn).toContain('openAI/gpt-4o-mini');
    expect(response.body.notifications[0].bodyFr).toContain('Agent Politique');
  });
});
