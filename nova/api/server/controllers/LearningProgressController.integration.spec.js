const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const LearningProgress = require('~/models/LearningProgress');
const LearningProgressMutation = require('~/models/LearningProgressMutation');
const LearningEvent = require('~/models/LearningEvent');
const {
  getLearningProgress,
  applyLearningProgressOperations,
  resetLearningProgress,
  migrateLearningProgressV1,
  syncLegacyLearningProgress,
} = require('./LearningProgressController');

const USER_A = '507f1f77bcf86cd799439011';
const USER_B = '507f191e810c19729de860ea';

let mongoServer;
let mutationSequence = 0;

const MONGO_START_ATTEMPTS = 3;

const isAddressInUseError = (error) =>
  error?.code === 'EADDRINUSE' ||
  error?.cause?.code === 'EADDRINUSE' ||
  /EADDRINUSE|address already in use/i.test(error?.message ?? '');

const createMongoServer = async () => {
  for (let attempt = 1; attempt <= MONGO_START_ATTEMPTS; attempt++) {
    try {
      return await MongoMemoryServer.create({
        instance: { ip: '127.0.0.1', portGeneration: true },
      });
    } catch (error) {
      if (!isAddressInUseError(error) || attempt === MONGO_START_ATTEMPTS) {
        throw error;
      }
    }
  }
};

const createRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

const call = async (handler, body, userId = USER_A, tenantId = null) => {
  const res = createRes();
  await handler(
    { user: { id: userId, tenantId }, body: { mutationCreatedAt: Date.now(), ...body } },
    res,
  );
  return {
    status: res.status.mock.calls.at(-1)?.[0],
    body: res.json.mock.calls.at(-1)?.[0],
  };
};

const operations = (items, options = {}) =>
  call(applyLearningProgressOperations, {
    generation: options.generation ?? 0,
    mutationId: options.mutationId ?? `mutation-${(mutationSequence += 1)}`,
    mutationCreatedAt: options.mutationCreatedAt ?? Date.now(),
    telemetryRecorded: options.telemetryRecorded,
    operations: items,
    locale: options.locale,
  });

const fetchProgress = async (userId = USER_A) => {
  const res = createRes();
  await getLearningProgress({ user: { id: userId } }, res);
  return res.json.mock.calls.at(-1)?.[0];
};

const completeGettingStarted = async () =>
  operations([
    {
      type: 'checklist_item_set',
      moduleId: 'getting-started',
      itemId: 'classification-boundary',
      completed: true,
    },
    {
      type: 'checklist_item_set',
      moduleId: 'getting-started',
      itemId: 'navigation-basics',
      completed: true,
    },
    {
      type: 'checklist_item_set',
      moduleId: 'getting-started',
      itemId: 'first-prompt-review',
      completed: true,
    },
    {
      type: 'knowledge_check_submitted',
      knowledgeCheckId: 'check-classification-and-mode',
      selectedChoiceIds: ['stop-and-classify'],
    },
  ]);

beforeAll(async () => {
  mongoServer = await createMongoServer();
  await mongoose.connect(mongoServer.getUri());
  await LearningProgressMutation.init();
});

beforeEach(async () => {
  mutationSequence = 0;
  await LearningProgress.deleteMany({});
  await LearningProgressMutation.deleteMany({});
  await LearningEvent.deleteMany({});
});

afterAll(async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  if (mongoServer) {
    await mongoServer.stop();
  }
});

describe('learning progress operation protocol', () => {
  it('rejects mutation tokens outside the bounded idempotency horizon', async () => {
    const expired = await operations([], {
      mutationId: 'expired-token',
      mutationCreatedAt: Date.now() - 8 * 24 * 60 * 60 * 1000,
    });
    expect(expired.status).toBe(400);

    const future = await operations([], {
      mutationId: 'future-token',
      mutationCreatedAt: Date.now() + 10 * 60 * 1000,
    });
    expect(future.status).toBe(400);
  });

  it('applies rollout-backlog progress without duplicating legacy telemetry', async () => {
    const result = await operations([{ type: 'path_started', pathId: 'everyday-nova' }], {
      telemetryRecorded: true,
    });
    expect(result.body.progress.startedPathIds).toContain('everyday-nova');
    await expect(
      LearningEvent.countDocuments({ user: USER_A, eventName: 'path_started' }),
    ).resolves.toBe(0);
  });

  it('returns the zero state before a learner writes progress', async () => {
    const body = await fetchProgress();
    expect(body.progress).toBeNull();
    expect(body.achievements).toMatchObject({ xp: 0, level: 1, badges: [] });
  });

  it('treats pre-v2 aggregate completions as legacy rather than trusted credentials', async () => {
    await LearningProgress.create({
      user: USER_A,
      schemaVersion: 1,
      completedModules: [{ id: 'getting-started', completedAt: new Date() }],
      checklistByModule: [
        {
          id: 'getting-started',
          items: ['classification-boundary', 'navigation-basics', 'first-prompt-review'],
        },
      ],
      knowledgeChecks: [
        {
          id: 'check-classification-and-mode',
          correctAnswers: 1,
          totalQuestions: 1,
          attempts: 99,
          completedAt: new Date(),
        },
      ],
    });
    const body = await fetchProgress();
    expect(body.progress.completedModules[0].source).toBe('legacy_import');
    expect(body.achievements).toMatchObject({ xp: 0, badges: [] });

    const navigation = await operations([
      { type: 'last_visit_set', lastVisit: { kind: 'module', id: 'getting-started' } },
    ]);
    expect(navigation.body.progress.completedModules[0].source).toBe('legacy_import');
    expect(navigation.body.achievements).toMatchObject({ xp: 0, badges: [] });

    const submitted = await operations([
      {
        type: 'knowledge_check_submitted',
        knowledgeCheckId: 'check-classification-and-mode',
        selectedChoiceIds: ['stop-and-classify'],
      },
    ]);
    expect(submitted.body.progress.knowledgeChecks['check-classification-and-mode']).toMatchObject({
      attempts: 1,
      source: 'server_derived',
    });
    expect(submitted.body.progress.completedModules[0].source).toBe('legacy_import');
    expect(submitted.body.achievements.xp).toBe(25);
  });

  it('does not restamp historical completion evidence for the current content version', async () => {
    const completedAt = new Date('2026-07-01T00:00:00.000Z');
    await LearningProgress.create({
      user: USER_A,
      schemaVersion: 2,
      completedModules: [
        {
          id: 'getting-started',
          completedAt,
          contentVersion: '2026.06.30',
          source: 'server_derived',
        },
      ],
      checklistByModule: [
        {
          id: 'getting-started',
          items: ['classification-boundary', 'navigation-basics', 'first-prompt-review'],
        },
      ],
      knowledgeChecks: [
        {
          id: 'check-classification-and-mode',
          correctAnswers: 1,
          totalQuestions: 1,
          attempts: 1,
          completedAt,
          contentVersion: '2026.06.30',
          source: 'server_derived',
        },
      ],
    });

    const result = await operations([
      { type: 'last_visit_set', lastVisit: { kind: 'module', id: 'getting-started' } },
    ]);
    expect(result.body.progress.completedModules[0]).toMatchObject({
      completedAt: completedAt.toISOString(),
      contentVersion: '2026.06.30',
      source: 'server_derived',
    });
    expect(await LearningEvent.countDocuments({ eventName: 'module_completed' })).toBe(0);

    const unsuccessful = await operations([
      {
        type: 'knowledge_check_submitted',
        knowledgeCheckId: 'check-classification-and-mode',
        selectedChoiceIds: ['continue-carefully'],
        moduleId: 'getting-started',
      },
    ]);
    expect(unsuccessful.body.progress.completedModules).toHaveLength(1);
    expect(unsuccessful.body.achievements.xp).toBe(75);
    await expect(
      LearningProgress.findOne({ user: USER_A }).then((doc) => doc.knowledgeChecks.length),
    ).resolves.toBe(2);

    const recertified = await operations([
      {
        type: 'checklist_item_set',
        moduleId: 'getting-started',
        itemId: 'classification-boundary',
        completed: true,
      },
      {
        type: 'checklist_item_set',
        moduleId: 'getting-started',
        itemId: 'navigation-basics',
        completed: true,
      },
      {
        type: 'checklist_item_set',
        moduleId: 'getting-started',
        itemId: 'first-prompt-review',
        completed: true,
      },
      {
        type: 'knowledge_check_submitted',
        knowledgeCheckId: 'check-classification-and-mode',
        selectedChoiceIds: ['stop-and-classify'],
        moduleId: 'getting-started',
      },
    ]);
    expect(recertified.body.achievements.xp).toBe(75);
    expect(recertified.body.progress.completedModules).toEqual([
      expect.objectContaining({ contentVersion: '2026.06.30' }),
      expect.objectContaining({ contentVersion: '2026.07.31' }),
    ]);
    expect(await LearningEvent.countDocuments({ eventName: 'module_completed' })).toBe(1);
  });

  it('rejects aggregate completion claims and fabricated content ids', async () => {
    const aggregate = await operations([{ type: 'module_completed', moduleId: 'getting-started' }]);
    expect(aggregate.status).toBe(400);

    const fabricated = await operations([
      {
        type: 'checklist_item_set',
        moduleId: 'getting-started',
        itemId: 'fabricated-item',
        completed: true,
      },
    ]);
    expect(fabricated.status).toBe(400);
    expect((await fetchProgress()).progress).toBeNull();
  });

  it('rejects inherited manifest properties as fabricated identifiers', async () => {
    const path = await operations([{ type: 'path_started', pathId: 'constructor' }]);
    expect(path.status).toBe(400);

    const lab = await operations([{ type: 'lab_started', labId: 'toString' }]);
    expect(lab.status).toBe(400);

    const check = await operations([
      {
        type: 'knowledge_check_submitted',
        knowledgeCheckId: '__proto__',
        selectedChoiceIds: ['fabricated'],
      },
    ]);
    expect(check.status).toBe(400);

    const checklist = await operations([
      {
        type: 'checklist_item_set',
        moduleId: 'constructor',
        itemId: 'toString',
        completed: true,
      },
    ]);
    expect(checklist.status).toBe(400);

    const preferences = await operations([
      {
        type: 'preferences_set',
        preferences: { role: null, confidence: null, goalPathId: 'constructor' },
      },
    ]);
    expect(preferences.status).toBe(400);
    expect((await fetchProgress()).progress).toBeNull();
  });

  it('drops inherited identifiers from legacy migration data', async () => {
    const migrated = await call(migrateLearningProgressV1, {
      generation: 0,
      mutationId: 'hostile-legacy-migration',
      startedPathIds: ['constructor'],
      startedLabIds: ['toString'],
      checklistByModule: { constructor: ['toString'] },
      preferences: { role: null, confidence: null, goalPathId: 'constructor' },
      lastVisit: { kind: 'path', id: 'constructor' },
    });

    expect(migrated.status).toBe(200);
    expect(migrated.body.progress).toMatchObject({
      startedPathIds: [],
      startedLabIds: [],
      checklistByModule: {},
      preferences: null,
      lastVisit: null,
    });
  });

  it('validates resume destinations against their declared content kind', async () => {
    const unknown = await operations([
      { type: 'last_visit_set', lastVisit: { kind: 'module', id: 'fabricated-module' } },
    ]);
    expect(unknown.status).toBe(400);

    const mismatched = await operations([
      { type: 'last_visit_set', lastVisit: { kind: 'lab', id: 'getting-started' } },
    ]);
    expect(mismatched.status).toBe(400);

    const unexpectedId = await operations([
      { type: 'last_visit_set', lastVisit: { kind: 'home', id: 'getting-started' } },
    ]);
    expect(unexpectedId.status).toBe(400);
    expect((await fetchProgress()).progress).toBeNull();
  });

  it('scores submitted choice ids and derives module completion on the server', async () => {
    const incorrect = await operations([
      {
        type: 'knowledge_check_submitted',
        knowledgeCheckId: 'check-classification-and-mode',
        selectedChoiceIds: ['continue-carefully'],
        moduleId: 'getting-started',
      },
    ]);
    expect(incorrect.body.progress.knowledgeChecks['check-classification-and-mode']).toMatchObject({
      correctAnswers: 0,
      totalQuestions: 1,
      attempts: 1,
      source: 'server_derived',
    });
    await expect(
      LearningEvent.findOne({ eventName: 'knowledge_check_result' }).lean(),
    ).resolves.toMatchObject({ moduleId: 'getting-started', labId: null });

    const completed = await completeGettingStarted();
    expect(completed.body.progress.completedModules).toEqual([
      expect.objectContaining({ id: 'getting-started', source: 'server_derived' }),
    ]);
    expect(completed.body.progress.knowledgeChecks['check-classification-and-mode']).toMatchObject({
      correctAnswers: 1,
      attempts: 2,
      firstCorrectAttempt: 2,
    });
    expect(completed.body.achievements.xp).toBeGreaterThan(0);

    const laterIncorrect = await operations([
      {
        type: 'knowledge_check_submitted',
        knowledgeCheckId: 'check-classification-and-mode',
        selectedChoiceIds: ['continue-carefully'],
      },
    ]);
    expect(
      laterIncorrect.body.progress.knowledgeChecks['check-classification-and-mode'],
    ).toMatchObject({
      correctAnswers: 1,
      attempts: 3,
      firstCorrectAttempt: 2,
    });
    expect(laterIncorrect.body.achievements.xp).toBe(completed.body.achievements.xp);
  });

  it('preserves first-attempt mastery and telemetry after a later incorrect retry', async () => {
    const correct = await operations([
      {
        type: 'knowledge_check_submitted',
        knowledgeCheckId: 'check-classification-and-mode',
        selectedChoiceIds: ['stop-and-classify'],
      },
    ]);
    expect(correct.body.progress.knowledgeChecks['check-classification-and-mode']).toMatchObject({
      correctAnswers: 1,
      attempts: 1,
      firstCorrectAttempt: 1,
    });

    const laterIncorrect = await operations([
      {
        type: 'knowledge_check_submitted',
        knowledgeCheckId: 'check-classification-and-mode',
        selectedChoiceIds: ['continue-carefully'],
      },
    ]);
    expect(
      laterIncorrect.body.progress.knowledgeChecks['check-classification-and-mode'],
    ).toMatchObject({
      correctAnswers: 1,
      attempts: 2,
      firstCorrectAttempt: 1,
    });
    expect(laterIncorrect.body.achievements.xp).toBe(correct.body.achievements.xp);

    const events = await LearningEvent.find({ eventName: 'knowledge_check_result' })
      .sort({ createdAt: 1 })
      .lean();
    expect(events.map(({ result }) => result)).toEqual(['correct', 'incorrect']);
  });

  it('derives lab and path completion from canonical requirements', async () => {
    await completeGettingStarted();
    const completed = await operations([
      { type: 'lab_started', labId: 'choose-the-right-nova' },
      {
        type: 'lab_step_set',
        labId: 'choose-the-right-nova',
        stepId: 'select-scenario',
        completed: true,
      },
      {
        type: 'lab_step_set',
        labId: 'choose-the-right-nova',
        stepId: 'choose-workflow',
        completed: true,
      },
      {
        type: 'lab_step_set',
        labId: 'choose-the-right-nova',
        stepId: 'review-choice',
        completed: true,
      },
    ]);

    expect(completed.body.progress.completedLabs).toEqual([
      expect.objectContaining({ id: 'choose-the-right-nova', source: 'server_derived' }),
    ]);
    expect(completed.body.progress.completedPaths).toEqual([
      expect.objectContaining({
        id: 'first-15-minutes',
        contentVersion: '2026.07.31',
        source: 'server_derived',
      }),
    ]);
  });

  it('applies a retried mutation exactly once', async () => {
    const mutationId = 'idempotent-start';
    const first = await operations([{ type: 'path_started', pathId: 'everyday-nova' }], {
      mutationId,
    });
    const replay = await operations([{ type: 'path_started', pathId: 'everyday-nova' }], {
      mutationId,
    });
    expect(replay.status).toBe(200);
    expect(replay.body.progress.revision).toBe(first.body.progress.revision);
    expect(await LearningEvent.countDocuments({ eventName: 'path_started' })).toBe(1);
  });

  it('deduplicates delayed operation retries beyond the former rolling window', async () => {
    const mutationId = 'durable-knowledge-check';
    await operations(
      [
        {
          type: 'knowledge_check_submitted',
          knowledgeCheckId: 'check-classification-and-mode',
          selectedChoiceIds: ['continue-carefully'],
        },
      ],
      { mutationId },
    );
    await LearningProgress.updateOne(
      { user: USER_A },
      {
        $set: {
          appliedMutationIds: [
            mutationId,
            ...Array.from({ length: 199 }, (_, index) => `later-write-${index}`),
          ],
        },
      },
    );
    const archiveTrigger = await operations(
      [{ type: 'path_started', pathId: 'first-15-minutes' }],
      { mutationId: 'archive-trigger' },
    );
    expect(await LearningProgressMutation.exists({ user: USER_A, mutationId })).not.toBeNull();

    const replay = await operations(
      [
        {
          type: 'knowledge_check_submitted',
          knowledgeCheckId: 'check-classification-and-mode',
          selectedChoiceIds: ['continue-carefully'],
        },
      ],
      { mutationId },
    );
    expect(replay.status).toBe(200);
    expect(replay.body.progress.revision).toBe(archiveTrigger.body.progress.revision);
    expect(replay.body.progress.knowledgeChecks['check-classification-and-mode'].attempts).toBe(1);
    expect(await LearningEvent.countDocuments({ eventName: 'knowledge_check_result' })).toBe(1);
  });

  it('merges concurrent operations from two devices without dropping either edit', async () => {
    const [first, second] = await Promise.all([
      operations(
        [
          {
            type: 'checklist_item_set',
            moduleId: 'getting-started',
            itemId: 'classification-boundary',
            completed: true,
          },
        ],
        { mutationId: 'device-a' },
      ),
      operations(
        [
          {
            type: 'checklist_item_set',
            moduleId: 'getting-started',
            itemId: 'navigation-basics',
            completed: true,
          },
        ],
        { mutationId: 'device-b' },
      ),
    ]);
    expect([first.status, second.status]).toEqual([200, 200]);
    expect((await fetchProgress()).progress.checklistByModule['getting-started'].sort()).toEqual([
      'classification-boundary',
      'navigation-basics',
    ]);
  });

  it('increments generation on reset and rejects stale-device resurrection', async () => {
    await operations([{ type: 'path_started', pathId: 'everyday-nova' }]);
    const reset = await call(resetLearningProgress, {
      generation: 0,
      mutationId: 'reset-one',
    });
    expect(reset.body.progress.generation).toBe(1);
    expect(reset.body.progress.startedPathIds).toEqual([]);

    const stale = await operations([{ type: 'path_started', pathId: 'everyday-nova' }], {
      generation: 0,
      mutationId: 'stale-device',
    });
    expect(stale.status).toBe(409);
    expect(stale.body.progress.startedPathIds).toEqual([]);

    const replay = await call(resetLearningProgress, {
      generation: 0,
      mutationId: 'reset-one',
    });
    expect(replay.status).toBe(200);
    expect(replay.body.progress.generation).toBe(1);
  });

  it('keeps earlier reset tokens idempotent after later resets', async () => {
    await operations([{ type: 'path_started', pathId: 'everyday-nova' }]);
    const first = await call(resetLearningProgress, {
      generation: 0,
      mutationId: 'reset-a',
    });
    expect(first.body.progress.generation).toBe(1);

    const second = await call(resetLearningProgress, {
      generation: 1,
      mutationId: 'reset-b',
    });
    expect(second.body.progress.generation).toBe(2);
    await operations([{ type: 'path_started', pathId: 'first-15-minutes' }], {
      generation: 2,
      mutationId: 'after-reset-b',
    });

    const delayedReplay = await call(resetLearningProgress, {
      generation: 0,
      mutationId: 'reset-a',
    });
    expect(delayedReplay.status).toBe(200);
    expect(delayedReplay.body.progress.generation).toBe(2);
    expect(delayedReplay.body.progress.startedPathIds).toEqual(['first-15-minutes']);
  });

  it('keeps reset tokens idempotent after the rolling operation window advances', async () => {
    await operations([{ type: 'path_started', pathId: 'everyday-nova' }]);
    const reset = await call(resetLearningProgress, {
      generation: 0,
      mutationId: 'durable-reset',
    });
    expect(reset.body.progress.generation).toBe(1);

    await operations([{ type: 'path_started', pathId: 'first-15-minutes' }], {
      generation: 1,
      mutationId: 'post-reset-progress',
    });
    await LearningProgress.updateOne(
      { user: USER_A },
      {
        $set: {
          appliedMutationIds: Array.from({ length: 200 }, (_, index) => `later-write-${index}`),
        },
      },
    );

    const delayedReplay = await call(resetLearningProgress, {
      generation: 0,
      mutationId: 'durable-reset',
    });
    expect(delayedReplay.status).toBe(200);
    expect(delayedReplay.body.progress.generation).toBe(1);
    expect(delayedReplay.body.progress.startedPathIds).toEqual(['first-15-minutes']);
  });

  it('persists the resume destination with path and lab start operations', async () => {
    const path = await operations([{ type: 'path_started', pathId: 'first-15-minutes' }]);
    expect(path.body.progress.lastVisit).toEqual({ kind: 'path', id: 'first-15-minutes' });

    const lab = await operations([{ type: 'lab_started', labId: 'choose-the-right-nova' }]);
    expect(lab.body.progress.lastVisit).toEqual({ kind: 'lab', id: 'choose-the-right-nova' });
  });

  it('counts ordinary navigation as learning activity without a false resume event', async () => {
    const firstVisit = await operations([
      { type: 'last_visit_set', lastVisit: { kind: 'module', id: 'getting-started' } },
    ]);
    expect(firstVisit.body.progress.lastActivityAt).not.toBeNull();
    expect(firstVisit.body.progress.activityWeeks).toHaveLength(1);

    await operations([
      { type: 'last_visit_set', lastVisit: { kind: 'module', id: 'getting-started' } },
    ]);
    expect(await LearningEvent.countDocuments({ eventName: 'progress_resumed' })).toBe(0);
  });

  it('records a return visit as resumed activity after the inactivity gap', async () => {
    await operations([{ type: 'path_started', pathId: 'first-15-minutes' }]);
    const previousActivityAt = new Date(Date.now() - 8 * 24 * 60 * 60 * 1000);
    await LearningProgress.updateOne(
      { user: USER_A },
      { $set: { lastActivityAt: previousActivityAt, activityWeeks: [] } },
    );
    await LearningEvent.deleteMany({ user: USER_A });

    const resumed = await operations([
      { type: 'last_visit_set', lastVisit: { kind: 'module', id: 'getting-started' } },
    ]);
    expect(new Date(resumed.body.progress.lastActivityAt).getTime()).toBeGreaterThan(
      previousActivityAt.getTime(),
    );
    expect(resumed.body.progress.activityWeeks).toHaveLength(1);
    expect(await LearningEvent.countDocuments({ eventName: 'progress_resumed' })).toBe(1);
  });

  it('migrates raw v1 evidence once without trusting completions or scores', async () => {
    await operations([{ type: 'path_started', pathId: 'everyday-nova' }]);
    const migrated = await call(migrateLearningProgressV1, {
      generation: 0,
      mutationId: 'migration-one',
      completedModuleIds: ['getting-started'],
      knowledgeChecks: {
        'check-classification-and-mode': { correctAnswers: 1, totalQuestions: 1 },
      },
      checklistByModule: {
        'getting-started': [
          'item-1',
          'I know where to find the chat, prompt library, and file upload features.',
          'fabricated-item',
        ],
      },
      labStepsByLab: {
        'choose-the-right-nova': [
          'step-1',
          'Choisissez la classification, Conversation ou Travail, et la capacité requise.',
        ],
      },
      preferences: { role: 'analyst', confidence: null, goalPathId: null },
    });
    expect(migrated.body.progress.checklistByModule['getting-started']).toEqual([
      'classification-boundary',
      'navigation-basics',
    ]);
    expect(migrated.body.progress.labStepsByLab['choose-the-right-nova']).toEqual([
      'select-scenario',
      'choose-workflow',
    ]);
    expect(migrated.body.progress.completedModules).toEqual([]);
    expect(migrated.body.progress.knowledgeChecks).toEqual({});
    expect(migrated.body.progress.legacyMigrationCompleted).toBe(true);

    const ignoredReplay = await call(migrateLearningProgressV1, {
      generation: 0,
      mutationId: 'migration-two',
      checklistByModule: { 'getting-started': ['navigation-basics'] },
    });
    expect(ignoredReplay.body.progress.checklistByModule['getting-started']).toEqual([
      'classification-boundary',
      'navigation-basics',
    ]);
  });

  it('keeps users isolated and persists tenant context', async () => {
    await operations([{ type: 'path_started', pathId: 'everyday-nova' }]);
    await call(
      applyLearningProgressOperations,
      {
        generation: 0,
        mutationId: 'user-b-start',
        operations: [{ type: 'path_started', pathId: 'first-15-minutes' }],
      },
      USER_B,
      'tenant-b',
    );
    expect((await fetchProgress(USER_A)).progress.startedPathIds).toEqual(['everyday-nova']);
    expect((await fetchProgress(USER_B)).progress.startedPathIds).toEqual(['first-15-minutes']);
    expect((await LearningProgress.findOne({ user: USER_B }).lean()).tenantId).toBe('tenant-b');
  });

  it('bridges already-loaded v1 clients without trusting aggregate credentials', async () => {
    const synced = await call(syncLegacyLearningProgress, {
      startedPathIds: ['everyday-nova'],
      completedModuleIds: ['getting-started'],
      knowledgeChecks: {
        'check-classification-and-mode': { correctAnswers: 1, totalQuestions: 1 },
      },
      checklistByModule: { 'getting-started': ['item-1'] },
      labStepsByLab: { 'choose-the-right-nova': ['step-1'] },
    });
    expect(synced.status).toBe(200);
    expect(synced.body.progress.startedPathIds).toEqual(['everyday-nova']);
    expect(synced.body.progress.checklistByModule['getting-started']).toEqual([
      'classification-boundary',
    ]);
    expect(synced.body.progress.labStepsByLab['choose-the-right-nova']).toEqual([
      'select-scenario',
    ]);
    expect(synced.body.progress.completedModules).toEqual([]);
    expect(synced.body.progress.knowledgeChecks).toEqual({});
    expect(synced.body.achievements.xp).toBe(0);

    const unchecked = await call(syncLegacyLearningProgress, {
      checklistByModule: { 'getting-started': [] },
      labStepsByLab: { 'choose-the-right-nova': [] },
    });
    expect(unchecked.status).toBe(200);
    expect(unchecked.body.progress.checklistByModule['getting-started']).toEqual([]);
    expect(unchecked.body.progress.labStepsByLab['choose-the-right-nova']).toEqual([]);

    const reset = await call(syncLegacyLearningProgress, { reset: true });
    expect(reset.body.progress.generation).toBe(1);
    const stale = await call(syncLegacyLearningProgress, {
      checklistByModule: { 'getting-started': ['item-1'] },
    });
    expect(stale.status).toBe(409);
    expect(stale.body.progress.checklistByModule).toEqual({});
  });

  it('rejects stale legacy snapshots after v2 mutations begin', async () => {
    const legacy = await call(syncLegacyLearningProgress, {
      checklistByModule: { 'getting-started': ['item-1'] },
    });
    expect(legacy.status).toBe(200);

    await operations([
      {
        type: 'checklist_item_set',
        moduleId: 'getting-started',
        itemId: 'navigation-basics',
        completed: true,
      },
    ]);
    const stale = await call(syncLegacyLearningProgress, {
      checklistByModule: { 'getting-started': ['item-1'] },
    });
    expect(stale.status).toBe(409);
    expect(stale.body.progress.checklistByModule['getting-started']).toEqual([
      'classification-boundary',
      'navigation-basics',
    ]);
  });
});
