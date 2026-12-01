import { describe, expect, test } from 'bun:test';
import type { Request } from 'express';
import { buildNovaServiceUsage } from './nova-metering';
import { createJobTimeoutResult } from '../job-timeout';

function request(
  headers: Record<string, string>,
  body: { files?: unknown[] } = {},
): Request {
  return {
    body,
    get(name: string) {
      return headers[name.toLowerCase()];
    },
  } as Request;
}

const meteringHeaders = {
  'x-nova-metering-schema': '1',
  'x-nova-metering-event-id': 'event-123',
  'x-nova-metering-operation': 'execute_code',
  'x-nova-request-id': 'request-123',
};

describe('Nova service metering', () => {
  test('emits only sanitized allowlisted execution facts', () => {
    const header = buildNovaServiceUsage(
      request(meteringHeaders, { files: [{ name: 'secret-input.csv' }] }),
      200,
      {
        session_id: 'session-123',
        stdout: 'sensitive output',
        stderr: 'sensitive error',
        code: 0,
        files: [{ name: 'secret-output.xlsx' }],
      },
      Date.now() - 25,
    );

    expect(header).not.toBeNull();
    const event = JSON.parse(header ?? '{}');
    expect(event).toMatchObject({
      schemaVersion: 1,
      eventId: 'event-123',
      requestId: 'request-123',
      serviceRequestId: 'session-123',
      service: 'code_interpreter',
      operation: 'execute_code',
      outcome: 'success',
      coverage: 'measured',
      usage: { requests: 1, inputFiles: 1, outputFiles: 1 },
      source: { component: 'codeapi_gateway', adapterVersion: 1 },
    });
    expect(header).not.toContain('sensitive');
    expect(header).not.toContain('secret-input');
    expect(header).not.toContain('secret-output');
  });

  test('classifies non-zero exits and timeouts', () => {
    const failed = buildNovaServiceUsage(
      request({
        ...meteringHeaders,
        'x-nova-metering-operation': 'read_file',
      }),
      200,
      { session_id: 'session-failed', code: 2, files: [] },
      Date.now(),
    );
    const timedOut = buildNovaServiceUsage(
      request({
        ...meteringHeaders,
        'x-nova-metering-operation': 'write_file',
      }),
      200,
      { session_id: 'session-timeout', code: 124, files: [] },
      Date.now(),
    );

    expect(JSON.parse(failed ?? '{}').outcome).toBe('error');
    expect(JSON.parse(timedOut ?? '{}').outcome).toBe('timeout');
  });

  test('meters every timeout path as timeout, not error', () => {
    const outcomeFor = (body: unknown): string =>
      JSON.parse(buildNovaServiceUsage(request(meteringHeaders), 200, body, Date.now()) ?? '{}').outcome;

    /* (a) sandbox run limit, exactly as `api/src/nsjail.ts` reports it. */
    expect(
      outcomeFor({
        session_id: 'session-sandbox',
        code: 137,
        signal: 'SIGKILL',
        status: 'TO',
        message: 'Time limit exceeded',
        files: [],
      }),
    ).toBe('timeout');

    /* (b) worker deadline and (c) queue wait, via the shared translation. */
    expect(outcomeFor(createJobTimeoutResult('session-worker', { kind: 'worker_deadline', limitMs: 390000 })))
      .toBe('timeout');
    expect(outcomeFor(createJobTimeoutResult('session-queue', { kind: 'queue_wait', limitMs: 300000 })))
      .toBe('timeout');

    /* A crash with the same HTTP status stays an error. */
    expect(
      outcomeFor({ session_id: 'session-crash', code: 1, signal: null, status: null, files: [] }),
    ).toBe('error');
  });

  test('does not emit telemetry without a complete valid opt-in contract', () => {
    expect(
      buildNovaServiceUsage(request({}), 200, { code: 0 }, Date.now()),
    ).toBeNull();
    expect(
      buildNovaServiceUsage(
        request({
          ...meteringHeaders,
          'x-nova-metering-operation': 'unknown',
        }),
        200,
        { code: 0 },
        Date.now(),
      ),
    ).toBeNull();
  });
});
