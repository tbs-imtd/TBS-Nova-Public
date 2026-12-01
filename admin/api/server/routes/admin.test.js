const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { SystemRoles } = require('librechat-data-provider');
const { getCurrentMonth, getQuotaForAccountType } = require('~/models/MonthlyUsage');

// The real notification flow runs here; only the external email delivery is replaced.
jest.mock('~/server/utils/sendEmail', () => jest.fn(async () => undefined));

jest.mock('~/server/middleware', () => ({
  ...jest.requireActual('~/server/middleware'),
  requireJwtAuth: (_req, _res, next) => next(),
}));

let app;
let mongoServer;
let User;
let AgentCategory;
let Transaction;
let MonthlyUsage;
let RetentionPolicyConfig;
let RetentionJobStatus;
let invalidateRetentionCaches;
let createAgent;
let updateAgent;
let testUsers;
let currentTestUser;

beforeAll(async () => {
  mongoServer = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongoServer.getUri());

  const dbModels = require('~/db/models');
  User = dbModels.User;
  AgentCategory = dbModels.AgentCategory;
  Transaction = dbModels.Transaction;
  MonthlyUsage = dbModels.MonthlyUsage;
  RetentionPolicyConfig = require('~/models/RetentionPolicyConfig');
  RetentionJobStatus = require('~/models/RetentionJobStatus');
  ({ invalidateRetentionCaches } = require('~/server/services/RetentionPolicyService'));
  ({ createAgent, updateAgent } = require('~/models/Agent'));

  app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (currentTestUser) {
      req.user = {
        ...(currentTestUser.toObject ? currentTestUser.toObject() : currentTestUser),
        id: currentTestUser._id.toString(),
        _id: currentTestUser._id,
        name: currentTestUser.name,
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
  await invalidateRetentionCaches();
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

describe('Admin routes', () => {
  it('rejects non-admin access', async () => {
    currentTestUser = testUsers.user;
    const res = await request(app).get('/api/admin/users');
    expect(res.status).toBe(403);
  });

  it('returns users with monthly usage and quotas', async () => {
    const currentMonth = getCurrentMonth();
    await MonthlyUsage.create({
      user: testUsers.user._id,
      month: currentMonth,
      usage: 1234,
      customQuota: 9999,
      lastResetDate: new Date(),
    });

    await Transaction.create({
      user: testUsers.user._id,
      tokenType: 'prompt',
      rawAmount: -10,
      tokenValue: -100,
      model: 'gpt-4o',
    });

    const res = await request(app).get('/api/admin/users');
    expect(res.status).toBe(200);

    const usersByEmail = res.body.users.reduce((acc, user) => {
      acc[user.email] = user;
      return acc;
    }, {});

    expect(usersByEmail['user@example.com'].monthlyUsage).toBe(1234);
    expect(usersByEmail['user@example.com'].monthlyQuota).toBe(9999);
    expect(usersByEmail['admin@example.com'].monthlyUsage).toBe(0);
    expect(usersByEmail['admin@example.com'].monthlyQuota).toBe(getQuotaForAccountType('Pro'));
    expect(res.body.accountTypeCounts.Pro).toBe(1);
    expect(res.body.accountTypeCounts.Plus).toBe(1);
  });

  it('sets custom quota for a user', async () => {
    const currentMonth = getCurrentMonth();
    const res = await request(app)
      .put(`/api/admin/users/${testUsers.user._id}/quota`)
      .send({ quota: 5555 });

    expect(res.status).toBe(200);

    const record = await MonthlyUsage.findOne({
      user: testUsers.user._id,
      month: currentMonth,
    }).lean();
    expect(record.customQuota).toBe(5555);
  });

  it('creates a custom agent category with an auto-generated slug', async () => {
    const res = await request(app).post('/api/admin/agents/categories').send({
      label: 'Briefing Notes',
      description: 'Summaries and briefing material',
      iconKey: 'file-text',
    });

    expect(res.status).toBe(201);
    expect(res.body.value).toBe('briefing-notes');
    expect(res.body.label).toBe('Briefing Notes');
    expect(res.body.description).toBe('Summaries and briefing material');
    expect(res.body.iconKey).toBe('file-text');
    expect(res.body.custom).toBe(true);
    expect(res.body.isActive).toBe(true);
    expect(res.body.order).toBe(0);
  });

  it('rejects duplicate custom category slugs', async () => {
    await AgentCategory.create({
      value: 'briefing-notes',
      label: 'Briefing Notes',
      custom: true,
      isActive: true,
    });

    const res = await request(app).post('/api/admin/agents/categories').send({
      label: 'Briefing Notes',
    });

    expect(res.status).toBe(409);
    expect(res.body.error).toBe('Category already exists');
  });

  it('archives a category without deleting it', async () => {
    await AgentCategory.create({
      value: 'briefing-notes',
      label: 'Briefing Notes',
      custom: true,
      isActive: true,
    });

    const res = await request(app)
      .patch('/api/admin/agents/categories/briefing-notes')
      .send({ isActive: false });

    expect(res.status).toBe(200);
    expect(res.body.value).toBe('briefing-notes');
    expect(res.body.isActive).toBe(false);

    const category = await AgentCategory.findOne({ value: 'briefing-notes' }).lean();
    expect(category).toBeTruthy();
    expect(category?.isActive).toBe(false);
  });

  it('returns admin agent summaries without sensitive internals', async () => {
    await createAgent({
      id: 'agent_summary_test',
      name: 'Governed Agent',
      name_en: 'Governed Agent',
      provider: 'openAI',
      model: 'gpt-4o',
      author: testUsers.user._id,
      instructions: 'Top secret system prompt',
      tools: ['web_search'],
      model_parameters: { temperature: 0.3 },
      governance: { status: 'published', isOfficial: true },
      visibility: 'marketplace',
      category: 'general',
    });

    const response = await request(app).get('/api/admin/agents');

    expect(response.status).toBe(200);
    expect(response.body.agents).toHaveLength(1);
    expect(response.body.agents[0]).toEqual(
      expect.objectContaining({
        id: 'agent_summary_test',
        name: 'Governed Agent',
        category: 'general',
        provider: 'openAI',
        model: 'gpt-4o',
        visibility: 'marketplace',
        owner: expect.objectContaining({
          id: testUsers.user._id.toString(),
          email: 'user@example.com',
        }),
      }),
    );
    expect(response.body.agents[0]).not.toHaveProperty('instructions');
    expect(response.body.agents[0]).not.toHaveProperty('versions');
  });

  it('returns summary detail without sensitive internals and exposes sensitive details separately', async () => {
    const agent = await createAgent({
      id: 'agent_detail_test',
      name: 'Detailed Agent',
      name_en: 'Detailed Agent',
      description: 'Public summary',
      description_en: 'Public summary',
      provider: 'openAI',
      model: 'gpt-4o',
      author: testUsers.user._id,
      instructions: 'Initial prompt',
      tools: ['web_search'],
      model_parameters: { temperature: 0.4 },
      conversation_starters: ['Start here'],
      edges: [{ from: 'supervisor', to: 'worker', description: 'handoff' }],
      support_contact: { name: 'Ops', email: 'ops@example.com' },
      governance: { status: 'published', isOfficial: false },
      visibility: 'shared_only',
      category: 'general',
    });

    await updateAgent(
      { id: agent.id },
      {
        instructions: 'Updated prompt',
        tools: ['web_search', 'file_search'],
        model_parameters: { temperature: 0.1 },
        conversation_starters: ['Updated starter'],
      },
      { updatingUserId: testUsers.admin._id.toString() },
    );

    const summaryResponse = await request(app).get(`/api/admin/agents/${agent.id}`);
    const detailsResponse = await request(app).get(`/api/admin/agents/${agent.id}/details`);

    expect(summaryResponse.status).toBe(200);
    expect(summaryResponse.body).toEqual(
      expect.objectContaining({
        id: agent.id,
        name: 'Detailed Agent',
        category: 'general',
        provider: 'openAI',
        model: 'gpt-4o',
        owner: expect.objectContaining({
          id: testUsers.user._id.toString(),
        }),
      }),
    );
    expect(summaryResponse.body).not.toHaveProperty('instructions');
    expect(summaryResponse.body).not.toHaveProperty('versions');

    expect(detailsResponse.status).toBe(200);
    expect(detailsResponse.body).toEqual(
      expect.objectContaining({
        id: agent.id,
        instructions: 'Updated prompt',
        provider: 'openAI',
        model: 'gpt-4o',
        tools: ['web_search', 'file_search'],
        conversation_starters: ['Updated starter'],
      }),
    );
    expect(detailsResponse.body.versions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          versionNumber: 1,
          instructions: 'Initial prompt',
        }),
        expect.objectContaining({
          versionNumber: 2,
          instructions: 'Updated prompt',
        }),
      ]),
    );
  });

  it('rejects non-admin access to agent sensitive details', async () => {
    const agent = await createAgent({
      id: 'agent_non_admin_detail',
      name: 'Sensitive Agent',
      provider: 'openAI',
      model: 'gpt-4o',
      author: testUsers.admin._id,
    });

    currentTestUser = testUsers.user;
    const response = await request(app).get(`/api/admin/agents/${agent.id}/details`);

    expect(response.status).toBe(403);
  });

  it('updates account type and quota', async () => {
    const currentMonth = getCurrentMonth();
    const res = await request(app)
      .put(`/api/admin/users/${testUsers.user._id}/account-type`)
      .send({ accountType: 'Pro' });

    expect(res.status).toBe(200);

    const updatedUser = await User.findById(testUsers.user._id).lean();
    expect(updatedUser.accountType).toBe('Pro');

    const record = await MonthlyUsage.findOne({
      user: testUsers.user._id,
      month: currentMonth,
    }).lean();
    expect(record.customQuota).toBe(getQuotaForAccountType('Pro'));
  });

  it('resets usage for a user', async () => {
    const currentMonth = getCurrentMonth();
    await MonthlyUsage.create({
      user: testUsers.user._id,
      month: currentMonth,
      usage: 500,
      customQuota: 2000,
      lastResetDate: new Date(),
    });

    const res = await request(app).post(`/api/admin/users/${testUsers.user._id}/usage/reset`);
    expect(res.status).toBe(200);

    const record = await MonthlyUsage.findOne({
      user: testUsers.user._id,
      month: currentMonth,
    }).lean();
    expect(record.usage).toBe(0);
  });

  it('resets usage for all users in the current month', async () => {
    const currentMonth = getCurrentMonth();
    await MonthlyUsage.create({
      user: testUsers.user._id,
      month: currentMonth,
      usage: 800,
      customQuota: 2000,
      lastResetDate: new Date(),
    });
    await MonthlyUsage.create({
      user: testUsers.admin._id,
      month: currentMonth,
      usage: 300,
      customQuota: 5000,
      lastResetDate: new Date(),
    });

    const res = await request(app).post('/api/admin/users/usage/reset-all');
    expect(res.status).toBe(200);

    const records = await MonthlyUsage.find({ month: currentMonth }).lean();
    expect(records.every((record) => record.usage === 0)).toBe(true);
  });

  it('returns overview metrics', async () => {
    const currentMonth = getCurrentMonth();
    await MonthlyUsage.create([
      {
        user: testUsers.user._id,
        month: currentMonth,
        usage: 120,
        customQuota: 100,
        lastResetDate: new Date(),
      },
      {
        user: testUsers.admin._id,
        month: currentMonth,
        usage: 50,
        customQuota: 200,
        lastResetDate: new Date(),
      },
    ]);

    await Transaction.create([
      {
        user: testUsers.user._id,
        tokenType: 'prompt',
        rawAmount: -10,
        tokenValue: -100,
        model: 'gpt-4o',
        createdAt: new Date(),
      },
      {
        user: testUsers.admin._id,
        tokenType: 'prompt',
        rawAmount: -10,
        tokenValue: -100,
        model: 'gpt-4o',
        createdAt: new Date(),
      },
    ]);

    await RetentionPolicyConfig.create({
      singletonKey: 'default',
      standardConversationRetentionDays: 45,
      updatedBy: testUsers.admin._id,
    });
    await RetentionJobStatus.create({
      jobName: 'standard_chat_retention',
      lastStatus: 'success',
      lastStartedAt: new Date('2026-03-20T12:00:00.000Z'),
      lastSucceededAt: new Date('2026-03-20T12:05:00.000Z'),
      lastSummary: { deletedConversations: 2, deletedMessages: 4 },
      pendingFileCleanup: [],
    });

    const res = await request(app).get('/api/admin/overview');
    expect(res.status).toBe(200);
    expect(res.body.month).toBe(currentMonth);
    expect(res.body.totalUsers).toBe(2);
    expect(res.body.activeUsers).toBe(2);
    expect(res.body.monthlyUsage).toBe(170);
    expect(res.body.totalQuota).toBe(300);
    expect(res.body.quotaBreaches).toBe(1);
    expect(res.body.retention.standardConversationRetentionDays).toBe(45);
    expect(res.body.retention.lastStatus).toBe('success');
    expect(res.body.retention.lastSummary.deletedConversations).toBe(2);
  });

  it('returns the default retention policy when no override exists', async () => {
    const res = await request(app).get('/api/admin/retention-policy');

    expect(res.status).toBe(200);
    expect(res.body.standardConversationRetentionDays).toBe(30);
    expect(res.body.updatedAt).toBeNull();
    expect(res.body.updatedBy).toBeNull();
  });

  it('updates the retention policy', async () => {
    const res = await request(app)
      .put('/api/admin/retention-policy')
      .send({ standardConversationRetentionDays: 90 });

    expect(res.status).toBe(200);
    expect(res.body.standardConversationRetentionDays).toBe(90);

    const saved = await RetentionPolicyConfig.findOne({ singletonKey: 'default' }).lean();
    expect(saved.standardConversationRetentionDays).toBe(90);
    expect(String(saved.updatedBy)).toBe(String(testUsers.admin._id));
  });

  it('rejects invalid retention policy updates', async () => {
    const res = await request(app)
      .put('/api/admin/retention-policy')
      .send({ standardConversationRetentionDays: 0 });

    expect(res.status).toBe(400);
  });

  describe('Content Safety thresholds', () => {
    const route = '/api/admin/security/content-safety-thresholds';
    const allMedium = { hate: 'medium', sexual: 'medium', violence: 'medium', selfHarm: 'medium' };
    // Legacy names keep cutoffs 2, 4 and 6; odd cutoffs are stored as decimal strings.
    const thresholds = {
      unclassified: { ...allMedium, hate: 'high', sexual: '5', violence: '7' },
      protected_b: { hate: 'low', sexual: '1', violence: '3', selfHarm: 'low' },
    };
    const getStored = async () =>
      require('~/models/ProtectedBConfig').findOne({ singletonKey: 'default' }).lean();

    it('returns medium defaults when no configuration exists', async () => {
      const res = await request(app).get(route).expect(200);

      expect(res.body).toEqual({
        thresholds: { unclassified: allMedium, protected_b: allMedium },
        updatedAt: null,
        updatedBy: null,
        updatedByName: null,
        updatedByEmail: null,
      });
    });

    it('saves a complete update and attributes it to the administrator', async () => {
      const res = await request(app)
        .put(route)
        .send({ thresholds, expectedUpdatedAt: null })
        .expect(200);

      expect(res.body).toEqual({
        thresholds,
        updatedAt: expect.any(String),
        updatedBy: String(testUsers.admin._id),
        updatedByName: 'Admin',
        updatedByEmail: 'admin@example.com',
      });
      const stored = await getStored();
      expect(stored.contentSafetyThresholds).toEqual(thresholds);
      expect(String(stored.contentSafetyThresholdsUpdatedBy)).toBe(String(testUsers.admin._id));
      // The Classification Policies card's attribution belongs to policy writes only.
      expect(stored.updatedBy).toBeUndefined();
      expect((await request(app).get(route).expect(200)).body.thresholds).toEqual(thresholds);
    });

    it('rejects a stale version with a bilingual 409 and keeps the newer thresholds', async () => {
      const first = await request(app)
        .put(route)
        .send({ thresholds, expectedUpdatedAt: null })
        .expect(200);
      const stale = { unclassified: allMedium, protected_b: allMedium };

      for (const expectedUpdatedAt of [null, '2020-01-01T00:00:00.000Z']) {
        const res = await request(app)
          .put(route)
          .send({ thresholds: stale, expectedUpdatedAt })
          .expect(409);
        expect(res.body.error_code).toBe('CONTENT_SAFETY_THRESHOLDS_CONFLICT');
        expect(res.body.message).toMatch(/Another administrator .* \/ Un autre administrateur/);
      }
      const stored = await getStored();
      expect(stored.contentSafetyThresholds).toEqual(thresholds);
      expect(stored.contentSafetyThresholdsUpdatedAt.toISOString()).toBe(first.body.updatedAt);

      const next = await request(app)
        .put(route)
        .send({ thresholds: stale, expectedUpdatedAt: first.body.updatedAt })
        .expect(200);
      expect(next.body.thresholds).toEqual(stale);
    });

    it('rejects non-administrators for reads and writes without changing storage', async () => {
      currentTestUser = testUsers.user;

      await request(app).get(route).expect(403);
      await request(app).put(route).send({ thresholds, expectedUpdatedAt: null }).expect(403);
      expect(await getStored()).toBeNull();
    });

    it.each(
      [
        ['an empty body', {}],
        ['a missing version', { thresholds }],
        ['a malformed version', { thresholds, expectedUpdatedAt: 'latest' }],
        ['a missing classification', { thresholds: { unclassified: allMedium } }],
        [
          'a missing category',
          { thresholds: { ...thresholds, protected_b: { hate: 'low', sexual: 'low' } } },
        ],
        [
          'a disabled level',
          { thresholds: { ...thresholds, unclassified: { ...allMedium, selfHarm: 'off' } } },
        ],
        [
          'a numeric severity',
          { thresholds: { ...thresholds, unclassified: { ...allMedium, hate: 4 } } },
        ],
        [
          'a numeric odd severity',
          { thresholds: { ...thresholds, unclassified: { ...allMedium, hate: 3 } } },
        ],
        [
          'an even score instead of its legacy name',
          { thresholds: { ...thresholds, unclassified: { ...allMedium, hate: '2' } } },
        ],
        [
          'an out-of-range score',
          { thresholds: { ...thresholds, protected_b: { ...thresholds.protected_b, hate: '0' } } },
        ],
        ['an extra classification', { thresholds: { ...thresholds, protected_c: allMedium } }],
        [
          'an extra category',
          { thresholds: { ...thresholds, unclassified: { ...allMedium, jailbreak: 'low' } } },
        ],
        ['an extra top-level key', { thresholds, updatedBy: 'attacker-chosen-user-id' }],
        ['a non-object payload', { thresholds: 'medium' }],
      ].map(([label, payload]) => [
        label,
        'expectedUpdatedAt' in payload || label === 'a missing version'
          ? payload
          : { ...payload, expectedUpdatedAt: null },
      ]),
    )('rejects %s with a bilingual 400 and no write', async (_label, payload) => {
      const res = await request(app).put(route).send(payload).expect(400);

      expect(res.body.error_code).toBe('INVALID_CONTENT_SAFETY_THRESHOLDS');
      expect(res.body.message).toMatch(/Content Safety thresholds .* \/ Les seuils/);
      expect(await getStored()).toBeNull();
    });
  });

  describe('Jailbreak policy', () => {
    const route = '/api/admin/security/jailbreak-policy';
    const standard = { unclassified: 'standard', protected_b: 'standard' };
    const policy = { unclassified: 'standard', protected_b: 'strict' };
    const getStored = async () =>
      require('~/models/ProtectedBConfig').findOne({ singletonKey: 'default' }).lean();

    it('returns standard, the current enforcement, when no configuration exists', async () => {
      const res = await request(app).get(route).expect(200);

      expect(res.body).toEqual({
        policy: standard,
        updatedAt: null,
        updatedBy: null,
        updatedByName: null,
        updatedByEmail: null,
      });
    });

    it('saves a complete update with its own attribution and leaves thresholds alone', async () => {
      const res = await request(app)
        .put(route)
        .send({ policy, expectedUpdatedAt: null })
        .expect(200);

      expect(res.body).toEqual({
        policy,
        updatedAt: expect.any(String),
        updatedBy: String(testUsers.admin._id),
        updatedByName: 'Admin',
        updatedByEmail: 'admin@example.com',
      });
      const stored = await getStored();
      expect(stored.jailbreakPolicy).toEqual(policy);
      expect(String(stored.jailbreakPolicyUpdatedBy)).toBe(String(testUsers.admin._id));
      // Other cards keep their own attribution.
      expect(stored.updatedBy).toBeUndefined();
      expect(stored.contentSafetyThresholdsUpdatedAt).toBeUndefined();
      expect((await request(app).get(route).expect(200)).body.policy).toEqual(policy);
    });

    it('rejects a stale version with a bilingual 409 and keeps the newer policy', async () => {
      const first = await request(app)
        .put(route)
        .send({ policy, expectedUpdatedAt: null })
        .expect(200);

      for (const expectedUpdatedAt of [null, '2020-01-01T00:00:00.000Z']) {
        const res = await request(app)
          .put(route)
          .send({ policy: standard, expectedUpdatedAt })
          .expect(409);
        expect(res.body.error_code).toBe('JAILBREAK_POLICY_CONFLICT');
        expect(res.body.message).toMatch(/Another administrator .* \/ Un autre administrateur/);
      }
      const stored = await getStored();
      expect(stored.jailbreakPolicy).toEqual(policy);
      expect(stored.jailbreakPolicyUpdatedAt.toISOString()).toBe(first.body.updatedAt);

      const next = await request(app)
        .put(route)
        .send({ policy: standard, expectedUpdatedAt: first.body.updatedAt })
        .expect(200);
      expect(next.body.policy).toEqual(standard);
    });

    it('rejects non-administrators for reads and writes without changing storage', async () => {
      currentTestUser = testUsers.user;

      await request(app).get(route).expect(403);
      await request(app).put(route).send({ policy, expectedUpdatedAt: null }).expect(403);
      expect(await getStored()).toBeNull();
    });

    it.each([
      ['an empty body', {}],
      ['a missing version', { policy }],
      ['a missing classification', { policy: { unclassified: 'strict' }, expectedUpdatedAt: null }],
      ['a disabled level', { policy: { ...policy, unclassified: 'off' }, expectedUpdatedAt: null }],
      [
        'an alert-only level',
        { policy: { ...policy, protected_b: 'alert' }, expectedUpdatedAt: null },
      ],
      ['a numeric score', { policy: { ...policy, unclassified: 0.5 }, expectedUpdatedAt: null }],
      [
        'an extra classification',
        { policy: { ...policy, protected_c: 'strict' }, expectedUpdatedAt: null },
      ],
      [
        'an extra top-level key',
        { policy, expectedUpdatedAt: null, updatedBy: 'attacker-chosen-user-id' },
      ],
    ])('rejects %s with a bilingual 400 and no write', async (_label, payload) => {
      const res = await request(app).put(route).send(payload).expect(400);

      expect(res.body.error_code).toBe('INVALID_JAILBREAK_POLICY');
      expect(res.body.message).toMatch(/jailbreak policy .* \/ La politique/);
      expect(await getStored()).toBeNull();
    });
  });

  describe('Guardrail screening enablement', () => {
    const route = '/api/admin/security/guardrails-enablement';
    const allOn = { unclassified: true, protected_b: true };
    const enabled = { unclassified: false, protected_b: true };
    const getStored = async () =>
      require('~/models/ProtectedBConfig').findOne({ singletonKey: 'default' }).lean();

    it('returns on for both classifications when no configuration exists', async () => {
      const res = await request(app).get(route).expect(200);

      expect(res.body).toEqual({
        enabled: allOn,
        updatedAt: null,
        updatedBy: null,
        updatedByName: null,
        updatedByEmail: null,
      });
    });

    it('turns one classification off and back on with its own attribution', async () => {
      const off = await request(app)
        .put(route)
        .send({ enabled, expectedUpdatedAt: null })
        .expect(200);

      expect(off.body).toEqual({
        enabled,
        updatedAt: expect.any(String),
        updatedBy: String(testUsers.admin._id),
        updatedByName: 'Admin',
        updatedByEmail: 'admin@example.com',
      });
      const stored = await getStored();
      expect(stored.guardrailsEnabledByClassification).toEqual(enabled);
      expect(String(stored.guardrailsEnabledByClassificationUpdatedBy)).toBe(
        String(testUsers.admin._id),
      );
      // Other cards keep their own attribution.
      expect(stored.updatedBy).toBeUndefined();
      expect(stored.jailbreakPolicyUpdatedAt).toBeUndefined();
      expect(stored.contentSafetyThresholdsUpdatedAt).toBeUndefined();

      const on = await request(app)
        .put(route)
        .send({ enabled: allOn, expectedUpdatedAt: off.body.updatedAt })
        .expect(200);
      expect(on.body.enabled).toEqual(allOn);
      expect((await request(app).get(route).expect(200)).body.enabled).toEqual(allOn);
    });

    it('rejects a stale version with a bilingual 409 and keeps the newer setting', async () => {
      const first = await request(app)
        .put(route)
        .send({ enabled, expectedUpdatedAt: null })
        .expect(200);

      for (const expectedUpdatedAt of [null, '2020-01-01T00:00:00.000Z']) {
        const res = await request(app)
          .put(route)
          .send({ enabled: allOn, expectedUpdatedAt })
          .expect(409);
        expect(res.body.error_code).toBe('GUARDRAILS_ENABLEMENT_CONFLICT');
        expect(res.body.message).toMatch(/Another administrator .* \/ Un autre administrateur/);
      }
      const stored = await getStored();
      expect(stored.guardrailsEnabledByClassification).toEqual(enabled);
      expect(stored.guardrailsEnabledByClassificationUpdatedAt.toISOString()).toBe(
        first.body.updatedAt,
      );
    });

    it('rejects non-administrators for reads and writes without changing storage', async () => {
      currentTestUser = testUsers.user;

      await request(app).get(route).expect(403);
      await request(app).put(route).send({ enabled, expectedUpdatedAt: null }).expect(403);
      expect(await getStored()).toBeNull();
    });

    it.each([
      ['an empty body', {}],
      ['a missing version', { enabled }],
      ['a missing classification', { enabled: { unclassified: false }, expectedUpdatedAt: null }],
      [
        'a string boolean',
        { enabled: { ...enabled, protected_b: 'true' }, expectedUpdatedAt: null },
      ],
      ['a numeric flag', { enabled: { ...enabled, unclassified: 0 }, expectedUpdatedAt: null }],
      ['a null flag', { enabled: { ...enabled, unclassified: null }, expectedUpdatedAt: null }],
      [
        'an extra classification',
        { enabled: { ...enabled, protected_c: false }, expectedUpdatedAt: null },
      ],
      [
        'an extra top-level key',
        { enabled, expectedUpdatedAt: null, updatedBy: 'attacker-chosen-user-id' },
      ],
    ])('rejects %s with a bilingual 400 and no write', async (_label, payload) => {
      const res = await request(app).put(route).send(payload).expect(400);

      expect(res.body.error_code).toBe('INVALID_GUARDRAILS_ENABLEMENT');
      expect(res.body.message).toMatch(/Guardrail screening .* \/ Le filtrage/);
      expect(await getStored()).toBeNull();
    });
  });

  describe('Guardrail reviewer models', () => {
    const route = '/api/admin/security/guardrail-reviewer-models';
    const shared = { id: 'azureOpenAI:shared', label: 'Label shared', labelFr: 'Étiquette shared' };
    const unclassOnly = { id: 'azureOpenAI:unclass-only', label: 'Label unclass-only' };
    // Nova's verdict (its runtime reviewer check); the Admin Center never re-derives eligibility.
    const eligibleOptions = () => ({ unclassified: [shared, unclassOnly], protected_b: [shared] });
    const originalNovaApiBaseUrl = process.env.NOVA_API_BASE_URL;
    let novaServer;
    let catalogueStatus;
    let novaOptions;
    let forwardedAuthorization;
    const getStored = async () =>
      require('~/models/ProtectedBConfig').findOne({ singletonKey: 'default' }).lean();

    beforeAll(async () => {
      const novaApp = express();
      novaApp.get('/api/admin/model-policy/guardrail-reviewer-options', (req, res) => {
        forwardedAuthorization = req.get('authorization');
        if (catalogueStatus !== 200) {
          return res.status(catalogueStatus).json({ message: 'nova-upstream-detail' });
        }
        return res.status(200).json({ options: novaOptions });
      });
      await new Promise((resolve) => {
        novaServer = novaApp.listen(0, '127.0.0.1', resolve);
      });
      process.env.NOVA_API_BASE_URL = `http://127.0.0.1:${novaServer.address().port}`;
    });

    afterAll(async () => {
      if (originalNovaApiBaseUrl === undefined) {
        delete process.env.NOVA_API_BASE_URL;
      } else {
        process.env.NOVA_API_BASE_URL = originalNovaApiBaseUrl;
      }
      await new Promise((resolve) => novaServer.close(resolve));
    });

    beforeEach(() => {
      catalogueStatus = 200;
      novaOptions = eligibleOptions();
      forwardedAuthorization = undefined;
    });

    it('defaults to none and lists exactly the models Nova accepts per classification', async () => {
      const res = await request(app)
        .get(route)
        .set('authorization', 'Bearer admin-session')
        .expect(200);

      expect(forwardedAuthorization).toBe('Bearer admin-session');
      expect(res.body).toEqual({
        models: { unclassified: null, protected_b: null },
        options: eligibleOptions(),
        catalogueAvailable: true,
        updatedAt: null,
        updatedBy: null,
        updatedByName: null,
        updatedByEmail: null,
      });
    });

    it('saves each classification independently with its own attribution and audit', async () => {
      // The audit sink is the structured logger; spy on it without replacing it.
      const auditSpy = jest.spyOn(require('@librechat/data-schemas').logger, 'info');
      const models = {
        unclassified: 'azureOpenAI:unclass-only',
        protected_b: 'azureOpenAI:shared',
      };

      const saved = await request(app)
        .put(route)
        .send({ models, expectedUpdatedAt: null })
        .expect(200);

      expect(saved.body).toMatchObject({
        models,
        catalogueAvailable: true,
        updatedAt: expect.any(String),
        updatedBy: String(testUsers.admin._id),
        updatedByName: 'Admin',
        updatedByEmail: 'admin@example.com',
      });
      const stored = await getStored();
      expect(stored.guardrailReviewerModels).toEqual(models);
      expect(String(stored.guardrailReviewerModelsUpdatedBy)).toBe(String(testUsers.admin._id));
      // Other guardrail cards keep their own attribution and values.
      expect(stored.guardrailsEnabledByClassificationUpdatedAt).toBeUndefined();
      expect(stored.contentSafetyThresholdsUpdatedAt).toBeUndefined();
      expect(stored.updatedBy).toBeUndefined();
      expect(auditSpy).toHaveBeenCalledWith(
        'audit.admin.guardrail_reviewer_models_changed',
        expect.objectContaining({
          auditActorId: String(testUsers.admin._id),
          metadata: {
            action: 'guardrail_reviewer_models_update',
            previousModels: { unclassified: null, protected_b: null },
            models,
            changedClassifications: ['unclassified', 'protected_b'],
          },
        }),
      );

      const cleared = await request(app)
        .put(route)
        .send({
          models: { ...models, unclassified: null },
          expectedUpdatedAt: saved.body.updatedAt,
        })
        .expect(200);
      expect(cleared.body.models).toEqual({
        unclassified: null,
        protected_b: 'azureOpenAI:shared',
      });
      auditSpy.mockRestore();
    });

    it.each([
      ['a model Nova lists only for the other classification', 'protected_b', unclassOnly.id],
      // Nova never lists a duplicated catalogue id, even when every entry would be eligible.
      ['a model Nova does not list', 'unclassified', 'azureOpenAI:dup'],
      ['an unknown model', 'unclassified', 'azureOpenAI:not-in-catalogue'],
      ['a raw deployment name instead of its catalogue id', 'unclassified', 'shared'],
    ])('rejects %s with a bilingual 400 and no write', async (_label, classification, modelId) => {
      const res = await request(app)
        .put(route)
        .send({
          models: { unclassified: null, protected_b: null, [classification]: modelId },
          expectedUpdatedAt: null,
        })
        .expect(400);

      expect(res.body).toEqual({
        error_code: 'GUARDRAIL_REVIEWER_MODEL_NOT_ELIGIBLE',
        message: expect.stringMatching(/not one Nova currently accepts .* \/ Un modèle choisi/),
        classifications: [classification],
      });
      expect((await getStored())?.guardrailReviewerModels).toBeUndefined();
    });

    it('rejects re-saving a choice that became ineligible but allows clearing it', async () => {
      const saved = await request(app)
        .put(route)
        .send({
          models: { unclassified: null, protected_b: 'azureOpenAI:shared' },
          expectedUpdatedAt: null,
        })
        .expect(200);
      // Nova no longer accepts the model for Protected B: the saved choice is now stale.
      novaOptions = { ...eligibleOptions(), protected_b: [] };

      const stale = await request(app)
        .put(route)
        .send({
          models: { unclassified: 'azureOpenAI:shared', protected_b: 'azureOpenAI:shared' },
          expectedUpdatedAt: saved.body.updatedAt,
        })
        .expect(400);
      expect(stale.body.classifications).toEqual(['protected_b']);

      const cleared = await request(app)
        .put(route)
        .send({
          models: { unclassified: 'azureOpenAI:shared', protected_b: null },
          expectedUpdatedAt: saved.body.updatedAt,
        })
        .expect(200);
      expect(cleared.body.models).toEqual({
        unclassified: 'azureOpenAI:shared',
        protected_b: null,
      });
    });

    it.each([
      ['rejects the proxy identity', 401],
      ['forbids the proxy identity', 403],
      ['rate limits the Admin Center', 429],
      ['cannot decide', 503],
      ['predates the reviewer options endpoint', 404],
    ])(
      'relays %s as HTTP %s, fails closed, and still allows clearing without Nova',
      async (_label, responseStatus) => {
        const saved = await request(app)
          .put(route)
          .send({
            models: { unclassified: 'azureOpenAI:shared', protected_b: null },
            expectedUpdatedAt: null,
          })
          .expect(200);
        catalogueStatus = responseStatus;
        // Nova refusing the proxy identity is relayed as 403, never as the admin's own 401.
        const expectedStatus = responseStatus === 401 ? 403 : responseStatus;

        // The read relays Nova's status with only local data; Nova's body is never forwarded.
        const read = await request(app).get(route).expect(expectedStatus);
        expect(read.body).toEqual({
          error_code: 'NOVA_MODEL_CATALOGUE_UNAVAILABLE',
          message: expect.stringMatching(
            /change a choice to None .* \/ .*remplacer un choix par Aucun/,
          ),
          saved: {
            models: { unclassified: 'azureOpenAI:shared', protected_b: null },
            updatedAt: saved.body.updatedAt,
            updatedBy: String(testUsers.admin._id),
            updatedByName: 'Admin',
            updatedByEmail: 'admin@example.com',
          },
        });
        expect(JSON.stringify(read.body)).not.toContain('nova-upstream-detail');

        const rejected = await request(app)
          .put(route)
          .send({
            models: { unclassified: 'azureOpenAI:shared', protected_b: 'azureOpenAI:shared' },
            expectedUpdatedAt: saved.body.updatedAt,
          })
          .expect(expectedStatus);
        expect(rejected.body).toEqual({
          error_code: 'NOVA_MODEL_CATALOGUE_UNAVAILABLE',
          message: expect.stringMatching(/Unable to verify .* \/ Impossible de vérifier/),
        });
        const unchanged = await getStored();
        expect(unchanged.guardrailReviewerModels).toEqual({
          unclassified: 'azureOpenAI:shared',
          protected_b: null,
        });
        expect(unchanged.guardrailReviewerModelsUpdatedAt.toISOString()).toBe(saved.body.updatedAt);

        // Clearing both never contacts Nova, so no failed call is made and then hidden.
        forwardedAuthorization = undefined;
        const none = await request(app)
          .put(route)
          .set('authorization', 'Bearer admin-session')
          .send({
            models: { unclassified: null, protected_b: null },
            expectedUpdatedAt: read.body.saved.updatedAt,
          })
          .expect(200);
        expect(forwardedAuthorization).toBeUndefined();
        expect(none.body).toMatchObject({
          models: { unclassified: null, protected_b: null },
          options: { unclassified: [], protected_b: [] },
          catalogueAvailable: false,
        });
        expect((await getStored()).guardrailReviewerModels).toEqual({
          unclassified: null,
          protected_b: null,
        });
      },
    );

    it('during an outage removes one saved reviewer and keeps the other, but adds nothing', async () => {
      const auditSpy = jest.spyOn(require('@librechat/data-schemas').logger, 'info');
      const both = await request(app)
        .put(route)
        .send({
          models: { unclassified: 'azureOpenAI:unclass-only', protected_b: 'azureOpenAI:shared' },
          expectedUpdatedAt: null,
        })
        .expect(200);
      catalogueStatus = 503;

      // A new or changed ID, or a save that changes nothing, cannot be verified and is refused.
      for (const models of [
        { unclassified: 'azureOpenAI:shared', protected_b: null },
        { unclassified: 'azureOpenAI:unclass-only', protected_b: 'azureOpenAI:shared' },
      ]) {
        const refused = await request(app)
          .put(route)
          .send({ models, expectedUpdatedAt: both.body.updatedAt })
          .expect(503);
        expect(refused.body.error_code).toBe('NOVA_MODEL_CATALOGUE_UNAVAILABLE');
      }
      expect((await getStored()).guardrailReviewerModelsUpdatedAt.toISOString()).toBe(
        both.body.updatedAt,
      );

      // Removal is still bound to the version the admin saw.
      await request(app)
        .put(route)
        .send({
          models: { unclassified: 'azureOpenAI:unclass-only', protected_b: null },
          expectedUpdatedAt: null,
        })
        .expect(409);

      auditSpy.mockClear();
      const removed = await request(app)
        .put(route)
        .send({
          models: { unclassified: 'azureOpenAI:unclass-only', protected_b: null },
          expectedUpdatedAt: both.body.updatedAt,
        })
        .expect(200);
      expect(removed.body).toMatchObject({
        models: { unclassified: 'azureOpenAI:unclass-only', protected_b: null },
        options: { unclassified: [], protected_b: [] },
        catalogueAvailable: false,
      });
      expect((await getStored()).guardrailReviewerModels).toEqual({
        unclassified: 'azureOpenAI:unclass-only',
        protected_b: null,
      });
      expect(auditSpy).toHaveBeenCalledWith(
        'audit.admin.guardrail_reviewer_models_changed',
        expect.objectContaining({
          metadata: expect.objectContaining({ changedClassifications: ['protected_b'] }),
        }),
      );

      // Restoring the removed reviewer is a new non-null choice and still needs Nova.
      await request(app)
        .put(route)
        .send({
          models: { unclassified: 'azureOpenAI:unclass-only', protected_b: 'azureOpenAI:shared' },
          expectedUpdatedAt: removed.body.updatedAt,
        })
        .expect(503);
      auditSpy.mockRestore();
    });

    it('re-validates a kept choice against Nova when Nova can answer', async () => {
      await request(app)
        .put(route)
        .send({
          models: { unclassified: 'azureOpenAI:unclass-only', protected_b: 'azureOpenAI:shared' },
          expectedUpdatedAt: null,
        })
        .expect(200);
      const saved = await getStored();
      novaOptions = { unclassified: [shared], protected_b: [shared] };

      const res = await request(app)
        .put(route)
        .send({
          models: { unclassified: 'azureOpenAI:unclass-only', protected_b: null },
          expectedUpdatedAt: saved.guardrailReviewerModelsUpdatedAt.toISOString(),
        })
        .expect(400);
      expect(res.body).toMatchObject({
        error_code: 'GUARDRAIL_REVIEWER_MODEL_NOT_ELIGIBLE',
        classifications: ['unclassified'],
      });
    });

    it('relays a Nova transport failure as 502 and still clears without Nova', async () => {
      const originalBaseUrl = process.env.NOVA_API_BASE_URL;
      // A closed local port: the request fails before any HTTP status exists.
      process.env.NOVA_API_BASE_URL = 'http://127.0.0.1:9';
      try {
        const read = await request(app).get(route).expect(502);
        expect(read.body.error_code).toBe('NOVA_MODEL_CATALOGUE_UNAVAILABLE');
        expect(read.body.saved.models).toEqual({ unclassified: null, protected_b: null });

        await request(app)
          .put(route)
          .send({
            models: { unclassified: 'azureOpenAI:shared', protected_b: null },
            expectedUpdatedAt: null,
          })
          .expect(502);
        expect(await getStored()).toBeNull();

        await request(app)
          .put(route)
          .send({ models: { unclassified: null, protected_b: null }, expectedUpdatedAt: null })
          .expect(200);
      } finally {
        process.env.NOVA_API_BASE_URL = originalBaseUrl;
      }
    });

    it('rejects a stale version with a bilingual 409 and keeps the newer choice', async () => {
      const models = { unclassified: 'azureOpenAI:shared', protected_b: null };
      const first = await request(app)
        .put(route)
        .send({ models, expectedUpdatedAt: null })
        .expect(200);

      for (const expectedUpdatedAt of [null, '2020-01-01T00:00:00.000Z']) {
        const res = await request(app)
          .put(route)
          .send({ models: { unclassified: null, protected_b: null }, expectedUpdatedAt })
          .expect(409);
        expect(res.body.error_code).toBe('GUARDRAIL_REVIEWER_MODELS_CONFLICT');
        expect(res.body.message).toMatch(/Another administrator .* \/ Un autre administrateur/);
      }
      const stored = await getStored();
      expect(stored.guardrailReviewerModels).toEqual(models);
      expect(stored.guardrailReviewerModelsUpdatedAt.toISOString()).toBe(first.body.updatedAt);
    });

    it('rejects non-administrators for reads and writes without reaching Nova or storage', async () => {
      currentTestUser = testUsers.user;

      await request(app).get(route).expect(403);
      await request(app)
        .put(route)
        .send({ models: { unclassified: null, protected_b: null }, expectedUpdatedAt: null })
        .expect(403);
      expect(forwardedAuthorization).toBeUndefined();
      expect(await getStored()).toBeNull();
    });

    it.each([
      ['an empty body', {}],
      ['a missing version', { models: { unclassified: null, protected_b: null } }],
      ['a missing classification', { models: { unclassified: null }, expectedUpdatedAt: null }],
      [
        'the camel-case Protected B key',
        { models: { unclassified: null, protectedB: null }, expectedUpdatedAt: null },
      ],
      [
        'an empty identifier',
        { models: { unclassified: '', protected_b: null }, expectedUpdatedAt: null },
      ],
      [
        'a numeric identifier',
        { models: { unclassified: 5, protected_b: null }, expectedUpdatedAt: null },
      ],
      [
        'an extra top-level key',
        {
          models: { unclassified: null, protected_b: null },
          expectedUpdatedAt: null,
          updatedBy: 'attacker-chosen-user-id',
        },
      ],
    ])('rejects %s with a bilingual 400 and no write', async (_label, payload) => {
      const res = await request(app).put(route).send(payload).expect(400);

      expect(res.body.error_code).toBe('INVALID_GUARDRAIL_REVIEWER_MODELS');
      expect(res.body.message).toMatch(/Guardrail reviewer models .* \/ Les modèles de révision/);
      expect(await getStored()).toBeNull();
    });
  });

  it('returns usage summary with tiers and over-quota users', async () => {
    const currentMonth = getCurrentMonth();
    await MonthlyUsage.create([
      {
        user: testUsers.user._id,
        month: currentMonth,
        usage: 120,
        customQuota: 100,
        lastResetDate: new Date(),
      },
      {
        user: testUsers.admin._id,
        month: currentMonth,
        usage: 50,
        customQuota: 200,
        lastResetDate: new Date(),
      },
    ]);

    const res = await request(app).get('/api/admin/usage/summary');
    expect(res.status).toBe(200);
    expect(res.body.month).toBe(currentMonth);
    expect(res.body.totals.totalUsage).toBe(170);
    expect(res.body.totals.totalQuota).toBe(300);
    expect(res.body.totals.quotaBreaches).toBe(1);

    const tiersByType = res.body.tiers.reduce((acc, tier) => {
      acc[tier.accountType] = tier;
      return acc;
    }, {});
    expect(tiersByType.Plus.users).toBe(1);
    expect(tiersByType.Plus.usage).toBe(120);
    expect(tiersByType.Plus.quota).toBe(100);
    expect(tiersByType.Pro.users).toBe(1);
    expect(tiersByType.Pro.usage).toBe(50);
    expect(tiersByType.Pro.quota).toBe(200);

    expect(res.body.topUsers[0].email).toBe('user@example.com');
    expect(res.body.overQuota).toHaveLength(1);
    expect(res.body.overQuota[0].email).toBe('user@example.com');
  });
});

it('renders email previews without recording an admin mutation audit event', async () => {
  const { logger } = require('@librechat/data-schemas');
  const info = jest.spyOn(logger, 'info');
  try {
    await request(app)
      .post('/api/admin/email/preview')
      .send({ content: { subject: 'Draft', body: 'Hello' } })
      .expect(200);
    expect(info.mock.calls.filter(([event]) => event === 'audit.admin.changed')).toHaveLength(0);
  } finally {
    info.mockRestore();
  }
});
