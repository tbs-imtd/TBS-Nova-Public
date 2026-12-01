import type { TLearningProgress, TUser } from 'librechat-data-provider';
import {
  appendLearningProgressOperation,
  canFlushLearningProgress,
  canBisectLearningProgressBatch,
  createMutationId,
  getLegacyChecklistItemProgressKey,
  getLegacyLabStepProgressKey,
  getLearningProgressReconciliationRetryDelay,
  getLearningProgressOperationRetryDelay,
  getLearningProgressStorageKey,
  hasCompletedLearningItem,
  isEmptyLearningProgress,
  isLearningProgressRequestActive,
  isPermanentLearningProgressError,
  appendSyncTask,
  chunkLearningProgressOperations,
  localProgressToMigrationPayload,
  parseLearningProgress,
  parsePendingLearningProgressReset,
  planProgressReconciliation,
  replayProgressUpdaters,
  refreshLearningProgressMutation,
  shouldQueueLearningProgressOperation,
  removeLearningProgressBatch,
  serverProgressToLocal,
} from '../useLearningProgress';

const emptyLocalProgress = parseLearningProgress(null);

const serverProgressFixture: TLearningProgress = {
  schemaVersion: 2,
  generation: 0,
  revision: 1,
  legacyMigrationCompleted: true,
  startedPathIds: ['first-15-minutes'],
  startedLabIds: ['prompt-lab'],
  completedModules: [
    {
      id: 'getting-started',
      completedAt: '2026-08-01T10:00:00.000Z',
      contentVersion: '2026.07.31',
      source: 'server_derived',
    },
  ],
  completedLabs: [],
  completedPaths: [],
  checklistByModule: { 'getting-started': ['step-one'] },
  labStepsByLab: {},
  knowledgeChecks: {
    'check-one': {
      correctAnswers: 1,
      totalQuestions: 1,
      attempts: 2,
      completedAt: '2026-08-01T10:05:00.000Z',
      source: 'server_derived',
    },
  },
  preferences: { role: 'analyst', confidence: 'beginner', goalPathId: null },
  lastVisit: { kind: 'module', id: 'getting-started' },
  lastActivityAt: '2026-08-01T10:05:00.000Z',
  activityWeeks: ['2026-W31'],
  updatedAt: '2026-08-01T10:05:00.000Z',
};

describe('learning progress storage', () => {
  it('uses a user-scoped storage key', () => {
    expect(getLearningProgressStorageKey({ id: 'user@example.com' } as TUser)).toBe(
      'nova:learning-progress:v1:user%40example.com',
    );
  });

  it('normalizes persisted progress and removes duplicate identifiers', () => {
    expect(
      parseLearningProgress(
        JSON.stringify({
          version: 1,
          startedPathIds: ['first-15-minutes', 'first-15-minutes'],
          startedLabIds: ['prompt-lab', 'prompt-lab'],
          completedPathIds: ['first-15-minutes', 'first-15-minutes'],
          completedModuleIds: ['getting-started'],
          completedLabIds: [],
          checklistByModule: { 'getting-started': ['Review the output'] },
          labStepsByLab: { 'prompt-lab': ['Add a target audience'] },
          knowledgeChecks: {},
        }),
      ),
    ).toEqual({
      version: 1,
      startedPathIds: ['first-15-minutes'],
      startedLabIds: ['prompt-lab'],
      completedPathIds: ['first-15-minutes'],
      completedModuleIds: ['getting-started'],
      completedLabIds: [],
      checklistByModule: { 'getting-started': ['Review the output'] },
      labStepsByLab: { 'prompt-lab': ['Add a target audience'] },
      knowledgeChecks: {},
      preferences: undefined,
    });
  });

  it('falls back safely when persisted data is corrupt or from another version', () => {
    const emptyProgress = {
      version: 1,
      startedPathIds: [],
      startedLabIds: [],
      completedPathIds: [],
      completedModuleIds: [],
      completedLabIds: [],
      checklistByModule: {},
      labStepsByLab: {},
      knowledgeChecks: {},
    };

    expect(parseLearningProgress('{not-json')).toEqual(emptyProgress);
    expect(parseLearningProgress(JSON.stringify({ version: 2 }))).toEqual(emptyProgress);
  });

  it('drops malformed nested progress without leaving values that can crash the UI', () => {
    const progress = parseLearningProgress(
      JSON.stringify({
        version: 1,
        checklistByModule: { valid: ['item-1', 'item-1'], invalid: 42 },
        labStepsByLab: { valid: ['step-1'], invalid: { nested: true } },
        knowledgeChecks: {
          valid: { correctAnswers: 1, totalQuestions: 2, completedAt: '2026-07-31' },
          impossible: { correctAnswers: 3, totalQuestions: 2, completedAt: '2026-07-31' },
          malformed: 'correct',
        },
        preferences: { role: 'not-a-role', confidence: 'beginner' },
        lastVisit: { kind: 'not-a-visit', id: 42 },
      }),
    );

    expect(progress.checklistByModule).toEqual({ valid: ['item-1'] });
    expect(progress.labStepsByLab).toEqual({ valid: ['step-1'] });
    expect(progress.knowledgeChecks).toEqual({
      valid: { correctAnswers: 1, totalQuestions: 2, completedAt: '2026-07-31' },
    });
    expect(progress.preferences).toEqual({
      role: undefined,
      confidence: 'beginner',
      goalPathId: undefined,
    });
    expect(progress.lastVisit).toBeUndefined();
  });

  it('uses locale-stable progress keys while recognizing legacy translated text', () => {
    expect(getLegacyChecklistItemProgressKey(0)).toBe('item-1');
    expect(getLegacyLabStepProgressKey(2)).toBe('step-3');
    expect(hasCompletedLearningItem(['review-output'], 'review-output', [])).toBe(true);
    expect(
      hasCompletedLearningItem(['Review the answer'], 'review-output', [
        'item-1',
        'Review the answer',
      ]),
    ).toBe(true);
  });
});

describe('learning progress server sync', () => {
  it('creates mutation IDs when randomUUID is unavailable', () => {
    const mutationId = createMutationId({
      getRandomValues: (values) => {
        values.fill(0xab);
        return values;
      },
    });
    expect(mutationId).toBe('abababab-abab-4bab-abab-abababababab');
  });

  it('reissues only never-attempted mutations before the server idempotency horizon expires', () => {
    const mutation = {
      mutationId: 'old',
      mutationCreatedAt: 1000,
      attempted: false,
      operations: [],
    };
    expect(refreshLearningProgressMutation(mutation, 2000, () => 'new')).toBe(mutation);
    expect(refreshLearningProgressMutation(mutation, 7 * 24 * 60 * 60 * 1000, () => 'new')).toEqual(
      {
        mutationId: 'new',
        mutationCreatedAt: 7 * 24 * 60 * 60 * 1000,
        attempted: false,
        operations: [],
      },
    );
    const attempted = { ...mutation, attempted: true };
    expect(refreshLearningProgressMutation(attempted, 7 * 24 * 60 * 60 * 1000, () => 'new')).toBe(
      attempted,
    );
  });

  it('does not bisect an aged batch whose original request may have committed', () => {
    const batch = {
      mutationId: 'ambiguous',
      mutationCreatedAt: 1000,
      telemetryRecorded: false,
      attempted: true,
      operations: [
        { type: 'path_started' as const, pathId: 'first-15-minutes' },
        { type: 'path_started' as const, pathId: 'everyday-nova' },
      ],
    };
    expect(canBisectLearningProgressBatch(batch, 2000)).toBe(true);
    expect(canBisectLearningProgressBatch(batch, 7 * 24 * 60 * 60 * 1000)).toBe(false);
  });

  it('restores only valid durable reset intents', () => {
    expect(parsePendingLearningProgressReset('{not-json')).toBeNull();
    expect(
      parsePendingLearningProgressReset(JSON.stringify({ mutationId: '', generation: 0 })),
    ).toBeNull();
    expect(
      parsePendingLearningProgressReset(
        JSON.stringify({ mutationId: 'durable-reset', mutationCreatedAt: 1000, generation: 3 }),
      ),
    ).toEqual({
      mutationId: 'durable-reset',
      mutationCreatedAt: 1000,
      telemetryRecorded: false,
      attempted: true,
      generation: 3,
    });
    expect(
      parsePendingLearningProgressReset(
        JSON.stringify({
          mutationId: 'pre-reconciliation-reset',
          mutationCreatedAt: 2000,
          generation: null,
        }),
      ),
    ).toEqual({
      mutationId: 'pre-reconciliation-reset',
      mutationCreatedAt: 2000,
      telemetryRecorded: false,
      attempted: true,
      generation: null,
    });
  });

  it('backs off transient reconciliation retries without stopping future attempts', () => {
    expect(getLearningProgressReconciliationRetryDelay(0)).toBe(1_000);
    expect(getLearningProgressReconciliationRetryDelay(1)).toBe(2_000);
    expect(getLearningProgressReconciliationRetryDelay(20)).toBe(30_000);
  });

  it('backs off transient operation retries at the same bounded cadence', () => {
    expect(getLearningProgressOperationRetryDelay(0)).toBe(1_000);
    expect(getLearningProgressOperationRetryDelay(1)).toBe(2_000);
    expect(getLearningProgressOperationRetryDelay(20)).toBe(30_000);
  });

  it('does not flush an outbox before the active user generation is reconciled', () => {
    expect(canFlushLearningProgress('user-a', null)).toBe(false);
    expect(canFlushLearningProgress('user-a', 'user-b')).toBe(false);
    expect(canFlushLearningProgress('user-a', 'user-a')).toBe(true);
  });

  it('retains authenticated operations for a later synchronization window', () => {
    expect(shouldQueueLearningProgressOperation('user-a')).toBe(true);
    expect(shouldQueueLearningProgressOperation(null)).toBe(false);
  });

  it('persists new operations immediately without mutating an in-flight batch', () => {
    const batches = [
      {
        mutationId: 'in-flight',
        mutationCreatedAt: 1000,
        telemetryRecorded: false,
        attempted: true,
        operations: [{ type: 'path_started' as const, pathId: 'first-15-minutes' }],
      },
    ];
    appendLearningProgressOperation(
      batches,
      { type: 'path_started', pathId: 'everyday-nova' },
      'in-flight',
      'durable-next',
      2000,
      true,
    );
    expect(batches).toEqual([
      {
        mutationId: 'in-flight',
        mutationCreatedAt: 1000,
        telemetryRecorded: false,
        attempted: true,
        operations: [{ type: 'path_started', pathId: 'first-15-minutes' }],
      },
      {
        mutationId: 'durable-next',
        mutationCreatedAt: 2000,
        telemetryRecorded: true,
        attempted: false,
        operations: [{ type: 'path_started', pathId: 'everyday-nova' }],
      },
    ]);
  });

  it('never removes a new batch when an obsolete in-flight batch finishes', () => {
    const batches = [
      {
        mutationId: 'post-reset',
        mutationCreatedAt: 1000,
        telemetryRecorded: false,
        attempted: false,
        operations: [{ type: 'path_started' as const, pathId: 'everyday-nova' }],
      },
    ];
    expect(removeLearningProgressBatch(batches, 'pre-reset')).toBe(false);
    expect(batches.map((batch) => batch.mutationId)).toEqual(['post-reset']);
    expect(removeLearningProgressBatch(batches, 'post-reset')).toBe(true);
    expect(batches).toEqual([]);
  });

  it('chunks queued operations at the server protocol limit', () => {
    const operations = Array.from({ length: 205 }, (_, index) => ({
      type: 'path_started' as const,
      pathId: `path-${index}`,
    }));
    expect(chunkLearningProgressOperations(operations).map((chunk) => chunk.length)).toEqual([
      100, 100, 5,
    ]);
  });

  it('quarantines validation failures without dropping retryable failures', () => {
    expect(isPermanentLearningProgressError({ response: { status: 400 } })).toBe(true);
    expect(isPermanentLearningProgressError({ response: { status: 422 } })).toBe(true);
    expect(isPermanentLearningProgressError({ response: { status: 401 } })).toBe(false);
    expect(isPermanentLearningProgressError({ response: { status: 429 } })).toBe(false);
    expect(isPermanentLearningProgressError({ response: { status: 503 } })).toBe(false);
    expect(isPermanentLearningProgressError(new Error('offline'))).toBe(false);
  });

  it('invalidates queued mutations after account changes or unmount', () => {
    const request = {
      mounted: true,
      activeStorageKey: 'user-a-progress',
      queuedStorageKey: 'user-a-progress',
      activeUserId: 'user-a',
      queuedUserId: 'user-a',
    };
    expect(isLearningProgressRequestActive(request)).toBe(true);
    expect(isLearningProgressRequestActive({ ...request, activeUserId: 'user-b' })).toBe(false);
    expect(
      isLearningProgressRequestActive({ ...request, activeStorageKey: 'user-b-progress' }),
    ).toBe(false);
    expect(isLearningProgressRequestActive({ ...request, mounted: false })).toBe(false);
  });

  it('detects empty progress regardless of visit metadata', () => {
    expect(isEmptyLearningProgress(emptyLocalProgress)).toBe(true);
    expect(
      isEmptyLearningProgress({
        ...emptyLocalProgress,
        lastVisit: { kind: 'home' },
        updatedAt: '2026-08-01T10:00:00.000Z',
      }),
    ).toBe(true);
    expect(
      isEmptyLearningProgress({
        ...emptyLocalProgress,
        completedModuleIds: ['getting-started'],
      }),
    ).toBe(false);
  });

  it('maps the server record onto the local progress shape', () => {
    const local = serverProgressToLocal(serverProgressFixture);

    expect(local).toEqual({
      version: 1,
      startedPathIds: ['first-15-minutes'],
      startedLabIds: ['prompt-lab'],
      completedPathIds: [],
      completedModuleIds: ['getting-started'],
      completedLabIds: [],
      checklistByModule: { 'getting-started': ['step-one'] },
      labStepsByLab: {},
      knowledgeChecks: {
        'check-one': {
          correctAnswers: 1,
          totalQuestions: 1,
          completedAt: '2026-08-01T10:05:00.000Z',
        },
      },
      preferences: { role: 'analyst', confidence: 'beginner', goalPathId: undefined },
      lastVisit: { kind: 'module', id: 'getting-started' },
      updatedAt: '2026-08-01T10:05:00.000Z',
    });
  });

  it('shows only current-version server completions as complete', () => {
    const staleCompletion = {
      id: 'stale-item',
      completedAt: '2026-07-01T10:00:00.000Z',
      contentVersion: '2026.06.30',
      source: 'server_derived' as const,
    };
    const local = serverProgressToLocal({
      ...serverProgressFixture,
      completedModules: [...serverProgressFixture.completedModules, staleCompletion],
      completedLabs: [staleCompletion],
      completedPaths: [staleCompletion],
    });

    expect(local.completedModuleIds).toEqual(['getting-started']);
    expect(local.completedLabIds).toEqual([]);
    expect(local.completedPathIds).toEqual([]);
  });

  it('builds a migration payload without client-asserted completions or scores', () => {
    const payload = localProgressToMigrationPayload(emptyLocalProgress);
    expect(payload).not.toHaveProperty('preferences');
    expect(payload).not.toHaveProperty('lastVisit');

    const richPayload = localProgressToMigrationPayload({
      ...emptyLocalProgress,
      completedModuleIds: ['getting-started'],
      knowledgeChecks: {
        'check-one': {
          correctAnswers: 1,
          totalQuestions: 1,
          completedAt: '2026-08-01T10:00:00.000Z',
        },
      },
      preferences: { role: 'analyst' },
      lastVisit: { kind: 'module', id: 'getting-started' },
    });
    expect(richPayload).not.toHaveProperty('completedModuleIds');
    expect(richPayload).not.toHaveProperty('knowledgeChecks');
    expect(richPayload.preferences).toEqual({
      role: 'analyst',
      confidence: null,
      goalPathId: null,
    });
    expect(richPayload.lastVisit).toEqual({ kind: 'module', id: 'getting-started' });
  });

  it('migrates local raw progress until the server marks migration complete', () => {
    const localProgress = { ...emptyLocalProgress, completedModuleIds: ['getting-started'] };
    expect(planProgressReconciliation({ localProgress, serverProgress: null })).toBe('migrate');
    expect(
      planProgressReconciliation({ localProgress, serverProgress: serverProgressFixture }),
    ).toBe('adopt');
  });

  it('adopts the server record when local progress is empty', () => {
    expect(
      planProgressReconciliation({
        localProgress: emptyLocalProgress,
        serverProgress: serverProgressFixture,
      }),
    ).toBe('adopt');
    expect(
      planProgressReconciliation({ localProgress: emptyLocalProgress, serverProgress: null }),
    ).toBe('none');
  });

  it('replays edits made during the initial request onto authoritative server progress', () => {
    const serverProgress = serverProgressToLocal(serverProgressFixture);
    const reconciled = replayProgressUpdaters(serverProgress, [
      (current) => ({
        ...current,
        completedLabIds: [...current.completedLabIds, 'prompt-lab'],
      }),
    ]);

    expect(reconciled.completedModuleIds).toEqual(['getting-started']);
    expect(reconciled.completedLabIds).toEqual(['prompt-lab']);
    expect(reconciled.updatedAt).not.toBe(serverProgress.updatedAt);
  });

  it('replays only edits made after a migration snapshot was captured', () => {
    const toggleStartedPath = (current: typeof emptyLocalProgress) => ({
      ...current,
      startedPathIds: current.startedPathIds.includes('first-15-minutes')
        ? current.startedPathIds.filter((id) => id !== 'first-15-minutes')
        : [...current.startedPathIds, 'first-15-minutes'],
    });
    const addLab = (current: typeof emptyLocalProgress) => ({
      ...current,
      startedLabIds: [...current.startedLabIds, 'prompt-lab'],
    });
    const pendingUpdaters = [toggleStartedPath, addLab];
    const migratedSnapshot = {
      ...emptyLocalProgress,
      startedPathIds: ['first-15-minutes'],
    };

    const reconciled = replayProgressUpdaters(migratedSnapshot, pendingUpdaters.slice(1));

    expect(reconciled.startedPathIds).toEqual(['first-15-minutes']);
    expect(reconciled.startedLabIds).toEqual(['prompt-lab']);
  });

  it('runs reset after an in-flight sync task finishes', async () => {
    const order: string[] = [];
    let releaseSync: () => void = () => undefined;
    let markSyncStarted: () => void = () => undefined;
    const syncGate = new Promise<void>((resolve) => {
      releaseSync = resolve;
    });
    const syncStarted = new Promise<void>((resolve) => {
      markSyncStarted = resolve;
    });
    const sync = appendSyncTask(Promise.resolve(), async () => {
      order.push('sync-started');
      markSyncStarted();
      await syncGate;
      order.push('sync-finished');
    });
    const reset = appendSyncTask(sync, async () => {
      order.push('reset');
    });

    await syncStarted;
    expect(order).toEqual(['sync-started']);
    releaseSync();
    await reset;
    expect(order).toEqual(['sync-started', 'sync-finished', 'reset']);
  });
});
