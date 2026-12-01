import { describe, expect, test } from 'bun:test';
import {
  JobTimeoutError,
  classifyWaitTimeout,
  SANDBOX_TIMEOUT_EXIT_CODE,
  SANDBOX_TIMEOUT_SIGNAL,
  SANDBOX_TIMEOUT_STATUS,
  createJobTimeoutResult,
  describeJobTimeout,
  jobTimeoutFromFailure,
} from './job-timeout';
import type * as t from './types';

/** Mirrors `isSandboxRunSuccess` in `service/src/service/programmatic-router.ts`. */
function isSandboxRunSuccess(result: t.ExecuteResult): boolean {
  if (result.code != null && result.code !== 0) return false;
  if (result.signal != null && result.signal !== '') return false;
  return true;
}

describe('job timeout translation', () => {
  test('worker deadline becomes the sandbox runner non-success shape', () => {
    const details = jobTimeoutFromFailure(new JobTimeoutError('worker_deadline', 390000));
    expect(details).toEqual({ kind: 'worker_deadline', limitMs: 390000 });

    const body = createJobTimeoutResult('session-abc', details!);
    expect(body).toEqual({
      session_id: 'session-abc',
      files: [],
      stdout: '',
      stderr: 'TimeoutError: Execution timed out: worker deadline of 390000ms exceeded',
      code: SANDBOX_TIMEOUT_EXIT_CODE,
      signal: SANDBOX_TIMEOUT_SIGNAL,
      message: 'Execution timed out: worker deadline of 390000ms exceeded',
      status: SANDBOX_TIMEOUT_STATUS,
      wall_time: 390000,
    });
    expect(body.code).not.toBe(0);
  });

  test('queue wait expiry is recognised from the BullMQ message and names its limit', () => {
    const bullmq = new Error(
      'Job wait execute timed out before finishing, no finish notification arrived after 300000ms (id=session-xyz)',
    );
    const details = jobTimeoutFromFailure(bullmq);
    expect(details).toEqual({ kind: 'queue_wait', limitMs: 300000 });

    const body = createJobTimeoutResult('session-xyz', details!);
    expect(body.status).toBe(SANDBOX_TIMEOUT_STATUS);
    expect(body.code).toBe(SANDBOX_TIMEOUT_EXIT_CODE);
    expect(body.signal).toBe(SANDBOX_TIMEOUT_SIGNAL);
    expect(body.message).toBe('Execution timed out: queue wait limit of 300000ms exceeded');
    expect(body.files).toEqual([]);
    expect(body.session_id).toBe('session-xyz');
  });

  test('failedReason survives the BullMQ string round-trip', () => {
    const thrown = new JobTimeoutError('worker_deadline', 15000);
    /* BullMQ persists only `Error.message` and rehydrates a plain Error. */
    const failedReason: string = thrown.message;
    const rehydrated = new Error(failedReason);

    expect(jobTimeoutFromFailure(rehydrated)).toEqual({ kind: 'worker_deadline', limitMs: 15000 });
    /* `ExecutionState.jobError` stores the bare string. */
    expect(jobTimeoutFromFailure(failedReason)).toEqual({ kind: 'worker_deadline', limitMs: 15000 });
    expect(failedReason).toContain('worker deadline of 15000ms exceeded');
  });

  test('ordinary crashes are not timeouts', () => {
    expect(jobTimeoutFromFailure(new Error('Error from sandbox: boom'))).toBeNull();
    expect(jobTimeoutFromFailure('Job wait execute failed')).toBeNull();
    expect(jobTimeoutFromFailure(undefined)).toBeNull();
    expect(jobTimeoutFromFailure({ message: 'CODEAPI_JOB_TIMEOUT {}' })).toBeNull();
    expect(jobTimeoutFromFailure(new Error('CODEAPI_JOB_TIMEOUT {"kind":"nope","limitMs":1}'))).toBeNull();
    expect(jobTimeoutFromFailure(new Error('CODEAPI_JOB_TIMEOUT not json'))).toBeNull();
  });

  test('programmatic success check treats the typed body as a failure', () => {
    const body = createJobTimeoutResult('session-1', { kind: 'queue_wait', limitMs: 1000 });
    expect(isSandboxRunSuccess(body)).toBe(false);
    expect(isSandboxRunSuccess({ session_id: 's', stdout: '', stderr: '', files: [], code: 0 })).toBe(true);
  });

  test('partial output is preserved and annotated with the limit', () => {
    const body = createJobTimeoutResult(
      'session-2',
      { kind: 'sandbox_run', limitMs: 300000 },
      { stdout: 'STARTED\n', stderr: 'warn\n' },
    );
    expect(body.stdout).toBe('STARTED\n');
    expect(body.stderr).toBe('warn\n\nTimeoutError: Execution timed out: sandbox run limit of 300000ms exceeded');
  });

  /* Mirrors the guard both routers apply around `job.waitUntilFinished`
   * (`service/src/service/router.ts` and `runReplayIteration` in
   * `service/src/service/programmatic-router.ts`): a timeout answers 200
   * with the typed body, anything else keeps rethrowing to the 500 path. */
  async function routerBoundary(
    wait: () => Promise<t.ExecuteResult>,
    sessionId: string,
  ): Promise<{ status: number; body: t.ExecuteResult | { error: string } }> {
    try {
      return { status: 200, body: await wait() };
    } catch (error) {
      const timeout = jobTimeoutFromFailure(error);
      if (!timeout) return { status: 500, body: { error: 'Internal server error' } };
      return { status: 200, body: createJobTimeoutResult(sessionId, timeout) };
    }
  }

  test('router boundary answers 200 for timeouts and 500 for crashes', async () => {
    const workerDeadline = await routerBoundary(() => {
      /* BullMQ rehydrates the worker throw as a plain Error carrying failedReason. */
      throw new Error(new JobTimeoutError('worker_deadline', 390000).message);
    }, 'session-a');
    expect(workerDeadline.status).toBe(200);
    expect(workerDeadline.body).toMatchObject({ status: 'TO', code: 137, signal: 'SIGKILL' });

    const queueWait = await routerBoundary(() => {
      throw new Error(
        'Job wait execute timed out before finishing, no finish notification arrived after 300000ms (id=session-b)',
      );
    }, 'session-b');
    expect(queueWait.status).toBe(200);
    expect(queueWait.body).toMatchObject({ status: 'TO', code: 137 });

    const crash = await routerBoundary(() => {
      throw new Error('Error from sandbox: ImportError');
    }, 'session-c');
    expect(crash).toEqual({ status: 500, body: { error: 'Internal server error' } });
  });

  /* Nova's code-interpreter tool forwards only stdout/stderr to the model and
   * classifies UI output with `/^(Traceback|Error:|Exception:|.*Error:)/m`,
   * while its bash tool probes `status + message` with `/timed?\s*out|timeout/i`.
   * Both must read the body as a timeout without a Nova-side change. */
  test('stderr and message stay legible to callers that only read text', () => {
    const body = createJobTimeoutResult('session-3', { kind: 'worker_deadline', limitMs: 390000 });
    expect(/^(Traceback|Error:|Exception:|.*Error:)/m.test(body.stderr)).toBe(true);
    expect(/timed?\s*out|timeout/i.test(`${body.status ?? ''} ${body.message ?? ''}`)).toBe(true);
  });

  /* BullMQ's wait-expiry message is identical whether the job is still
   * queued or already running, so the job state is the ground truth. */
  describe('classifyWaitTimeout', () => {
    const waitExpiry = new Error(
      'Job wait execute timed out before finishing, no finish notification arrived after 302000ms (id=s1)',
    );
    const probe = (state: string, failedReason?: string): {
      getState(): Promise<string>;
      failedReason?: string;
    } => ({ getState: () => Promise.resolve(state), failedReason });

    test('an active job is a worker deadline, reported with the worker limit', async () => {
      expect(await classifyWaitTimeout(waitExpiry, probe('active'), { workerLimitMs: 300000 }))
        .toEqual({ kind: 'worker_deadline', limitMs: 300000 });
    });

    test('a job that never started is a queue wait, reported with the wait limit', async () => {
      for (const state of ['waiting', 'delayed', 'prioritized', 'waiting-children']) {
        expect(await classifyWaitTimeout(waitExpiry, probe(state), { workerLimitMs: 300000 }))
          .toEqual({ kind: 'queue_wait', limitMs: 302000 });
      }
    });

    test('a failed job with a JobTimeoutError reason takes precedence over the state', async () => {
      const reason = new JobTimeoutError('worker_deadline', 15000).message;
      /* Precedence holds even when getState() would say something else. */
      expect(await classifyWaitTimeout(waitExpiry, probe('waiting', reason), { workerLimitMs: 300000 }))
        .toEqual({ kind: 'worker_deadline', limitMs: 15000 });
      expect(await classifyWaitTimeout(waitExpiry, probe('failed', reason), { workerLimitMs: 300000 }))
        .toEqual({ kind: 'worker_deadline', limitMs: 15000 });
    });

    test('a live JobTimeoutError never needs a state probe', async () => {
      let probed = false;
      const details = await classifyWaitTimeout(
        new JobTimeoutError('worker_deadline', 15000),
        { getState: () => { probed = true; return Promise.resolve('active'); } },
        { workerLimitMs: 300000 },
      );
      expect(details).toEqual({ kind: 'worker_deadline', limitMs: 15000 });
      expect(probed).toBe(false);
    });

    test('an unreachable Redis keeps the observed classification', async () => {
      const details = await classifyWaitTimeout(
        waitExpiry,
        { getState: () => Promise.reject(new Error('ECONNREFUSED')) },
        { workerLimitMs: 300000 },
      );
      expect(details).toEqual({ kind: 'queue_wait', limitMs: 302000 });
    });

    test('a crash is still not a timeout and is never probed', async () => {
      expect(await classifyWaitTimeout(new Error('Error from sandbox: boom'), probe('failed'), { workerLimitMs: 1 }))
        .toBeNull();
    });
  });

  test('each limit is named distinctly', () => {
    expect(describeJobTimeout({ kind: 'sandbox_run', limitMs: 1 })).toContain('sandbox run limit');
    expect(describeJobTimeout({ kind: 'worker_deadline', limitMs: 1 })).toContain('worker deadline');
    expect(describeJobTimeout({ kind: 'queue_wait', limitMs: 1 })).toContain('queue wait limit');
  });
});
