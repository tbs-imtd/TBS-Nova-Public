import { describe, expect, test } from 'bun:test';
import { SessionFilesError } from './runtime-session/files';
import { JobTimeoutError, jobTimeoutFromFailure } from './job-timeout';
import { workerDeadlineFailure } from './worker-error';

describe('workerDeadlineFailure', () => {
  test('preserves a typed input-delivery abort when the shared deadline also fired', () => {
    const failure = workerDeadlineFailure(
      new SessionFilesError(
        'SESSION_INPUT_ABORTED',
        'Session input delivery aborted'
      ),
      true,
      300_000
    );

    expect(failure?.message).toBe(
      'SESSION_INPUT_ABORTED: Session input delivery aborted'
    );
  });

  test('preserves Nova timeout details across worker failure serialization', () => {
    const failure = workerDeadlineFailure(
      new Error('unrelated failure'),
      true,
      300_000
    );

    expect(failure).toBeInstanceOf(JobTimeoutError);
    expect(jobTimeoutFromFailure(failure?.message)).toEqual({
      kind: 'worker_deadline',
      limitMs: 300_000,
    });
  });

  test('leaves non-deadline failures for the remaining worker classifiers', () => {
    expect(
      workerDeadlineFailure(new Error('unrelated failure'), false, 300_000)
    ).toBeUndefined();
  });
});
