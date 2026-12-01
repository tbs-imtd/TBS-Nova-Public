import { AsyncLocalStorage } from 'async_hooks';
import { createHash, randomUUID } from 'crypto';
import type { RequestHandler } from 'express';
import type { SecurityEventInput } from './format';
import { safeSecurityId, securityIP } from './format';

interface SecurityUser {
  id?: string;
  _id?: { toString(): string };
  openidIssuer?: string;
  idOnTheSource?: string;
  provider?: string;
}
export interface SecurityRequest {
  user?: SecurityUser;
  ip?: string;
  ips?: string[];
  socket?: { remoteAddress?: string };
  securityAuditSessionId?: string;
  securityRequestId?: string;
  securityEvents?: Set<string>;
}

export function securityUserId(user?: SecurityUser): string {
  // These are persisted by verified OpenID authentication. Nova's tenantId and
  // OIDC sub are not the Entra tenant/object identity pair.
  const tenant = /^https:\/\/login\.microsoftonline\.com\/([a-f0-9-]{36})\/v2\.0\/?$/i.exec(
    user?.openidIssuer ?? '',
  )?.[1];
  if (user?.provider === 'openid' && tenant && /^[a-f0-9-]{36}$/i.test(user.idOnTheSource ?? '')) {
    return `${tenant.toLowerCase()}:${user.idOnTheSource!.toLowerCase()}`;
  }
  return safeSecurityId(user?.id ?? user?._id?.toString());
}

export const securitySessionId = (value: string) =>
  createHash('sha256').update(`nova-security-session:${value}`).digest('hex');

type SecurityEmitter = (input: SecurityEventInput) => Promise<void>;
let emitter: SecurityEmitter | undefined;
const context = new AsyncLocalStorage<SecurityRequest>();
export function runWithSecurityContext<T>(request: SecurityRequest, work: () => T): T {
  return context.run(request, work);
}
const pending = new Set<Promise<void>>();
export function configureSecurityEmitter(value?: SecurityEmitter) {
  emitter = value;
}

export function emitSecurityEvent(
  input: SecurityEventInput,
  request = context.getStore(),
): Promise<void> {
  if (!emitter) return Promise.resolve();
  if (
    input.eventName === 'audit.auth.logout' &&
    request?.securityEvents?.has('audit.auth.token_revoked')
  )
    return Promise.resolve();
  if (request) {
    request.securityEvents ??= new Set();
    request.securityEvents.add(input.eventName);
  }
  const promise = emitter({
    sessionId: request?.securityAuditSessionId,
    requestId: request?.securityRequestId,
    sourceUserId: securityUserId(request?.user),
    sourceIP: securityIP(request?.socket?.remoteAddress),
    // Express only populates ips through its configured trust-proxy function.
    forwardedIP: request?.ips?.length ? securityIP(request.ip) : '',
    ...input,
  });
  pending.add(promise);
  void promise.then(
    () => pending.delete(promise),
    () => pending.delete(promise),
  );
  return promise;
}
export async function drainSecurityEvents() {
  await Promise.allSettled([...pending]);
}
export const securityContextMiddleware: RequestHandler = (req, _res, next) => {
  const request: SecurityRequest = req;
  request.securityRequestId = randomUUID();
  context.run(request, next);
};
