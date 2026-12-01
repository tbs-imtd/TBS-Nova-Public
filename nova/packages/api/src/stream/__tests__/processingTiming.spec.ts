import type { ProcessingTimingCollector } from '~/processingTiming/collector';

jest.spyOn(console, 'log').mockImplementation();

async function setup() {
  const { GenerationJobManager } = await import('../GenerationJobManager');
  const { InMemoryJobStore } = await import('../implementations/InMemoryJobStore');
  const { InMemoryEventTransport } = await import('../implementations/InMemoryEventTransport');
  const { createProcessingTimingCollector } = await import('~/processingTiming/collector');
  GenerationJobManager.configure({
    jobStore: new InMemoryJobStore(),
    eventTransport: new InMemoryEventTransport(),
    isRedis: false,
    cleanupOnComplete: false,
  });
  GenerationJobManager.initialize();
  return { GenerationJobManager, createProcessingTimingCollector };
}

describe('GenerationJobManager processing timing on abort', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  it('freezes interrupted timing into the abort event and result for persistence', async () => {
    const { GenerationJobManager, createProcessingTimingCollector } = await setup();
    let now = 0;
    const collector: ProcessingTimingCollector = createProcessingTimingCollector({
      now: () => now,
    });
    const streamId = `timing-abort-${Date.now()}`;
    await GenerationJobManager.createJob(streamId, 'user-1');
    GenerationJobManager.setProcessingTiming(streamId, collector);
    collector.start({ category: 'model', label: 'gpt-4o' });
    now = 1200;
    GenerationJobManager.setContentParts(streamId, [{ type: 'text', text: 'Partial' }] as never);

    const result = await GenerationJobManager.abortJob(streamId);
    now = 9000;
    const later = collector.finalize({ status: 'completed' });

    expect(result.processingTiming).toMatchObject({
      status: 'interrupted',
      totalMs: 1200,
      complete: false,
      spans: [{ category: 'model', outcome: 'incomplete' }],
    });
    expect(later).toBe(result.processingTiming);
    const finalEvent = result.finalEvent as { responseMessage: { processingTiming?: unknown } };
    expect(finalEvent.responseMessage.processingTiming).toBe(result.processingTiming);

    await GenerationJobManager.destroy();
  });

  it('does not create timing for an early abort without a persisted response', async () => {
    const { GenerationJobManager, createProcessingTimingCollector } = await setup();
    const collector = createProcessingTimingCollector();
    const streamId = `timing-early-${Date.now()}`;
    await GenerationJobManager.createJob(streamId, 'user-1');
    GenerationJobManager.setProcessingTiming(streamId, collector);

    const result = await GenerationJobManager.abortJob(streamId);

    expect(result.processingTiming).toBeUndefined();
    expect(collector.finalized).toBe(false);
    await GenerationJobManager.destroy();
  });

  it('ignores timing for jobs this replica does not run', async () => {
    const { GenerationJobManager, createProcessingTimingCollector } = await setup();
    expect(() =>
      GenerationJobManager.setProcessingTiming('missing', createProcessingTimingCollector()),
    ).not.toThrow();
    await GenerationJobManager.destroy();
  });
});

describe('GenerationJobManager processing timing on reconnect', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  it('keeps one clock across a reconnect and replays the finalized snapshot', async () => {
    const { GenerationJobManager, createProcessingTimingCollector } = await setup();
    let now = 0;
    const collector = createProcessingTimingCollector({ now: () => now });
    const streamId = `timing-reconnect-${Date.now()}`;
    await GenerationJobManager.createJob(streamId, 'user-1');
    GenerationJobManager.setProcessingTiming(streamId, collector);
    const model = collector.start({ category: 'model', label: 'gpt-4o' });

    const first = await GenerationJobManager.subscribe(streamId, jest.fn());
    now = 500;
    first?.unsubscribe();

    // The reconnect route only subscribes to the existing job; it never creates a collector.
    now = 2_000;
    const resumedDone = jest.fn();
    const { subscription, resumeState } = await GenerationJobManager.subscribeWithResume(
      streamId,
      jest.fn(),
      resumedDone,
    );
    expect(resumeState).not.toBeNull();

    now = 3_000;
    model.end('success');
    // BaseClient finalizes the request's collector immediately before the final save/event.
    const snapshot = collector.finalize({ status: 'completed' });
    await GenerationJobManager.emitDone(streamId, {
      final: true,
      responseMessage: { messageId: 'response-1', processingTiming: snapshot },
    } as never);
    await GenerationJobManager.completeJob(streamId);

    expect(snapshot).toMatchObject({
      totalMs: 3_000,
      complete: true,
      spans: [{ category: 'model', startMs: 0, durationMs: 3_000, outcome: 'success' }],
    });
    await waitForCall(resumedDone);
    expect(resumedDone.mock.calls[0][0].responseMessage.processingTiming).toBe(snapshot);

    // A client that reconnects after completion receives the cached final event unchanged.
    now = 60_000;
    const lateDone = jest.fn();
    const late = await GenerationJobManager.subscribe(streamId, jest.fn(), lateDone);
    await waitForCall(lateDone);
    expect(lateDone.mock.calls[0][0].responseMessage.processingTiming).toBe(snapshot);
    expect(collector.finalize({ status: 'interrupted' })).toBe(snapshot);

    subscription?.unsubscribe();
    late?.unsubscribe();
    await GenerationJobManager.destroy();
  });
});

async function waitForCall(mock: jest.Mock) {
  for (let i = 0; i < 20 && mock.mock.calls.length === 0; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
  expect(mock).toHaveBeenCalledTimes(1);
}
