import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { FoundryIdentityError } from '~/auth/foundry';
import { providerFailureCause } from './providerFailure';

function networkError(code: string, message = 'synthetic private detail'): TypeError {
  return new TypeError('fetch failed', { cause: Object.assign(new Error(message), { code }) });
}

describe('provider failure cause', () => {
  it.each([
    ['ENOTFOUND', 'dns'],
    ['EAI_AGAIN', 'dns'],
    ['ECONNREFUSED', 'refused'],
    ['ETIMEDOUT', 'connect_timeout'],
    ['UND_ERR_CONNECT_TIMEOUT', 'connect_timeout'],
    ['UND_ERR_HEADERS_TIMEOUT', 'response_timeout'],
    ['UND_ERR_BODY_TIMEOUT', 'response_timeout'],
    ['ECONNRESET', 'reset'],
    ['EPIPE', 'reset'],
    ['UND_ERR_SOCKET', 'closed'],
    ['CERT_HAS_EXPIRED', 'certificate'],
    ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'certificate'],
    ['ERR_TLS_CERT_ALTNAME_INVALID', 'certificate'],
    ['ERR_SSL_WRONG_VERSION_NUMBER', 'tls'],
    ['ERR_TLS_HANDSHAKE_TIMEOUT', 'tls'],
    ['SOMETHING_NEW', 'other'],
  ])('maps the network code %s to %s', (code, cause) => {
    expect(providerFailureCause(networkError(code))).toBe(cause);
  });

  it('separates a handshake the peer closed from a reset after the request was sent', () => {
    const handshake = networkError(
      'ECONNRESET',
      'Client network socket disconnected before secure TLS connection was established',
    );
    expect(providerFailureCause(handshake)).toBe('tls_handshake');
    expect(providerFailureCause(networkError('ECONNRESET', 'read ECONNRESET'))).toBe('reset');
  });

  it('names the identity step that failed before any request was sent', () => {
    expect(providerFailureCause(new FoundryIdentityError('authentication', 'x'))).toBe(
      'authentication',
    );
    expect(providerFailureCause(new FoundryIdentityError('configuration', 'x'))).toBe(
      'configuration',
    );
  });

  it('reports cancellation and deadlines by name, and the caller’s cancellation first', () => {
    expect(providerFailureCause(new DOMException('aborted', 'AbortError'))).toBe('aborted');
    expect(providerFailureCause(new DOMException('timed out', 'TimeoutError'))).toBe('timeout');
    const controller = new AbortController();
    controller.abort();
    expect(providerFailureCause(networkError('ECONNRESET'), controller.signal)).toBe('aborted');
  });

  it('reports a deadline on the request signal as a timeout, not as a cancellation', async () => {
    const deadline = AbortSignal.timeout(1);
    await new Promise<void>((resolve) => {
      deadline.addEventListener('abort', () => resolve(), { once: true });
    });
    // What `fetch` rejects with for a timed-out signal is the signal's own reason.
    expect(providerFailureCause(deadline.reason, deadline)).toBe('timeout');
    expect(providerFailureCause(networkError('ECONNRESET'), deadline)).toBe('timeout');

    // A cancellation keeps its own meaning, with or without a reason.
    const cancelled = new AbortController();
    cancelled.abort();
    expect(providerFailureCause(cancelled.signal.reason, cancelled.signal)).toBe('aborted');
    const withReason = new AbortController();
    withReason.abort('user stopped');
    expect(providerFailureCause(new Error('x'), withReason.signal)).toBe('aborted');
  });

  it('never returns anything outside the vocabulary for unrecognized or hostile values', () => {
    const circular = new Error('a');
    circular.cause = new Error('b', { cause: circular });
    for (const value of [
      undefined,
      null,
      'ENOTFOUND',
      new Error('https://private.example/secret'),
      Object.assign(new Error('x'), { code: 42 }),
      Object.assign(new Error('x'), { code: 'toString' }),
      circular,
    ]) {
      expect(providerFailureCause(value)).toBe('other');
    }
  });

  it('recognizes what this runtime throws when a peer closes the TLS handshake', async () => {
    const server = net.createServer((socket) => {
      socket.on('error', () => undefined);
      socket.once('data', () => socket.destroy());
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const { port } = server.address() as AddressInfo;
      const error: unknown = await fetch(`https://127.0.0.1:${port}/`, {
        method: 'POST',
        body: '{}',
      }).then(
        () => undefined,
        (reason: unknown) => reason,
      );
      expect(providerFailureCause(error)).toBe('tls_handshake');
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
