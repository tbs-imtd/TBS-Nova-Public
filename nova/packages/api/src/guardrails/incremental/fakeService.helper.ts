/**
 * An in-process stand-in for the guardrail service's HTTP contract, for Nova-side tests of the
 * incremental screening. It signs and verifies chunk attestations exactly as the service does
 * (services/guardrails/nova_guardrails/attestation.py): HMAC over the scope, stage, role,
 * configuration fingerprint, text digest, verified static spans, effective Content Safety
 * thresholds and expiry. Decisions come from test callbacks.
 */
import { randomUUID, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import Tokenizer from '~/utils/tokenizer';

export type FakeContext = {
  actor_id: string;
  tenant_id: string;
  conversation_id: string;
  classification: string;
  content_safety_thresholds?: Record<string, string>;
};

/** The service's fixed-order label of the effective levels; absent levels are its medium default. */
function thresholdsLabel(context: FakeContext): string {
  const levels = context.content_safety_thresholds ?? {};
  return ['hate', 'self_harm', 'sexual', 'violence']
    .map((key) => `${key}:${levels[key] ?? 'medium'}`)
    .join(',');
}

export type FakeSpan = { source: string; start: number; end: number };
export type ChunkCall = {
  text: string;
  role: string;
  stage: string;
  context: FakeContext;
  spans: FakeSpan[];
};
export type ReviewSegment = { role: string; unit: number; text: string };
export type ReviewCall = { segments: ReviewSegment[]; partial: boolean; context: FakeContext };
export type Decision = 'allow' | 'block' | 'error' | 'forbidden' | 'rate_limited' | 'invalid';

export type FakeServiceOptions = {
  fingerprint: string;
  /** The attestation signing key; the real service binds its identity into the fingerprint. */
  secret: string;
  maxTextCharacters: number;
  maxInputTokens: number | null;
  /** Published `joint_window_units`; undefined models a service that does not publish it. */
  jointWindowUnits: number | undefined;
  ttlSeconds: number;
  /** `parts`: whether the evaluation carried structural input parts. */
  decideWhole: (text: string, stage: string, parts: boolean) => Decision;
  decideChunk: (call: ChunkCall) => Decision;
  decideReview: (call: ReviewCall) => Decision;
  prepared: () => 'ok' | 'error';
  incremental: boolean;
};

const SECRET = 'fake-service-attestation-secret-0123456789';

/** Each classification's evaluator identity, as the service reports it in capabilities. */
export const FAKE_EVALUATOR_PROFILES = {
  unclassified: {
    model: 'gpt-6-luna',
    safety_provider: 'azure',
    model_version: '2026-09-22',
    reasoning_effort: 'low',
  },
  protected_b: {
    model: 'gpt-5.1',
    safety_provider: 'azure',
    model_version: '2025-11-13',
    reasoning_effort: 'none',
  },
} as const;

function digest(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function attestationToken(
  secret: string,
  fingerprint: string,
  context: FakeContext,
  stage: string,
  role: string,
  text: string,
  spans: FakeSpan[],
  expiresAt: number,
): string {
  const payload = JSON.stringify([
    'nova-guardrail-attestation-v3',
    fingerprint,
    context.tenant_id,
    context.actor_id,
    context.conversation_id,
    context.classification,
    stage,
    role,
    digest(text),
    digest(JSON.stringify(spans.map((span) => [span.source, span.start, span.end]))),
    thresholdsLabel(context),
    expiresAt,
  ]);
  return createHmac('sha256', secret).update(payload).digest('base64url');
}

export class FakeGuardrailService {
  readonly wholes: Array<{ text: string; stage: string; parts: boolean }> = [];
  readonly chunks: ChunkCall[] = [];
  readonly reviews: ReviewCall[] = [];
  readonly preparedCalls: Array<Record<string, unknown>> = [];
  /** Evaluations sent to the evaluator although their text exceeded its input token budget. */
  readonly overBudget: Array<{ stage: string; scan: 'whole' | 'chunk' }> = [];
  readonly options: FakeServiceOptions;
  capabilityCalls = 0;
  /** Unix seconds; tests move it to expire attestations. */
  now = () => Math.floor(Date.now() / 1000);

  constructor(options: Partial<FakeServiceOptions> = {}) {
    this.options = {
      fingerprint: '0123456789abcdef0123456789abcdef',
      secret: SECRET,
      maxTextCharacters: 64_000,
      maxInputTokens: 272_000,
      jointWindowUnits: undefined,
      ttlSeconds: 86_400,
      decideWhole: () => 'allow',
      decideChunk: () => 'allow',
      decideReview: () => 'allow',
      prepared: () => 'ok',
      incremental: true,
      ...options,
    };
  }

  /** The classification of the evaluation being answered; its evaluator is named. */
  private classification: keyof typeof FAKE_EVALUATOR_PROFILES = 'protected_b';

  verdict(decision: 'allow' | 'block' | 'error', extra: Record<string, unknown> = {}) {
    return {
      decision,
      findings:
        decision === 'block'
          ? [{ policy: 'violence', severity: 'high', detector: 'safety_model' }]
          : [],
      policy_version: 'test-v1',
      ...FAKE_EVALUATOR_PROFILES[this.classification],
      incident_id: decision === 'allow' ? null : randomUUID(),
      message_key: { allow: null, block: 'guardrail_harm', error: 'guardrail_unavailable' }[
        decision
      ],
      evaluation_ms: 1,
      reason: null,
      fingerprint: this.options.fingerprint,
      attestation: null,
      ...extra,
    };
  }

  private respond(decision: Decision, attest?: () => { token: string; expires_at: number }) {
    if (decision === 'forbidden') {
      return Response.json({ error: 'unauthorized' }, { status: 401 });
    }
    if (decision === 'rate_limited' || decision === 'error') {
      // The service reports evaluator failures (403, 429, timeouts) as content-free errors.
      return Response.json(this.verdict('error'), { status: 503 });
    }
    if (decision === 'invalid') {
      return Response.json({ decision: 'allow', findings: 'none' });
    }
    if (decision === 'block') {
      return Response.json(this.verdict('block'));
    }
    return Response.json(this.verdict('allow', attest ? { attestation: attest() } : {}));
  }

  handle(url: URL, body: Record<string, unknown> | undefined): Response {
    const classification = (body?.context as FakeContext | undefined)?.classification;
    this.classification = classification === 'unclassified' ? 'unclassified' : 'protected_b';
    switch (url.pathname) {
      case '/v1/capabilities':
        this.capabilityCalls++;
        return Response.json({
          fingerprint: this.options.fingerprint,
          policy_version: 'test-v1',
          safety_provider: 'azure',
          profiles: FAKE_EVALUATOR_PROFILES,
          max_text_characters: this.options.maxTextCharacters,
          max_input_tokens: this.options.maxInputTokens,
          incremental: this.options.incremental,
          attestation_ttl_seconds: this.options.ttlSeconds,
          max_review_segments: 256,
          ...(this.options.jointWindowUnits != null
            ? { joint_window_units: this.options.jointWindowUnits }
            : {}),
        });
      case '/v1/evaluate': {
        const text = String(body?.text ?? '');
        const stage = String(body?.stage);
        const context = body?.context as FakeContext;
        if (text.length > this.options.maxTextCharacters) {
          return Response.json({ error: 'text_limit' }, { status: 413 });
        }
        const budget = this.options.maxInputTokens;
        // The evaluator's tokenizer decides fit after the text was sent to it; a byte-level
        // token holds at least one UTF-8 byte, so smaller texts are not counted.
        if (
          budget != null &&
          Buffer.byteLength(text, 'utf8') > budget &&
          Tokenizer.getExactTokenCount(text, 'o200k_base') > budget
        ) {
          this.overBudget.push({ stage, scan: body?.scan === 'chunk' ? 'chunk' : 'whole' });
          return Response.json(
            this.verdict('error', { reason: 'text_limit', failure_reason: 'context_limit' }),
            { status: 503 },
          );
        }
        if (body?.scan !== 'chunk') {
          const parts = Array.isArray(body?.input_parts) && body.input_parts.length > 0;
          this.wholes.push({ text, stage, parts });
          return this.respond(this.options.decideWhole(text, stage, parts));
        }
        const call = {
          text,
          role: String(body.role),
          stage,
          context,
          spans: (body.trusted_static_spans as FakeSpan[] | undefined) ?? [],
        };
        this.chunks.push(call);
        return this.respond(this.options.decideChunk(call), () => {
          const expires_at = this.now() + this.options.ttlSeconds;
          return {
            token: attestationToken(
              this.options.secret,
              this.options.fingerprint,
              context,
              stage,
              call.role,
              text,
              call.spans,
              expires_at,
            ),
            expires_at,
          };
        });
      }
      case '/v1/review': {
        const context = body?.context as FakeContext;
        const segments = body?.segments as Array<
          ReviewSegment & {
            trusted_static_spans?: FakeSpan[];
            attestation: { token: string; expires_at: number };
          }
        >;
        const now = this.now();
        const verified = segments.every((segment) => {
          const expected = attestationToken(
            this.options.secret,
            this.options.fingerprint,
            context,
            String(body?.stage),
            segment.role,
            segment.text,
            segment.trusted_static_spans ?? [],
            segment.attestation.expires_at,
          );
          return (
            now < segment.attestation.expires_at &&
            segment.attestation.expires_at <= now + this.options.ttlSeconds &&
            expected.length === segment.attestation.token.length &&
            timingSafeEqual(Buffer.from(expected), Buffer.from(segment.attestation.token))
          );
        });
        if (!verified) {
          return Response.json({ error: 'unverified_excerpt' }, { status: 409 });
        }
        const call = {
          segments: segments.map(({ role, unit, text }) => ({ role, unit, text })),
          partial: Boolean(body?.partial),
          context,
        };
        this.reviews.push(call);
        return this.respond(this.options.decideReview(call));
      }
      case '/v1/prepared': {
        this.preparedCalls.push(body ?? {});
        if (this.options.prepared() === 'error') {
          return Response.json({ error: 'audit_unavailable' }, { status: 503 });
        }
        return Response.json({ prepared_id: randomUUID(), fingerprint: body?.fingerprint });
      }
      default:
        return Response.json({ error: 'not_found' }, { status: 404 });
    }
  }

  /** Installs this service behind `fetch` for the guardrail origin only. */
  install(): jest.SpyInstance {
    const original = globalThis.fetch;
    return jest.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
      if (url.origin !== 'http://guardrails:8090') {
        return original(input, init);
      }
      const raw = typeof init?.body === 'string' ? init.body : undefined;
      return this.handle(url, raw ? (JSON.parse(raw) as Record<string, unknown>) : undefined);
    });
  }
}

/** Exact-text digest helper for coverage assertions. */
export function sha256(text: string): string {
  return digest(text);
}
