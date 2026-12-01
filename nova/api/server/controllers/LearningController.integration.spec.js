const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const LearningEvent = require('~/models/LearningEvent');
const {
  ensureLearningEventRetentionIndex,
} = require('~/server/services/LearningEventRetentionService');
const {
  LEARNING_EVENT_RETENTION_INDEX_NAME,
  learningEventRetentionSeconds,
} = require('~/models/learningEventRetention');
const { recordLearningEvent, getAdminLearningSummary } = require('./LearningController');

const CLIENT_ALLOWED_EVENT_NAMES = new Set([
  'hub_opened',
  'module_opened',
  'template_copied',
  'template_tried',
  'resource_opened',
  'faq_result_opened',
  'contextual_help_navigation',
]);

const USER_A = '507f1f77bcf86cd799439011';
const USER_B = '507f191e810c19729de860ea';
const USER_C = '507f1f77bcf86cd799439012';
const USER_D = '507f1f77bcf86cd799439013';
const USER_E = '507f1f77bcf86cd799439014';
const USER_F = '507f1f77bcf86cd799439015';
const USER_G = '507f1f77bcf86cd799439016';
const USER_H = '507f1f77bcf86cd799439017';
const USER_I = '507f1f77bcf86cd799439018';

let mongoServer;

const createRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

/**
 * Client-allowed events go through the real controller (exercising its
 * sanitization); lifecycle events (path/lab/module completions, knowledge
 * checks) are server-derived and can no longer be written through
 * recordLearningEvent, so they seed the collection directly.
 */
const record = async ({ userId, tenantId, eventName, ...fields }) => {
  if (CLIENT_ALLOWED_EVENT_NAMES.has(eventName)) {
    const res = createRes();
    await recordLearningEvent(
      { user: { id: userId, tenantId }, body: { eventName, ...fields } },
      res,
    );
    expect(res.status).toHaveBeenCalledWith(201);
    return;
  }

  await LearningEvent.create({
    user: userId,
    tenantId: tenantId ?? null,
    eventName,
    source: fields.source ?? 'learning_hub',
    ...fields,
  });
};

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create({
    instance: { ip: '127.0.0.1' },
  });
  await mongoose.connect(mongoServer.getUri());
});

beforeEach(async () => {
  await LearningEvent.deleteMany({});
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

describe('LearningEvent retention with MongoDB', () => {
  it('creates and updates the database TTL index to the configured retention period', async () => {
    await ensureLearningEventRetentionIndex();
    await LearningEvent.db.db.command({
      collMod: LearningEvent.collection.collectionName,
      index: {
        name: LEARNING_EVENT_RETENTION_INDEX_NAME,
        expireAfterSeconds: learningEventRetentionSeconds + 1,
      },
    });

    await ensureLearningEventRetentionIndex();

    const indexes = await LearningEvent.collection.indexes();
    const retentionIndex = indexes.find(
      (index) => index.name === LEARNING_EVENT_RETENTION_INDEX_NAME,
    );
    expect(retentionIndex).toMatchObject({
      key: { createdAt: 1 },
      expireAfterSeconds: learningEventRetentionSeconds,
    });
  });
});

describe('LearningController outcome telemetry with MongoDB', () => {
  it('stores only approved non-content metadata', async () => {
    await record({
      userId: USER_A,
      tenantId: 'tenant-a',
      eventName: 'resource_opened',
      metadata: {
        resourceId: 'responsible-ai-guide',
        href: 'https://example.test/guide?private=search#result',
        prompt: 'Sensitive user content',
        answer: 'Sensitive model content',
      },
    });

    const event = await LearningEvent.findOne({}).lean();
    expect(event.metadata).toMatchObject({
      resourceId: 'responsible-ai-guide',
      href: 'https://example.test/guide',
    });
    expect(event.metadata).not.toHaveProperty('prompt');
    expect(event.metadata).not.toHaveProperty('answer');
    expect(event.tenantId).toBe('tenant-a');
  });

  it('calculates tenant-scoped path, lab, knowledge, progress, and help outcomes', async () => {
    const events = [
      { userId: USER_A, eventName: 'path_started', pathId: 'first-15-minutes' },
      { userId: USER_A, eventName: 'path_completed', pathId: 'first-15-minutes' },
      { userId: USER_A, eventName: 'lab_started', labId: 'choose-the-right-nova' },
      { userId: USER_A, eventName: 'lab_completed', labId: 'choose-the-right-nova' },
      {
        userId: USER_A,
        eventName: 'knowledge_check_result',
        knowledgeCheckId: 'check-classification-and-mode',
        result: 'correct',
      },
      { userId: USER_A, eventName: 'faq_result_opened', helpId: 'cp-1', source: 'faq' },
      { userId: USER_B, eventName: 'path_started', pathId: 'first-15-minutes' },
      { userId: USER_B, eventName: 'lab_started', labId: 'choose-the-right-nova' },
      {
        userId: USER_B,
        eventName: 'knowledge_check_result',
        knowledgeCheckId: 'check-classification-and-mode',
        result: 'incorrect',
      },
      { userId: USER_B, eventName: 'progress_resumed', pathId: 'first-15-minutes' },
      {
        userId: USER_B,
        eventName: 'contextual_help_navigation',
        helpId: 'cp-1',
        source: 'contextual_help',
      },
    ];

    for (const event of events) {
      await record({ ...event, tenantId: 'tenant-a' });
    }

    for (const userId of [USER_C, USER_D, USER_E]) {
      await record({ userId, tenantId: 'tenant-a', eventName: 'hub_opened' });
    }

    await record({
      userId: USER_F,
      tenantId: 'tenant-b',
      eventName: 'path_started',
      pathId: 'first-15-minutes',
    });
    await record({
      userId: USER_F,
      tenantId: 'tenant-b',
      eventName: 'path_completed',
      pathId: 'first-15-minutes',
    });

    const res = createRes();
    await getAdminLearningSummary(
      {
        user: { tenantId: 'tenant-a' },
        query: { days: '30' },
      },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    const summary = res.json.mock.calls[0][0];
    expect(summary.privacy).toEqual({
      suppressed: true,
      minimumCohortSize: 5,
      hasSuppressedBreakdowns: true,
      suppressedOutcomeFamilies: [
        'paths',
        'modules',
        'labs',
        'knowledgeChecks',
        'progress',
        'help',
      ],
      totalEventsSuppressed: true,
    });
    expect(summary.totals).toEqual({ events: 0, uniqueUsers: 0 });
    expect(summary.outcomes).toEqual({
      paths: { started: 0, completed: 0 },
      modules: { completed: 0 },
      labs: { started: 0, completed: 0 },
      knowledgeChecks: { attempts: 0, correct: 0, incorrect: 0, accuracyRate: 0 },
      progress: { resumed: 0, reset: 0 },
      help: { faqResultsOpened: 0, contextualNavigations: 0 },
    });
    expect(summary.funnels).toEqual({ paths: [], labs: [] });
    expect(summary.byKnowledgeCheck).toEqual([]);
    expect(summary.byHelp).toEqual([]);
  });

  it('does not let another tenant raise a small cohort above the privacy threshold', async () => {
    for (const userId of [USER_A, USER_B, USER_C, USER_D]) {
      await record({
        userId,
        tenantId: 'tenant-a',
        eventName: 'module_completed',
        moduleId: 'getting-started',
      });
    }
    for (const userId of [USER_E, USER_F, USER_G, USER_H, USER_I]) {
      await record({ userId, tenantId: 'tenant-b', eventName: 'hub_opened' });
    }

    const res = createRes();
    await getAdminLearningSummary(
      {
        user: { tenantId: 'tenant-a' },
        query: { days: '30' },
      },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        privacy: {
          suppressed: true,
          minimumCohortSize: 5,
          hasSuppressedBreakdowns: true,
          suppressedOutcomeFamilies: [
            'paths',
            'modules',
            'labs',
            'knowledgeChecks',
            'progress',
            'help',
          ],
          totalEventsSuppressed: true,
        },
        totals: { events: 0, uniqueUsers: 0 },
        byEvent: [],
        byModule: [],
        daily: [],
        funnels: { paths: [], labs: [] },
      }),
    );
  });

  it('suppresses one-person outcome subcells within a five-person cohort', async () => {
    const users = [USER_A, USER_B, USER_C, USER_D, USER_E];
    for (const [index, userId] of users.entries()) {
      await record({
        userId,
        tenantId: 'tenant-a',
        eventName: 'path_started',
        pathId: 'responsible-public-service-ai',
      });
      await record({
        userId,
        tenantId: 'tenant-a',
        eventName: 'knowledge_check_result',
        knowledgeCheckId: 'check-human-review',
        result: index === 0 ? 'correct' : 'incorrect',
      });
    }
    await record({
      userId: USER_A,
      tenantId: 'tenant-a',
      eventName: 'path_completed',
      pathId: 'responsible-public-service-ai',
    });

    const res = createRes();
    await getAdminLearningSummary(
      {
        user: { tenantId: 'tenant-a' },
        query: { days: '30' },
      },
      res,
    );

    expect(res.status).toHaveBeenCalledWith(200);
    const summary = res.json.mock.calls[0][0];
    expect(summary.privacy).toEqual({
      suppressed: true,
      minimumCohortSize: 5,
      hasSuppressedBreakdowns: true,
      suppressedOutcomeFamilies: [
        'paths',
        'modules',
        'labs',
        'knowledgeChecks',
        'progress',
        'help',
      ],
      totalEventsSuppressed: true,
    });
    expect(summary.totals).toEqual({ events: 0, uniqueUsers: 0 });
    expect(summary.outcomes.paths).toEqual({ started: 0, completed: 0 });
    expect(summary.outcomes.knowledgeChecks).toEqual({
      attempts: 0,
      correct: 0,
      incorrect: 0,
      accuracyRate: 0,
    });
    expect(summary.byKnowledgeCheck).toEqual([]);
    expect(summary.bySource).toEqual([]);
    expect(summary.daily).toEqual([]);
    expect(summary.funnels.paths).toEqual([]);
  });

  it('prevents cross-source subtraction from revealing a one-person cohort', async () => {
    for (const userId of [USER_A, USER_B, USER_C, USER_D, USER_E]) {
      await record({
        userId,
        tenantId: 'tenant-a',
        eventName: 'hub_opened',
        source: 'learning_hub',
      });
    }
    await record({
      userId: USER_F,
      tenantId: 'tenant-a',
      eventName: 'faq_result_opened',
      helpId: 'cp-2',
      source: 'faq',
    });

    const querySummary = async (source) => {
      const res = createRes();
      await getAdminLearningSummary(
        {
          user: { tenantId: 'tenant-a' },
          query: { days: '30', ...(source ? { source } : {}) },
        },
        res,
      );
      expect(res.status).toHaveBeenCalledWith(200);
      return res.json.mock.calls[0][0];
    };

    const [allSources, learningHub, faq] = await Promise.all([
      querySummary(),
      querySummary('learning_hub'),
      querySummary('faq'),
    ]);

    expect(allSources.privacy.suppressed).toBe(true);
    expect(allSources.totals).toEqual({ events: 0, uniqueUsers: 0 });
    expect(learningHub.privacy.suppressed).toBe(false);
    expect(learningHub.totals).toEqual({ events: 5, uniqueUsers: 5 });
    expect(faq.privacy.suppressed).toBe(true);
    expect(faq.totals).toEqual({ events: 0, uniqueUsers: 0 });
  });

  it('limits a tenantless administrator to explicitly tenantless events', async () => {
    for (const userId of [USER_A, USER_B, USER_C, USER_D, USER_E]) {
      await record({ userId, eventName: 'hub_opened' });
    }
    await record({
      userId: USER_F,
      tenantId: 'tenant-a',
      eventName: 'module_completed',
      moduleId: 'getting-started',
    });

    const res = createRes();
    await getAdminLearningSummary({ user: {}, query: { days: '30' } }, res);

    expect(res.status).toHaveBeenCalledWith(200);
    const summary = res.json.mock.calls[0][0];
    expect(summary.privacy).toEqual({
      suppressed: false,
      minimumCohortSize: 5,
      hasSuppressedBreakdowns: false,
      suppressedOutcomeFamilies: [],
      totalEventsSuppressed: false,
    });
    expect(summary.totals).toEqual({ events: 5, uniqueUsers: 5 });
    expect(summary.byEvent).toEqual([{ key: 'hub_opened', count: 5 }]);
    expect(summary.byModule).toEqual([]);
  });
});
