import { FoundryIdentityError } from '~/auth/foundry';

/**
 * Why a provider request produced no HTTP response. A closed vocabulary for diagnostics: the
 * exception itself is never logged, since its text can carry the endpoint, headers or content.
 */
export type ProviderFailureCause =
  | 'aborted'
  | 'timeout'
  | 'authentication'
  | 'configuration'
  | 'dns'
  | 'refused'
  | 'connect_timeout'
  | 'response_timeout'
  | 'tls_handshake'
  | 'certificate'
  | 'tls'
  | 'reset'
  | 'closed'
  | 'other';

/** Node's fixed text for a peer that closes the connection before the TLS handshake completes. */
const HANDSHAKE_CLOSED = 'Client network socket disconnected before secure TLS connection';

const causesByCode: ReadonlyMap<string, ProviderFailureCause> = new Map([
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
  ['CERT_NOT_YET_VALID', 'certificate'],
  ['DEPTH_ZERO_SELF_SIGNED_CERT', 'certificate'],
  ['SELF_SIGNED_CERT_IN_CHAIN', 'certificate'],
  ['UNABLE_TO_GET_ISSUER_CERT', 'certificate'],
  ['UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'certificate'],
  ['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'certificate'],
  ['ERR_TLS_CERT_ALTNAME_INVALID', 'certificate'],
]);

/**
 * The fields read from a thrown value. Runtime errors are matched by shape, not `instanceof`:
 * `fetch` and `AbortSignal` errors can come from another realm, where that test is false.
 */
interface ThrownValue {
  name?: unknown;
  code?: unknown;
  message?: unknown;
  cause?: unknown;
}

function isThrownValue(value: unknown): value is ThrownValue {
  return typeof value === 'object' && value !== null;
}

function causeOf(error: ThrownValue): ProviderFailureCause | undefined {
  if (error instanceof FoundryIdentityError) {
    return error.kind;
  }
  if (error.name === 'AbortError') {
    return 'aborted';
  }
  if (error.name === 'TimeoutError') {
    return 'timeout';
  }
  const { code, message } = error;
  if (typeof code !== 'string') {
    return undefined;
  }
  // The handshake case shares ECONNRESET with a connection reset after the request was sent.
  if (
    code === 'ECONNRESET' &&
    typeof message === 'string' &&
    message.startsWith(HANDSHAKE_CLOSED)
  ) {
    return 'tls_handshake';
  }
  const known = causesByCode.get(code);
  if (known !== undefined) {
    return known;
  }
  return code.startsWith('ERR_TLS_') || code.startsWith('ERR_SSL_') ? 'tls' : undefined;
}

/**
 * Classifies a rejected provider fetch from the nearest recognized error in its cause chain
 * (`fetch` wraps the network error in a `TypeError`). The caller's own signal wins, since the
 * runtime reports an abort under several names. A deadline (`AbortSignal.timeout`) aborts that
 * same signal: its reason tells the two apart, so a timeout is never recorded as the user
 * cancelling.
 */
export function providerFailureCause(error: unknown, signal?: AbortSignal): ProviderFailureCause {
  if (signal?.aborted) {
    const reason: unknown = signal.reason;
    return isThrownValue(reason) && reason.name === 'TimeoutError' ? 'timeout' : 'aborted';
  }
  // Bounded, so a cyclic or very deep cause chain cannot hold the request.
  for (let depth = 0; depth < 8 && isThrownValue(error); depth++) {
    const cause = causeOf(error);
    if (cause !== undefined) {
      return cause;
    }
    error = error.cause;
  }
  return 'other';
}
