import { ContentTypes, PROCESSING_TIMING_MAX_SPANS } from 'librechat-data-provider';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import {
  measureProcessingSpan,
  runWithProcessingTiming,
  getProcessingTimingCollector,
} from './scope';
import { ProcessingTimingCallbackHandler, createProcessingTimingCallbacks } from './callbacks';
import { createProcessingTimingCollector } from './collector';
import { finalizeResponseProcessingTiming } from './finalize';
import { startProcessingTiming } from './middleware';

function createClock(start = 1000) {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
  };
}

describe('ProcessingTimingCollector', () => {
  it('reports elapsed total, not the sum of overlapping calls', () => {
    const clock = createClock();
    const collector = createProcessingTimingCollector({ now: clock.now });
    clock.advance(10);
    const first = collector.start({ category: 'tool', label: 'web_search' });
    clock.advance(5);
    const second = collector.start({ category: 'tool', label: 'file_search' });
    clock.advance(100);
    first.end();
    clock.advance(20);
    second.end('error');
    clock.advance(15);

    const timing = collector.finalize({ status: 'completed' });

    expect(timing).toEqual({
      version: 1,
      totalMs: 150,
      status: 'completed',
      mode: 'response',
      complete: true,
      droppedSpans: 0,
      spans: [
        {
          id: 's1',
          category: 'tool',
          label: 'web_search',
          startMs: 10,
          durationMs: 105,
          attempt: 1,
          outcome: 'success',
        },
        {
          id: 's2',
          category: 'tool',
          label: 'file_search',
          startMs: 15,
          durationMs: 120,
          attempt: 1,
          outcome: 'error',
        },
      ],
    });
    const summed = timing!.spans.reduce((sum, span) => sum + (span.durationMs ?? 0), 0);
    expect(summed).toBeGreaterThan(timing!.totalMs);
  });

  it('numbers retries of the same call as separate attempts', () => {
    const clock = createClock();
    const collector = createProcessingTimingCollector({ now: clock.now });
    const failed = collector.start({ category: 'model', label: 'gpt-4o', attemptKey: 'step-1' });
    clock.advance(30);
    failed.end('error');
    const retried = collector.start({ category: 'model', label: 'gpt-4o', attemptKey: 'step-1' });
    clock.advance(40);
    retried.end();
    const other = collector.start({ category: 'model', label: 'gpt-4o', attemptKey: 'step-2' });
    other.end();

    const spans = collector.finalize({ status: 'completed' })!.spans;
    expect(spans.map((span) => [span.attempt, span.outcome])).toEqual([
      [1, 'error'],
      [2, 'success'],
      [1, 'success'],
    ]);
  });

  it('marks unfinished calls incomplete without inventing a zero duration', () => {
    const clock = createClock();
    const collector = createProcessingTimingCollector({ now: clock.now });
    collector.start({ category: 'model', label: 'gpt-4o' });
    clock.advance(25);

    const timing = collector.finalize({ status: 'interrupted' })!;

    expect(timing.complete).toBe(false);
    expect(timing.spans[0]).toEqual({
      id: 's1',
      category: 'model',
      label: 'gpt-4o',
      startMs: 0,
      attempt: 1,
      outcome: 'incomplete',
    });
    expect(timing.spans[0]).not.toHaveProperty('durationMs');
  });

  it('freezes on first finalize so racing terminal paths share one snapshot', () => {
    const clock = createClock();
    const collector = createProcessingTimingCollector({ now: clock.now });
    const span = collector.start({ category: 'tool', label: 'calculator' });
    clock.advance(50);

    const aborted = collector.finalize({ status: 'interrupted' });
    clock.advance(500);
    span.end();
    collector.start({ category: 'model' }).end();
    const later = collector.finalize({ status: 'completed' });

    expect(later).toBe(aborted);
    expect(later).toMatchObject({ status: 'interrupted', totalMs: 50 });
    expect(later!.spans).toHaveLength(1);
    expect(later!.spans[0].outcome).toBe('incomplete');
  });

  it('caps stored spans and reports the breakdown as incomplete', () => {
    const collector = createProcessingTimingCollector({ now: createClock().now });
    for (let i = 0; i < PROCESSING_TIMING_MAX_SPANS + 3; i++) {
      collector.start({ category: 'guardrail', stage: 'tool_output' }).end();
    }

    const timing = collector.finalize({ status: 'completed' })!;

    expect(timing.spans).toHaveLength(PROCESSING_TIMING_MAX_SPANS);
    expect(timing.droppedSpans).toBe(3);
    expect(timing.complete).toBe(false);
    expect(JSON.stringify(timing).length).toBeLessThan(24_576);
  });

  it('keeps only safe identifier labels and guardrail-only stages', () => {
    const collector = createProcessingTimingCollector({ now: createClock().now });
    const labels = [
      'https://internal.example/v1?token=secret',
      'arn:aws:bedrock:ca-central-1:123456789012:inference-profile/x',
      'Summarize the Protected B memo for Jane Doe',
      'x'.repeat(65),
      { name: 'object' },
      'claude-sonnet-4-5',
    ];
    for (const label of labels) {
      collector.start({ category: 'model', label, stage: 'input' }).end();
    }

    const timing = collector.finalize({ status: 'completed' })!;
    const serialized = JSON.stringify(timing);

    expect(timing.spans.map((span) => span.label)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'claude-sonnet-4-5',
    ]);
    expect(timing.spans.every((span) => span.stage === undefined)).toBe(true);
    expect(serialized).not.toMatch(/token=secret|123456789012|Jane Doe|Protected B/);
  });

  it('records the continuation mode chosen for the request', () => {
    const collector = createProcessingTimingCollector({ mode: 'continuation' });
    expect(collector.finalize({ status: 'completed' })?.mode).toBe('continuation');
  });

  it('marks known uninstrumented work as partial coverage', () => {
    const collector = createProcessingTimingCollector();
    collector.markUninstrumented();
    expect(collector.finalize({ status: 'completed' })?.complete).toBe(false);
  });
});

describe('measureProcessingSpan', () => {
  it('passes results and errors through unchanged without an active scope', async () => {
    const error = new Error('tool failed');
    await expect(measureProcessingSpan({ category: 'tool' }, async () => 42)).resolves.toBe(42);
    await expect(
      measureProcessingSpan({ category: 'tool' }, async () => {
        throw error;
      }),
    ).rejects.toBe(error);
    expect(getProcessingTimingCollector()).toBeUndefined();
  });

  it('nests spans, classifies outcomes, and rethrows the original error', async () => {
    const clock = createClock();
    const collector = createProcessingTimingCollector({ now: clock.now });
    const abort = Object.assign(new Error('aborted'), { name: 'AbortError' });

    await runWithProcessingTiming(collector, async () => {
      const result = await measureProcessingSpan(
        {
          category: 'tool',
          label: 'calculator',
          resultOutcome: (value: { status: string }) =>
            value.status === 'error' ? 'error' : 'success',
        },
        async () => {
          clock.advance(5);
          await measureProcessingSpan({ category: 'guardrail', stage: 'tool_output' }, () => {
            clock.advance(10);
          });
          return { status: 'error' };
        },
      );
      expect(result).toEqual({ status: 'error' });
      await expect(
        measureProcessingSpan({ category: 'model' }, async () => {
          throw abort;
        }),
      ).rejects.toBe(abort);
    });

    const spans = collector.finalize({ status: 'completed' })!.spans;
    expect(spans).toEqual([
      expect.objectContaining({ id: 's1', category: 'tool', outcome: 'error', durationMs: 15 }),
      expect.objectContaining({
        id: 's2',
        parentId: 's1',
        stage: 'tool_output',
        outcome: 'success',
        durationMs: 10,
      }),
      expect.objectContaining({ id: 's3', category: 'model', outcome: 'cancelled' }),
    ]);
    expect(spans[2]).not.toHaveProperty('parentId');
  });

  it('isolates concurrent request scopes', async () => {
    const first = createProcessingTimingCollector();
    const second = createProcessingTimingCollector();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });

    await Promise.all([
      runWithProcessingTiming(first, () =>
        measureProcessingSpan({ category: 'tool', label: 'first_tool' }, () => gate),
      ),
      runWithProcessingTiming(second, async () => {
        await measureProcessingSpan({ category: 'tool', label: 'second_tool' }, async () => {
          expect(getProcessingTimingCollector()).toBe(second);
        });
        release();
      }),
    ]);

    expect(first.finalize({ status: 'completed' })!.spans.map((span) => span.label)).toEqual([
      'first_tool',
    ]);
    expect(second.finalize({ status: 'completed' })!.spans.map((span) => span.label)).toEqual([
      'second_tool',
    ]);
  });
});

describe('ProcessingTimingCallbackHandler', () => {
  it('pairs concurrent model calls by run id and records failures', () => {
    const clock = createClock();
    const collector = createProcessingTimingCollector({ now: clock.now });
    const [handler] = createProcessingTimingCallbacks(collector) as [
      ProcessingTimingCallbackHandler,
    ];
    const llm = { lc: 1, type: 'not_implemented' as const, id: ['test'] };
    const metadata = { ls_model_name: 'gpt-4o', run_id: 'r', langgraph_step: 1 };

    handler.handleChatModelStart(llm, [], 'run-a', undefined, undefined, undefined, metadata);
    clock.advance(10);
    handler.handleChatModelStart(llm, [], 'run-b', undefined, undefined, undefined, {
      ...metadata,
      ls_model_name: 'arn:aws:bedrock:ca-central-1:123456789012:model',
      langgraph_step: 2,
    });
    clock.advance(10);
    handler.handleLLMEnd({}, 'run-b');
    handler.handleLLMEnd({}, 'unknown-run');
    clock.advance(30);
    handler.handleLLMError(new Error('provider said: secret prompt'), 'run-a');

    const timing = collector.finalize({ status: 'failed' })!;
    expect(timing.spans).toEqual([
      expect.objectContaining({ label: 'gpt-4o', startMs: 0, durationMs: 50, outcome: 'error' }),
      expect.objectContaining({ startMs: 10, durationMs: 10, outcome: 'success' }),
    ]);
    expect(timing.spans[1]).not.toHaveProperty('label');
    expect(JSON.stringify(timing)).not.toMatch(/secret prompt|123456789012/);
  });

  it('skips graph tool callbacks for calls already measured by the host executor', async () => {
    const collector = createProcessingTimingCollector();
    const handler = new ProcessingTimingCallbackHandler(collector);
    const tool = { lc: 1, type: 'not_implemented' as const, id: ['tool'] };

    await runWithProcessingTiming(collector, () =>
      measureProcessingSpan({ category: 'tool', label: 'web_search', callId: 'call_1' }, () => {
        handler.handleToolStart(tool, '{}', 'lc-1', undefined, [], {}, 'web_search', 'call_1');
        handler.handleToolEnd('', 'lc-1');
      }),
    );
    handler.handleToolStart(tool, '{}', 'lc-2', undefined, [], {}, 'subagent', 'call_2');
    handler.handleToolError(new Error('boom'), 'lc-2');

    const timing = collector.finalize({ status: 'completed' })!;
    expect(timing.spans.map((span) => [span.label, span.outcome])).toEqual([
      ['web_search', 'success'],
      ['subagent', 'error'],
    ]);
    // A subagent's own model and tool calls are not visible to the parent callbacks.
    expect(timing.complete).toBe(false);
  });

  it('creates no handler when timing is not active', () => {
    expect(createProcessingTimingCallbacks(undefined)).toEqual([]);
  });
});

describe('finalizeResponseProcessingTiming', () => {
  it.each([
    [{ aborted: true, content: [] }, 'interrupted'],
    [{ content: [{ type: ContentTypes.ERROR, error: 'x' }] }, 'failed'],
    [{ content: [{ type: ContentTypes.TEXT, text: 'ok' }] }, 'completed'],
  ])('derives the terminal status %#', (params, status) => {
    const collector = createProcessingTimingCollector();
    expect(finalizeResponseProcessingTiming({ collector, ...params })?.status).toBe(status);
  });

  it('returns nothing for requests without timing', () => {
    expect(finalizeResponseProcessingTiming({ content: [] })).toBeUndefined();
  });
});

describe('startProcessingTiming', () => {
  it.each([
    [{}, 'response'],
    [{ isContinued: true }, 'continuation'],
    [{ editedContent: { index: 0, text: 'x', type: 'text' } }, 'continuation'],
    [{ isContinued: 'true' }, 'response'],
  ])('creates a server-owned collector for body %j', (body, mode) => {
    const req = { body: { ...body, processingTiming: { totalMs: 1 } } } as unknown as ServerRequest;
    let active: unknown;
    startProcessingTiming(req, {} as Response, () => {
      active = getProcessingTimingCollector();
    });

    expect(active).toBe(req.processingTiming);
    expect(req.body).not.toHaveProperty('processingTiming');
    expect(req.processingTiming?.finalize({ status: 'completed' })?.mode).toBe(mode);
  });

  it.each([undefined, null, 'text'])('tolerates a %p request body', (body) => {
    const req = { body } as unknown as ServerRequest;
    const next = jest.fn();
    startProcessingTiming(req, {} as Response, next);

    expect(next).toHaveBeenCalledTimes(1);
    expect(req.processingTiming?.finalize({ status: 'completed' })?.mode).toBe('response');
  });
});
