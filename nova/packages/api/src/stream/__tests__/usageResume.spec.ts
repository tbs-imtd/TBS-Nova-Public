import { InMemoryEventTransport } from '~/stream/implementations/InMemoryEventTransport';
import { InMemoryJobStore } from '~/stream/implementations/InMemoryJobStore';
import { GenerationJobManagerClass } from '~/stream/GenerationJobManager';

jest.spyOn(console, 'log').mockImplementation();

function createInMemoryManager(
  jobStore = new InMemoryJobStore({ ttlAfterComplete: 60000 }),
): GenerationJobManagerClass {
  const manager = new GenerationJobManagerClass();
  manager.configure({
    jobStore,
    eventTransport: new InMemoryEventTransport(),
    isRedis: false,
  });
  manager.initialize();
  return manager;
}

describe('GenerationJobManager usage resume state', () => {
  let manager: GenerationJobManagerClass | undefined;

  afterEach(async () => {
    await manager?.destroy();
    manager = undefined;
  });

  test('accumulates persisted token usage events in resume state', async () => {
    manager = createInMemoryManager();
    const streamId = `usage-resume-${Date.now()}`;
    await manager.createJob(streamId, 'user-1', streamId);

    const firstUsage = {
      input_tokens: 1200,
      output_tokens: 300,
      input_token_details: { cache_creation: 100, cache_read: 800 },
      model: 'claude-3-5-sonnet',
      provider: 'anthropic',
    };
    const secondUsage = {
      input_tokens: 1600,
      output_tokens: 120,
      model: 'claude-3-5-sonnet',
      provider: 'anthropic',
      usage_type: 'summarization',
    };

    await manager.emitChunk(streamId, { event: 'on_token_usage', data: firstUsage });
    await manager.emitChunk(streamId, { event: 'on_token_usage', data: secondUsage });

    const resumeState = await manager.getResumeState(streamId);
    expect(resumeState?.collectedUsage).toEqual([firstUsage, secondUsage]);
  });

  test('omits collected usage when none was recorded', async () => {
    manager = createInMemoryManager();
    const streamId = `usage-resume-empty-${Date.now()}`;
    await manager.createJob(streamId, 'user-1', streamId);

    const resumeState = await manager.getResumeState(streamId);
    expect(resumeState?.collectedUsage).toBeUndefined();
    expect(resumeState?.contextUsage).toBeUndefined();
  });

  test('persists the latest context usage snapshot for resume', async () => {
    manager = createInMemoryManager();
    const streamId = `context-resume-${Date.now()}`;
    await manager.createJob(streamId, 'user-1', streamId);

    const makeSnapshot = (messageTokens: number) => ({
      runId: 'run-1',
      agentId: 'agent-1',
      breakdown: {
        maxContextTokens: 200000,
        instructionTokens: 1500,
        systemMessageTokens: 1000,
        dynamicInstructionTokens: 0,
        toolSchemaTokens: 500,
        summaryTokens: 0,
        toolCount: 3,
        messageCount: 4,
        messageTokens,
        availableForMessages: 188500,
      },
      contextBudget: 190000,
      effectiveInstructionTokens: 1500,
      prePruneContextTokens: messageTokens,
      remainingContextTokens: 190000 - 1500 - messageTokens,
      calibrationRatio: 1.05,
    });

    await manager.emitChunk(streamId, { event: 'on_context_usage', data: makeSnapshot(4000) });
    await manager.emitChunk(streamId, { event: 'on_context_usage', data: makeSnapshot(9000) });

    const resumeState = await manager.getResumeState(streamId);
    expect(resumeState?.contextUsage).toEqual(makeSnapshot(9000));
  });

  test('keeps the latest safety preparation progress for resume, and only valid progress', async () => {
    manager = createInMemoryManager();
    const streamId = `preparation-resume-${Date.now()}`;
    await manager.createJob(streamId, 'user-1', streamId);
    expect((await manager.getResumeState(streamId))?.guardrailPreparation).toBeUndefined();

    const event = 'on_guardrail_preparation';
    await manager.emitChunk(streamId, {
      event,
      data: { phase: 'preparing', completed: 3, total: 40 },
    });
    await manager.emitChunk(streamId, {
      event,
      data: { phase: 'preparing', completed: 21, total: 40 },
    });
    // Anything but phases and counts is ignored rather than replayed.
    await manager.emitChunk(streamId, { event, data: { phase: 'preparing', text: 'excerpt' } });

    const resumeState = await manager.getResumeState(streamId);
    expect(resumeState?.guardrailPreparation).toEqual({
      phase: 'preparing',
      completed: 21,
      total: 40,
    });
  });

  describe('a finished AI review', () => {
    const preparation = 'on_guardrail_preparation';
    const review = 'on_guardrail_review';
    const aiReview = (done: boolean) => ({
      event: preparation,
      data: { phase: 'ai_review', completed: done ? 1 : 0, total: 1 },
    });

    test('is stored inactive when its completion is processed, before the approval', async () => {
      manager = createInMemoryManager();
      const streamId = `ai-review-resume-${Date.now()}`;
      await manager.createJob(streamId, 'user-1', streamId);

      await manager.emitChunk(streamId, aiReview(false));
      expect((await manager.getResumeState(streamId))?.guardrailPreparation).toEqual({
        phase: 'ai_review',
        completed: 0,
        total: 1,
      });

      await manager.emitChunk(streamId, aiReview(true));
      // A client resuming between the decision and its approval event sees no live review.
      expect((await manager.getResumeState(streamId))?.guardrailPreparation).toEqual({
        phase: 'ready',
        completed: 1,
        total: 1,
      });

      await manager.emitChunk(streamId, { event: review, data: { decision: 'approved' } });
      const resumeState = await manager.getResumeState(streamId);
      expect(resumeState?.guardrailPreparation?.phase).toBe('ready');
      expect(resumeState?.guardrailReview).toEqual({ decision: 'approved' });
    });

    test('does not let the approval clear newer preparation of another hit', async () => {
      manager = createInMemoryManager();
      const streamId = `ai-review-race-${Date.now()}`;
      await manager.createJob(streamId, 'user-1', streamId);

      await manager.emitChunk(streamId, aiReview(false));
      await manager.emitChunk(streamId, aiReview(true));
      // The next hit's preparation and the first hit's approval are processed concurrently.
      await Promise.all([
        manager.emitChunk(streamId, {
          event: preparation,
          data: { phase: 'preparing', completed: 2, total: 5 },
        }),
        manager.emitChunk(streamId, { event: review, data: { decision: 'approved', count: 1 } }),
      ]);

      const resumeState = await manager.getResumeState(streamId);
      expect(resumeState?.guardrailPreparation).toEqual({
        phase: 'preparing',
        completed: 2,
        total: 5,
      });
      expect(resumeState?.guardrailReview).toEqual({ decision: 'approved', count: 1 });

      // A second review of that hit is live again until its own decision.
      await manager.emitChunk(streamId, aiReview(false));
      expect((await manager.getResumeState(streamId))?.guardrailPreparation?.phase).toBe(
        'ai_review',
      );
    });

    test('is resumed inactive when an older replica persisted it as a live phase', async () => {
      const jobStore = new InMemoryJobStore({ ttlAfterComplete: 60000 });
      manager = createInMemoryManager(jobStore);
      const streamId = `ai-review-persisted-${Date.now()}`;
      await manager.createJob(streamId, 'user-1', streamId);
      await jobStore.updateJob(streamId, {
        guardrailPreparation: JSON.stringify({ phase: 'ai_review', completed: 1, total: 1 }),
      });

      expect((await manager.getResumeState(streamId))?.guardrailPreparation).toEqual({
        phase: 'ready',
        completed: 1,
        total: 1,
      });
    });
  });
});
