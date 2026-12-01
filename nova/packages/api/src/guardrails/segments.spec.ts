import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { segmentSpans, runGuardrailSegments, GuardrailSegmentLimiter } from './segments';
import { getGuardrailError, GuardrailError } from './errors';
import { isApprovedDeploymentSkill } from './provenance';
import type { TrustedStaticSpan } from './provenance';

/*
 * The shared helpers behind incremental screening: span rebasing for the text actually sent,
 * and the bounded, cancellable segment runner and its process-wide limiter. Chunk planning and
 * the screening itself are covered by incremental/*.spec.ts.
 */

async function failureOf(operation: Promise<unknown>): Promise<GuardrailError | undefined> {
  try {
    await operation;
  } catch (error) {
    return getGuardrailError(error);
  }
  return undefined;
}

describe('segmentSpans', () => {
  test('rebases a verified span wholly inside a segment to code points, and drops a cut one', () => {
    const skill = readFileSync(
      resolve(__dirname, '../../../../skill/xlsx/SKILL.md'),
      'utf8',
    ).replace(/\r\n/g, '\n');
    expect(isApprovedDeploymentSkill(skill)).toBe(true);
    // Astral characters before the span make UTF-16 and code-point offsets differ.
    const prefix = `${'📊 Données de synthèse.\n'.repeat(500)}${'Line of context.\n'.repeat(130)}`;
    const text = `${prefix}${skill}\n${'Suite 🧪.\n'.repeat(2_000)}`;
    const span: TrustedStaticSpan = {
      source: 'nova_deployment_skill_v1',
      start: prefix.length,
      end: prefix.length + skill.length,
    };
    const holding = { start: prefix.length - 600, end: span.end + 300 };
    const [rebased] = segmentSpans(text, holding, [span]);
    const codePoints = Array.from(text.slice(holding.start, holding.end));
    expect(codePoints.slice(rebased.start, rebased.end).join('')).toBe(skill);
    // A segment that cuts the span carries no span: that text keeps full inspection.
    expect(segmentSpans(text, { start: holding.start, end: span.end - 1 }, [span])).toEqual([]);
  });

  test('sends at most the service bound of spans per segment', () => {
    const text = 'x'.repeat(10_000);
    const spans = Array.from({ length: 80 }, (_, index) => ({
      source: 'nova_m365_tool_description_v1' as const,
      start: index * 100,
      end: index * 100 + 50,
    }));
    expect(segmentSpans(text, { start: 0, end: text.length }, spans)).toHaveLength(64);
  });
});

describe('runGuardrailSegments and GuardrailSegmentLimiter', () => {
  test('bounds concurrency and completes every index', async () => {
    let inFlight = 0;
    let peak = 0;
    const done: number[] = [];
    await runGuardrailSegments(
      40,
      async (index) => {
        inFlight++;
        peak = Math.max(peak, inFlight);
        await new Promise((settle) => setTimeout(settle, 1));
        inFlight--;
        done.push(index);
      },
      { concurrency: 3, deadlineMs: 10_000 },
    );
    expect(peak).toBe(3);
    expect(done.sort((a, b) => a - b)).toEqual(Array.from({ length: 40 }, (_, index) => index));
  });

  test('the first failure aborts in-flight work, stops scheduling and settles afterwards', async () => {
    const refusal = new GuardrailError('guardrail_blocked');
    const started: number[] = [];
    const stopped: number[] = [];
    const run = runGuardrailSegments(
      50,
      (index, signal) => {
        started.push(index);
        if (index === 2) {
          return Promise.reject(refusal);
        }
        return new Promise<void>((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            stopped.push(index);
            reject(new GuardrailError());
          });
        });
      },
      { concurrency: 4, deadlineMs: 10_000 },
    );
    await expect(run).rejects.toBe(refusal);
    expect(started).toEqual([0, 1, 2, 3]);
    expect(stopped.sort()).toEqual([0, 1, 3]);
  });

  test('the deadline rejects as unavailable', async () => {
    const failure = await failureOf(
      runGuardrailSegments(
        5,
        (_index, signal) =>
          new Promise<void>((_resolve, reject) =>
            signal.addEventListener('abort', () => reject(new GuardrailError())),
          ),
        { concurrency: 1, deadlineMs: 20 },
      ),
    );
    expect(failure?.code).toBe('guardrail_unavailable');
    expect(failure?.guardrail.reason).toBeUndefined();
  });

  test('the caller abort rejects as unavailable without a reason', async () => {
    const controller = new AbortController();
    const run = runGuardrailSegments(
      5,
      (index, signal) =>
        new Promise<void>((resolve, reject) => {
          signal.addEventListener('abort', () => reject(new GuardrailError()));
          if (index === 1) {
            controller.abort();
          }
          if (index === 0) {
            resolve();
          }
        }),
      { concurrency: 1, deadlineMs: 10_000, signal: controller.signal },
    );
    const failure = await failureOf(run);
    expect(failure?.code).toBe('guardrail_unavailable');
    expect(failure?.guardrail.reason).toBeUndefined();
  });

  test('limiter slots are FIFO, released once, and an aborted waiter leaves the queue', async () => {
    const limiter = new GuardrailSegmentLimiter(1);
    const first = await limiter.acquire(new AbortController().signal);
    const abandoned = new AbortController();
    const order: string[] = [];
    const waitingA = limiter.acquire(abandoned.signal).then(
      () => order.push('abandoned granted'),
      () => order.push('abandoned'),
    );
    const waitingB = limiter.acquire(new AbortController().signal).then((release) => {
      order.push('second');
      return release;
    });
    abandoned.abort();
    await waitingA;
    first();
    first();
    const second = await waitingB;
    // A double release did not open a second slot.
    let thirdGranted = false;
    const third = limiter.acquire(new AbortController().signal).then((release) => {
      thirdGranted = true;
      return release;
    });
    await new Promise((settle) => setTimeout(settle, 5));
    expect(thirdGranted).toBe(false);
    second();
    (await third)();
    expect(order).toEqual(['abandoned', 'second']);
  });

  test('a resized limiter keeps held slots and waiters and never over-admits', async () => {
    const signal = () => new AbortController().signal;
    const granted: string[] = [];
    const queue = (name: string, limiter: GuardrailSegmentLimiter) =>
      limiter.acquire(signal()).then((release) => {
        granted.push(name);
        return release;
      });
    const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
    const limiter = new GuardrailSegmentLimiter(1);
    const held = await limiter.acquire(signal());
    const waiting = queue('waiting', limiter);

    // Growing admits the queued waiter at once, beside the slot still held.
    limiter.resize(2);
    const waitingRelease = await waiting;
    expect(limiter.size).toBe(2);
    const late = queue('late', limiter);
    await settle();
    expect(granted).toEqual(['waiting']);

    // Shrinking retires the first released slot instead of handing it on: two were held, so
    // the late waiter is admitted only once fewer than one remains.
    limiter.resize(1);
    held();
    await settle();
    expect(granted).toEqual(['waiting']);
    waitingRelease();
    (await late)();
    expect(granted).toEqual(['waiting', 'late']);
    // Every slot was returned: the pool admits exactly one again.
    const next = await limiter.acquire(signal());
    const blocked = queue('blocked', limiter);
    await settle();
    expect(granted).toEqual(['waiting', 'late']);
    next();
    (await blocked)();
  });
});
