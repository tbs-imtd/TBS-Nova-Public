import { createHash } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import type { GuardrailReviewReceiptRecord } from '@librechat/data-schemas';
import type { GuardrailStage } from 'librechat-data-provider';
import type { GuardrailContext, GuardrailServiceCall, GuardrailVerdict } from './client';
import { scopeKey, sameDigest, keyedDigest, configuredGuardrailLedger } from './incremental/ledger';
import { guardrailIncrementalSettings } from './incremental/settings';

/**
 * Durable receipts of audited reviewer approvals, so the identical guardrail policy hit is not
 * sent to the reviewer model again in a later graph step, continuation or turn.
 *
 * A receipt never exempts content from screening: the guardrail service still evaluates every
 * request in full, with every detector. A receipt only answers the second-line question for a
 * hit the service raised again, and only when everything that decided the first answer is
 * byte-identical: the exact evidence (text, role, verified spans, images, structural parts, or
 * the ordered review excerpts), the stage (purpose), the findings and their rules, severities
 * and detectors, the service configuration fingerprint, policy version and evaluator identity,
 * the reviewer model, and the scope (tenant, actor, conversation, classification, Content
 * Safety thresholds and jailbreak policy). Anything else is a different hit and is reviewed
 * again; new or changed content is never covered by an earlier approval.
 *
 * Records hold keyed digests, the approving audit event id and an expiry: never content. Keys
 * and MACs use the incremental ledger secret, so a database writer without it can neither forge
 * nor extend a receipt, and stored digests cannot confirm guessed content. A record that fails
 * its MAC keeps the block (`unavailable`), for investigation. Receipts are immutable: a reuse
 * never extends one.
 */

/** Receipts never outlive this, whatever the ledger retention. */
export const GUARDRAIL_REVIEW_RECEIPT_MAX_SECONDS = 86_400;

/**
 * Versions what an approval meant, with the reviewer evidence and prompt it was given. v2: the
 * reviewer receives the evaluation's structure (input parts, verified, document and origin
 * spans, image offsets) instead of flattened text, so a v1 approval, given less evidence for
 * the same digest, never answers a hit again.
 */
export const GUARDRAIL_REVIEW_RECEIPT_VERSION = 'nova-guardrail-review-receipt-v2';
const RECEIPT_RECORD_VERSION = 'nova-guardrail-review-receipt-record-v1';

type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

/** JSON with object keys sorted, so equal evidence always encodes the same. */
function canonical(value: unknown): Json {
  if (Array.isArray(value)) {
    return value.map(canonical);
  }
  if (value != null && typeof value === 'object') {
    const out: { [key: string]: Json } = {};
    for (const key of Object.keys(value).sort()) {
      const field = (value as Record<string, unknown>)[key];
      if (field !== undefined) {
        out[key] = canonical(field);
      }
    }
    return out;
  }
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Digest of the exact evidence of one service call. For an evaluation this is the whole body:
 * every field decides the verdict. For a contextual review, each excerpt's role, text and
 * verified spans in order, their unit positions relative to the first excerpt, and whether the
 * review is partial; the service's attestation tokens (renewed when a chunk is screened again)
 * and the absolute unit positions (shifted by later turns) are not evidence.
 */
export function guardrailEvidenceDigest(call: GuardrailServiceCall): string {
  let evidence: unknown = call.body;
  if (call.path === '/v1/review' && Array.isArray(call.body.segments)) {
    const segments = call.body.segments.filter(isRecord);
    const base = typeof segments[0]?.unit === 'number' ? segments[0].unit : 0;
    evidence = {
      partial: call.body.partial === true,
      segments: segments.map((segment) => ({
        role: segment.role,
        offset: typeof segment.unit === 'number' ? segment.unit - base : null,
        text: segment.text,
        trusted_static_spans: segment.trusted_static_spans ?? [],
      })),
    };
  }
  return createHash('sha256')
    .update(JSON.stringify([call.path, canonical(evidence)]))
    .digest('hex');
}

/** One policy hit as decided by one reviewer: everything a receipt binds. */
export type GuardrailReviewHit = {
  context: GuardrailContext;
  stage: GuardrailStage;
  call: GuardrailServiceCall;
  verdict: GuardrailVerdict;
  rules: readonly string[];
  modelId: string;
  /** `guardrailEvidenceDigest(call)`. */
  evidence: string;
};

/** Findings in a fixed order, so the same risk always encodes the same. */
function findingsIdentity(verdict: GuardrailVerdict): string {
  return JSON.stringify(
    verdict.findings
      .map((finding) => [finding.policy, finding.severity, finding.detector ?? null])
      .sort((left, right) => JSON.stringify(left).localeCompare(JSON.stringify(right))),
  );
}

type ReceiptBinding = { secret: string; scope: string; fingerprint: string; key: string };

/** The receipt identity of a hit, or `undefined` when no receipt can be bound to it. */
function receiptBinding(hit: GuardrailReviewHit): ReceiptBinding | undefined {
  const fingerprint = hit.verdict.fingerprint;
  // Without the service's configuration identity, a later hit could come from another policy.
  if (!fingerprint || !configuredGuardrailLedger()) {
    return undefined;
  }
  let secret: string;
  try {
    secret = guardrailIncrementalSettings().ledgerSecret;
  } catch {
    return undefined;
  }
  const scope = scopeKey(secret, hit.context);
  const { verdict } = hit;
  const key = keyedDigest(secret, [
    GUARDRAIL_REVIEW_RECEIPT_VERSION,
    scope,
    fingerprint,
    verdict.policy_version,
    verdict.model,
    verdict.model_version ?? null,
    verdict.safety_provider,
    hit.stage,
    hit.call.path,
    JSON.stringify(hit.rules),
    findingsIdentity(verdict),
    verdict.block_scope ?? null,
    verdict.block_origin ?? null,
    hit.modelId,
    hit.evidence,
  ]);
  return { secret, scope, fingerprint, key };
}

function receiptMac(secret: string, record: Omit<GuardrailReviewReceiptRecord, 'mac'>): string {
  return keyedDigest(secret, [
    RECEIPT_RECORD_VERSION,
    record.key,
    record.scopeKey,
    record.fingerprint,
    record.stage,
    record.auditEventId,
    new Date(record.expiresAt).getTime(),
  ]);
}

export type GuardrailReviewReceiptLookup =
  | { status: 'none' }
  | { status: 'valid'; auditEventId: string }
  /** A stored record for this exact hit that Nova did not write: keep the block. */
  | { status: 'invalid' };

/**
 * The audited approval of exactly this hit, if one is stored and verifies. A ledger that cannot
 * be read means no receipt (the reviewer decides again); a record that does not verify is
 * `invalid`, never a reason to approve.
 */
export async function findGuardrailReviewReceipt(
  hit: GuardrailReviewHit,
): Promise<GuardrailReviewReceiptLookup> {
  const binding = receiptBinding(hit);
  const store = configuredGuardrailLedger();
  if (!binding || !store) {
    return { status: 'none' };
  }
  const now = Date.now();
  let record: GuardrailReviewReceiptRecord | null;
  try {
    record = await store.findGuardrailReviewReceipt({
      key: binding.key,
      scopeKey: binding.scope,
      fingerprint: binding.fingerprint,
      now: new Date(now),
    });
  } catch {
    logger.warn(`guardrails.review.receipt_unavailable stage=${hit.stage}`);
    return { status: 'none' };
  }
  if (!record) {
    return { status: 'none' };
  }
  const expiresAt = new Date(record.expiresAt).getTime();
  if (
    !sameDigest(record.key, binding.key) ||
    !sameDigest(record.scopeKey, binding.scope) ||
    record.fingerprint !== binding.fingerprint ||
    record.stage !== hit.stage ||
    typeof record.auditEventId !== 'string' ||
    !(expiresAt > now) ||
    // Nova never issues a receipt for longer; a later expiry was not written by Nova.
    expiresAt > now + GUARDRAIL_REVIEW_RECEIPT_MAX_SECONDS * 1000 ||
    !sameDigest(record.mac, receiptMac(binding.secret, record))
  ) {
    logger.error(`guardrails.review.rejected reason=invalid_receipt stage=${hit.stage}`);
    return { status: 'invalid' };
  }
  return { status: 'valid', auditEventId: record.auditEventId };
}

/**
 * Records the audited approval of `hit`. Called only after the approval's audit record was
 * stored. Best effort: a receipt that cannot be stored only means the next identical hit is
 * reviewed again.
 */
export async function storeGuardrailReviewReceipt(
  hit: GuardrailReviewHit,
  auditEventId: string,
): Promise<void> {
  const binding = receiptBinding(hit);
  const store = configuredGuardrailLedger();
  if (!binding || !store) {
    return;
  }
  try {
    const seconds = Math.min(
      guardrailIncrementalSettings().retentionSeconds,
      GUARDRAIL_REVIEW_RECEIPT_MAX_SECONDS,
    );
    const fields = {
      key: binding.key,
      scopeKey: binding.scope,
      fingerprint: binding.fingerprint,
      stage: hit.stage,
      auditEventId,
      expiresAt: new Date(Date.now() + seconds * 1000),
    };
    await store.insertGuardrailReviewReceipt(
      { ...fields, mac: receiptMac(binding.secret, fields) },
      new Date(),
    );
  } catch {
    logger.warn(`guardrails.review.receipt_failed stage=${hit.stage}`);
  }
}
