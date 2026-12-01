import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import type {
  GuardrailLedgerMethods,
  GuardrailScanWindowRecord,
  GuardrailContextPreparationRecord,
} from '@librechat/data-schemas';
import type { TrustedStaticSpan } from '../provenance';
import type { GuardrailContext } from '../client';
import { GuardrailError } from '../errors';

/**
 * The incremental screening ledger: keyed digests, service attestations, counters,
 * status and expiry. It never stores inspected text. Every key is an HMAC under the dedicated
 * ledger secret, so stored digests cannot confirm guessed content, and every record carries a
 * MAC, so a database writer without the secret cannot forge or extend one.
 */
export type GuardrailLedgerStore = GuardrailLedgerMethods;

let store: GuardrailLedgerStore | undefined;

/** Called once by the server after the database connects. */
export function configureGuardrailLedger(methods: GuardrailLedgerStore): void {
  store = methods;
}

/** The configured ledger, or `undefined` before the database connects (nothing is reused). */
export function configuredGuardrailLedger(): GuardrailLedgerStore | undefined {
  return store;
}

export function guardrailLedger(): GuardrailLedgerStore {
  if (!store) {
    logger.error('guardrails.incremental.rejected reason=ledger_unconfigured');
    throw new GuardrailError();
  }
  return store;
}

type Part = string | number | null;

/** HMAC-SHA256 over an unambiguous encoding of the parts, as lowercase hex. */
export function keyedDigest(secret: string, parts: readonly Part[]): string {
  return createHmac('sha256', secret).update(JSON.stringify(parts)).digest('hex');
}

export function textDigest(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/**
 * Digest of a window's verified static spans, as sent with its text. Spans exempt approved
 * static text from name detection, so they decide the verdict as much as the text does.
 */
export function spansDigest(spans: readonly TrustedStaticSpan[]): string {
  return createHash('sha256')
    .update(JSON.stringify(spans.map((span) => [span.source, span.start, span.end])))
    .digest('hex');
}

export function sameDigest(left: string | null | undefined, right: string): boolean {
  if (typeof left !== 'string' || left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(left, 'utf8'), Buffer.from(right, 'utf8'));
}

/**
 * Tenant, actor, conversation, classification and Content Safety thresholds: the boundary no
 * record may cross. A window allowed, or a context prepared, under one set of thresholds is
 * never reused under another.
 *
 * Nova sends only the categories with a saved Admin Center level, so the scope binds the
 * levels as sent, each omitted category as `null`: distinct from every explicit level, even
 * `medium`, the service's fixed default (which at worst screens again, never reuses). That
 * default is service code, part of the service fingerprint that every window, preparation and
 * head key also binds; and the service binds the merged, effective levels into each
 * attestation it signs and verifies. So no record is reused across different effective levels.
 */
export function scopeKey(secret: string, context: GuardrailContext): string {
  const thresholds = context.content_safety_thresholds;
  return keyedDigest(secret, [
    'nova-guardrail-scope-v2',
    context.tenant_id,
    context.actor_id,
    context.conversation_id,
    context.classification,
    thresholds?.hate ?? null,
    thresholds?.sexual ?? null,
    thresholds?.violence ?? null,
    thresholds?.self_harm ?? null,
    // Appended only for `strict`, so records under the default stay valid; a strict record is
    // never reused under standard (where a sandbox detection only alerts) or the reverse.
    ...(context.jailbreak_policy === 'strict' ? ['jailbreak:strict'] : []),
  ]);
}

export type WindowIdentity = {
  scopeKey: string;
  fingerprint: string;
  stage: string;
  role: string;
  digest: string;
  /** spansDigest of the window's verified static spans. */
  spans: string;
};

export function windowKey(secret: string, identity: WindowIdentity): string {
  return keyedDigest(secret, [
    'nova-guardrail-window-v2',
    identity.scopeKey,
    identity.fingerprint,
    identity.stage,
    identity.role,
    identity.digest,
    identity.spans,
  ]);
}

type WindowFields = Omit<GuardrailScanWindowRecord, 'mac'>;

export function windowMac(secret: string, record: WindowFields): string {
  return keyedDigest(secret, [
    'nova-guardrail-window-record-v1',
    record.key,
    record.scopeKey,
    record.fingerprint,
    record.stage,
    record.role,
    record.characters,
    record.tokens,
    record.attestationToken,
    new Date(record.attestationExpiresAt).getTime(),
    new Date(record.expiresAt).getTime(),
  ]);
}

export function validWindow(secret: string, record: GuardrailScanWindowRecord): boolean {
  return sameDigest(record.mac, windowMac(secret, record));
}

type ReadyFields = Pick<
  GuardrailContextPreparationRecord,
  | 'key'
  | 'scopeKey'
  | 'fingerprint'
  | 'stage'
  | 'units'
  | 'windows'
  | 'characters'
  | 'preparedId'
  | 'expiresAt'
>;

export function preparationMac(secret: string, record: ReadyFields): string {
  return keyedDigest(secret, [
    'nova-guardrail-preparation-ready-v1',
    record.key,
    record.scopeKey,
    record.fingerprint,
    record.stage,
    record.units,
    record.windows,
    record.characters,
    record.preparedId ?? '',
    new Date(record.expiresAt).getTime(),
  ]);
}

export function validPreparation(
  secret: string,
  record: GuardrailContextPreparationRecord,
  now: number,
): boolean {
  return (
    record.status === 'ready' &&
    typeof record.preparedId === 'string' &&
    new Date(record.expiresAt).getTime() > now &&
    sameDigest(record.mac, preparationMac(secret, record))
  );
}

/**
 * A keyed hash chain over everything that decides what a provider sees: the scope, branch,
 * stage, service configuration, chunk plan and each unit's role, exact content and verified
 * static spans, in order.
 * Any edit, regeneration, reordering, role, tool definition, file or configuration change
 * produces a different key, so readiness never transfers between contexts.
 */
export class ManifestChain {
  private value: string;
  private units = 0;

  constructor(
    private readonly secret: string,
    head: { scopeKey: string; branch: string; stage: string; fingerprint: string; plan: string },
  ) {
    this.value = keyedDigest(secret, [
      'nova-guardrail-manifest-v2',
      head.scopeKey,
      head.branch,
      head.stage,
      head.fingerprint,
      head.plan,
    ]);
  }

  add(role: string, digest: string, spans: string): void {
    this.value = keyedDigest(this.secret, [this.value, this.units++, role, digest, spans]);
  }

  get key(): string {
    return this.value;
  }
}
