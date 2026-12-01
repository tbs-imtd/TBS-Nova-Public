import { afterEach, describe, expect, test } from 'bun:test';
import { isAbsentSessionObject } from './expired-file';
import { INTERNAL_SERVICE_TOKEN_HEADER } from '../internal-service-auth';

const sessionId = 'session_id-1234567890';
const fileId = 'file_id-1234567890123';
const oldToken = process.env.CODEAPI_INTERNAL_SERVICE_TOKEN;
let server: ReturnType<typeof Bun.serve> | undefined;

afterEach(() => {
  server?.stop(true);
  server = undefined;
  if (oldToken === undefined) {
    delete process.env.CODEAPI_INTERNAL_SERVICE_TOKEN;
  } else {
    process.env.CODEAPI_INTERNAL_SERVICE_TOKEN = oldToken;
  }
});

describe('expired session deletion', () => {
  test.each([200, 404])(
    'only confirms absence on an authenticated storage 404 (%d)',
    async (status) => {
      process.env.CODEAPI_INTERNAL_SERVICE_TOKEN = 'test-internal-token';
      let receivedPath = '';
      const receivedTokens: Array<string | null> = [];
      server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch(request) {
          receivedPath = new URL(request.url).pathname;
          receivedTokens.push(
            request.headers.get(INTERNAL_SERVICE_TOKEN_HEADER),
          );
          return new Response('{}', { status });
        },
      });
      expect(
        await isAbsentSessionObject(
          server.url.toString(),
          sessionId,
          fileId,
          'DELETE',
          null,
        ),
      ).toBe(status === 404);
      expect(receivedPath).toBe(
        `/sessions/${sessionId}/objects/${fileId}/metadata`,
      );
      expect(receivedTokens).toEqual(['test-internal-token']);
    },
  );

  test.each([401, 403, 500, 302])(
    'does not mistake a storage failure or redirect for absence (%d)',
    async (status) => {
      server = Bun.serve({
        port: 0,
        hostname: '127.0.0.1',
        fetch() {
          return new Response('', {
            status,
            headers: { Location: 'http://127.0.0.1:1/' },
          });
        },
      });
      await expect(
        isAbsentSessionObject(
          server.url.toString(),
          sessionId,
          fileId,
          'DELETE',
          null,
        ),
      ).rejects.toThrow();
    },
  );

  test('does not probe storage for reads, mismatched ownership, or session-wide operations', async () => {
    const unavailable = 'http://127.0.0.1:1';
    expect(
      await isAbsentSessionObject(unavailable, sessionId, fileId, 'GET', null),
    ).toBe(false);
    expect(
      await isAbsentSessionObject(
        unavailable,
        sessionId,
        fileId,
        'DELETE',
        'another-tenant:user:owner',
      ),
    ).toBe(false);
    expect(
      await isAbsentSessionObject(
        unavailable,
        sessionId,
        undefined,
        'DELETE',
        null,
      ),
    ).toBe(false);
  });

  test('bounds an unresponsive storage lookup', async () => {
    server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch() {
        return new Promise<Response>(() => {});
      },
    });
    await expect(
      isAbsentSessionObject(
        server.url.toString(),
        sessionId,
        fileId,
        'DELETE',
        null,
      ),
    ).rejects.toMatchObject({ code: 'ECONNABORTED' });
  }, 10000);

  test('retains network failures for retry', async () => {
    await expect(
      isAbsentSessionObject(
        'http://127.0.0.1:1',
        sessionId,
        fileId,
        'DELETE',
        null,
      ),
    ).rejects.toThrow();
  });
});
