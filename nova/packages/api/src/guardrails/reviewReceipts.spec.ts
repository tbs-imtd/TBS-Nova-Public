import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { logger, createModels, createMethods } from '@librechat/data-schemas';
import type { GuardrailReviewer, GuardrailReviewAuditRecord } from './reviewer';
import type { GuardrailContext, GuardrailVerdict, GuardrailServiceCall } from './client';
import type { GuardrailReviewHit } from './reviewReceipts';
import {
  guardrailEvidenceDigest,
  storeGuardrailReviewReceipt,
  GUARDRAIL_REVIEW_RECEIPT_VERSION,
} from './reviewReceipts';
import {
  guardrailReviewEvidence,
  reviewGuardrailPolicyHit,
  configureGuardrailReviewer,
} from './reviewer';
import { GuardrailError, evaluateGuardrail, withGuardrailContext } from './client';
import { scopeKey, keyedDigest, configureGuardrailLedger } from './incremental/ledger';

/**
 * Review receipts: an audited reviewer approval answers exactly the same hit again in a later
 * request (graph step, continuation or turn) without a second model call, and nothing else.
 * Synthetic text only; the guardrail service is a `fetch` stub and the reviewer a jest mock.
 */

const originalEnv = { ...process.env };
let mongoServer: MongoMemoryServer;

const baseContext: GuardrailContext = {
  actor_id: 'user-internal-id',
  tenant_id: 'tenant',
  conversation_id: 'conversation',
  correlation_id: 'correlation',
  classification: 'protected_b',
  language: 'en',
  source_ip: '',
  forwarded_ip: '',
  content_safety_thresholds: null,
};

/** A new request (fresh guardrail context and review state) in the same scope by default. */
const request = (fields: Partial<GuardrailContext> = {}): GuardrailContext => ({
  ...baseContext,
  correlation_id: randomUUID(),
  ...fields,
});

const verdictFields = {
  decision: 'block',
  findings: [{ policy: 'violence', severity: 'high', detector: 'safety_model' }],
  safety_provider: 'azure',
  model: 'azure-content-safety',
  policy_version: 'test',
  message_key: 'guardrail_blocked',
  fingerprint: 'b'.repeat(32),
};

let verdict: Record<string, unknown> = verdictFields;
let fetchSpy: jest.SpyInstance;

function setup(answer: () => string = () => '{"decision":"approve"}') {
  const order: string[] = [];
  const invoke = jest.fn<Promise<string>, Parameters<GuardrailReviewer['invoke']>>(async () => {
    order.push('review');
    return answer();
  });
  const audits: GuardrailReviewAuditRecord[] = [];
  let failAudit = false;
  const audit = jest.fn(async (record: GuardrailReviewAuditRecord) => {
    if (failAudit) {
      throw new Error('audit store unavailable');
    }
    order.push(`audit:${record.decision}`);
    audits.push(record);
  });
  let modelId = 'gpt-5.1-pb';
  configureGuardrailReviewer({
    resolve: async () => ({ modelId, supportsImages: false, invoke }),
    audit,
  });
  return {
    invoke,
    audit,
    audits,
    order,
    failAudits: (value: boolean) => (failAudit = value),
    useModel: (id: string) => (modelId = id),
  };
}

/** One request evaluating `text`; records `released` only when it was allowed to continue. */
async function run(
  order: string[],
  context: GuardrailContext,
  text: string,
  stage: 'output' | 'tool_output' = 'output',
): Promise<GuardrailError | undefined> {
  try {
    await withGuardrailContext(context, () => evaluateGuardrail(text, stage));
    order.push('released');
    return undefined;
  } catch (error) {
    if (error instanceof GuardrailError) {
      return error;
    }
    throw error;
  }
}

const receipts = () => mongoose.models.GuardrailReviewReceipt;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  createModels(mongoose);
  configureGuardrailLedger(createMethods(mongoose));
  await receipts().syncIndexes();
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  process.env.GUARDRAILS_ENABLED = 'true';
  process.env.GUARDRAILS_SERVICE_TOKEN = 'test-only-token-'.repeat(3);
  process.env.GUARDRAILS_LEDGER_SECRET = 'fake-guardrails-receipt-ledger-'.repeat(2);
  verdict = verdictFields;
  fetchSpy = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async () => Response.json({ ...verdict, incident_id: randomUUID() }));
  jest.spyOn(logger, 'warn').mockReturnValue(logger);
  jest.spyOn(logger, 'error').mockReturnValue(logger);
  await receipts().deleteMany({});
});

afterEach(() => {
  configureGuardrailReviewer(undefined);
  jest.restoreAllMocks();
  process.env = { ...originalEnv };
});

const EVIDENCE = 'Synthetic historical account of a battle, paragraph seven.';

describe('review receipts', () => {
  test('the same hit in later continuations and turns reuses one audited approval', async () => {
    const { invoke, audits, order } = setup();
    // The first graph step, three later continuations, then a later turn of the conversation.
    for (let step = 0; step < 5; step++) {
      expect(await run(order, request(), EVIDENCE)).toBeUndefined();
    }
    expect(invoke).toHaveBeenCalledTimes(1);
    // Every continuation is audited before it is released, including each reuse.
    expect(order).toEqual([
      'review',
      ...Array.from({ length: 5 }, () => ['audit:approved', 'released']).flat(),
    ]);
    expect(audits.map((record) => record.decision)).toEqual(Array(5).fill('approved'));
    expect(new Set(audits.map((record) => record.guardrailResult.incidentId)).size).toBe(5);
    // One receipt: keyed digests, the approving event and an expiry. Never content.
    const stored = await receipts().find({}).lean();
    expect(stored).toHaveLength(1);
    expect(stored[0].auditEventId).toBe(audits[0].eventId);
    expect(JSON.stringify(stored)).not.toContain('battle');
    expect(new Date(stored[0].expiresAt).getTime()).toBeLessThanOrEqual(Date.now() + 86_400_000);
  });

  test.each([
    ['changed content', { text: `${EVIDENCE} Paragraph eight.` }],
    ['another stage (purpose)', { stage: 'tool_output' as const }],
    ['another actor', { context: { actor_id: 'other-user-id' } }],
    ['another tenant', { context: { tenant_id: 'other-tenant' } }],
    ['another conversation', { context: { conversation_id: 'other-conversation' } }],
    ['another classification', { context: { classification: 'unclassified' as const } }],
    [
      'changed Content Safety thresholds',
      { context: { content_safety_thresholds: { violence: 'low' as const } } },
    ],
    ['another service configuration', { verdict: { fingerprint: 'c'.repeat(32) } }],
    ['another policy version', { verdict: { policy_version: 'test-2' } }],
    [
      'a changed severity',
      {
        verdict: {
          findings: [{ policy: 'violence', severity: 'warning', detector: 'safety_model' }],
        },
      },
    ],
    [
      'an added rule',
      {
        verdict: {
          findings: [
            ...verdictFields.findings,
            { policy: 'hate', severity: 'high', detector: 'safety_model' },
          ],
        },
      },
    ],
    ['another reviewer model', { model: 'gpt-6-pb' }],
  ])('%s is a different hit, reviewed again', async (_label, change) => {
    const { invoke, order, useModel } = setup();
    expect(await run(order, request(), EVIDENCE)).toBeUndefined();
    expect(invoke).toHaveBeenCalledTimes(1);
    const changed = change as {
      text?: string;
      stage?: 'tool_output';
      context?: Partial<GuardrailContext>;
      verdict?: Record<string, unknown>;
      model?: string;
    };
    verdict = { ...verdictFields, ...changed.verdict };
    if (changed.model) {
      useModel(changed.model);
    }
    expect(
      await run(order, request(changed.context), changed.text ?? EVIDENCE, changed.stage),
    ).toBeUndefined();
    expect(invoke).toHaveBeenCalledTimes(2);
    // The changed hit's own approval is a second, separate receipt.
    expect(await receipts().countDocuments({})).toBe(2);
  });

  test('an upheld or unavailable decision leaves no receipt', async () => {
    let answer = '{"decision":"uphold"}';
    const { invoke, order } = setup(() => answer);
    expect((await run(order, request(), EVIDENCE))?.guardrail.guardrailReview).toEqual({
      decision: 'upheld',
    });
    answer = 'not json';
    expect((await run(order, request(), EVIDENCE))?.guardrail.guardrailReview).toEqual({
      decision: 'unavailable',
    });
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(await receipts().countDocuments({})).toBe(0);
  });

  test('a reuse whose audit fails is never released', async () => {
    const { invoke, order, failAudits } = setup();
    expect(await run(order, request(), EVIDENCE)).toBeUndefined();
    failAudits(true);
    const error = await run(order, request(), EVIDENCE);
    expect(error?.guardrail.guardrailReview).toEqual({ decision: 'unavailable' });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(order.filter((entry) => entry === 'released')).toHaveLength(1);
  });

  test('an approval whose audit fails leaves no receipt', async () => {
    const { invoke, order, failAudits } = setup();
    failAudits(true);
    expect((await run(order, request(), EVIDENCE))?.guardrail.guardrailReview).toEqual({
      decision: 'unavailable',
    });
    failAudits(false);
    expect(await run(order, request(), EVIDENCE)).toBeUndefined();
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  test.each([
    ['a forged MAC', { mac: 'f'.repeat(64) }],
    ['an extended expiry', { expiresAt: new Date(Date.now() + 7 * 86_400_000) }],
    ['another audit event', { auditEventId: randomUUID() }],
  ])('a receipt with %s keeps the block and is never approved', async (_label, tamper) => {
    const { invoke, order } = setup();
    expect(await run(order, request(), EVIDENCE)).toBeUndefined();
    await receipts().collection.updateMany({}, { $set: tamper });
    const error = await run(order, request(), EVIDENCE);
    expect(error?.code).toBe('guardrail_blocked');
    expect(error?.guardrail.guardrailReview).toEqual({ decision: 'unavailable' });
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      'guardrails.review.rejected reason=invalid_receipt stage=output',
    );
  });

  test('an expired receipt is not reused; the reviewer decides again', async () => {
    const { invoke, order } = setup();
    expect(await run(order, request(), EVIDENCE)).toBeUndefined();
    await receipts().collection.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1) } });
    expect(await run(order, request(), EVIDENCE)).toBeUndefined();
    expect(invoke).toHaveBeenCalledTimes(2);
    // The expired record was replaced by the new approval's receipt.
    expect(await receipts().countDocuments({ expiresAt: { $gt: new Date() } })).toBe(1);
  });

  test('without a configured ledger secret nothing is stored or reused', async () => {
    delete process.env.GUARDRAILS_LEDGER_SECRET;
    const { invoke, order } = setup();
    expect(await run(order, request(), EVIDENCE)).toBeUndefined();
    expect(await run(order, request(), EVIDENCE)).toBeUndefined();
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(await receipts().countDocuments({})).toBe(0);
  });

  test('provider content filter blocks are never reviewed or answered by a receipt', async () => {
    const { invoke, order } = setup();
    expect(await run(order, request(), EVIDENCE)).toBeUndefined();
    verdict = { ...verdictFields, findings: [], reason: 'azure_content_filter' };
    const error = await run(order, request(), EVIDENCE);
    expect(error?.code).toBe('guardrail_blocked');
    expect(error?.guardrail.guardrailReview).toBeUndefined();
    expect(invoke).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  test('an approval receipt issued for flattened (v1) reviewer evidence is never reused', async () => {
    const { invoke, order } = setup();
    expect(await run(order, request(), EVIDENCE)).toBeUndefined();
    const [stored] = await receipts().find({}).lean();
    const body = { text: EVIDENCE };
    const secret = process.env.GUARDRAILS_LEDGER_SECRET ?? '';
    // A replica of the receipt identity; checked against the stored key so it cannot drift.
    const keyFor = (version: string) =>
      keyedDigest(secret, [
        version,
        scopeKey(secret, request()),
        verdictFields.fingerprint,
        verdictFields.policy_version,
        verdictFields.model,
        null,
        verdictFields.safety_provider,
        'output',
        '/v1/evaluate',
        JSON.stringify(['violence']),
        JSON.stringify([['violence', 'high', 'safety_model']]),
        null,
        null,
        'gpt-5.1-pb',
        guardrailEvidenceDigest({ path: '/v1/evaluate', body }),
      ]);
    expect(keyFor(GUARDRAIL_REVIEW_RECEIPT_VERSION)).toBe(stored.key);
    // The same hit and evidence digest, approved and correctly signed under the v1 semantics.
    const legacy = keyFor('nova-guardrail-review-receipt-v1');
    const mac = keyedDigest(secret, [
      'nova-guardrail-review-receipt-record-v1',
      legacy,
      stored.scopeKey,
      stored.fingerprint,
      stored.stage,
      stored.auditEventId,
      new Date(stored.expiresAt).getTime(),
    ]);
    await receipts().collection.updateMany({}, { $set: { key: legacy, mac } });

    expect(await run(order, request(), EVIDENCE)).toBeUndefined();
    expect(invoke).toHaveBeenCalledTimes(2);
  });

  test('evidence the reviewer cannot represent is never answered by a receipt, even a valid one', async () => {
    const { invoke, audits } = setup();
    const context = request();
    const call: GuardrailServiceCall = {
      path: '/v1/evaluate',
      body: { text: EVIDENCE, verified_by: 'service' },
    };
    const blocked = { ...verdictFields, incident_id: randomUUID() } as GuardrailVerdict;
    const hit: GuardrailReviewHit = {
      context,
      stage: 'output',
      call,
      verdict: blocked,
      rules: ['violence'],
      modelId: 'gpt-5.1-pb',
      evidence: guardrailEvidenceDigest(call),
    };
    await storeGuardrailReviewReceipt(hit, randomUUID());
    expect(await receipts().countDocuments({})).toBe(1);

    expect(await reviewGuardrailPolicyHit(context, 'output', call, blocked)).toBe('unavailable');
    expect(invoke).not.toHaveBeenCalled();
    expect(audits.map((record) => record.decision)).toEqual(['unavailable']);
    expect(logger.warn).toHaveBeenCalledWith(
      'guardrails.review.unavailable reason=not_reviewable stage=output',
    );
    const logged = JSON.stringify([
      jest.mocked(logger.warn).mock.calls,
      jest.mocked(logger.error).mock.calls,
    ]);
    expect(logged).not.toContain('battle');
  });
});

describe('evidence identity', () => {
  const segment = (unit: number, text: string, token: string) => ({
    role: 'user',
    unit,
    text,
    attestation: { token, expires_at: 1 },
  });

  test('review excerpts are the same evidence whatever their attestation or absolute position', () => {
    const first = guardrailEvidenceDigest({
      path: '/v1/review',
      body: { partial: true, segments: [segment(2, 'a', 'x'), segment(4, 'b', 'y')] },
    });
    expect(
      guardrailEvidenceDigest({
        path: '/v1/review',
        body: { partial: true, segments: [segment(7, 'a', 'z'), segment(9, 'b', 'w')] },
      }),
    ).toBe(first);
    // Another spacing, order, text or completeness is other evidence.
    for (const segments of [
      [segment(2, 'a', 'x'), segment(3, 'b', 'y')],
      [segment(2, 'b', 'x'), segment(4, 'a', 'y')],
      [segment(2, 'a', 'x'), segment(4, 'b!', 'y')],
    ]) {
      expect(
        guardrailEvidenceDigest({ path: '/v1/review', body: { partial: true, segments } }),
      ).not.toBe(first);
    }
    expect(
      guardrailEvidenceDigest({
        path: '/v1/review',
        body: { partial: false, segments: [segment(2, 'a', 'x'), segment(4, 'b', 'y')] },
      }),
    ).not.toBe(first);
  });

  test('an evaluation is identified by every field sent with its text', () => {
    const body = { text: 'a', scan: 'chunk', role: 'user' };
    const digest = guardrailEvidenceDigest({ path: '/v1/evaluate', body });
    expect(guardrailEvidenceDigest({ path: '/v1/evaluate', body: { ...body } })).toBe(digest);
    for (const changed of [
      { ...body, role: 'tool' },
      { ...body, scan: 'whole' },
      { ...body, trusted_static_spans: [{ source: 's', start: 0, end: 1 }] },
    ]) {
      expect(guardrailEvidenceDigest({ path: '/v1/evaluate', body: changed })).not.toBe(digest);
    }
  });

  test('provider input chunks are reviewable evidence', () => {
    expect(
      guardrailReviewEvidence('input', {
        path: '/v1/evaluate',
        body: { text: 'chunk', scan: 'chunk', role: 'user' },
      }),
    ).toMatchObject({ evidence: { kind: 'evaluation', text: 'chunk', role: 'user' } });
  });
});
