import { z } from 'zod';
import { createHash, randomUUID } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  guardrailBlockOriginSchema,
  GUARDRAIL_REVIEW_MAX_APPROVALS,
} from 'librechat-data-provider';
import type {
  GuardrailReviewDecision,
  GuardrailReviewEvent,
  GuardrailStage,
} from 'librechat-data-provider';
import type { GuardrailContext, GuardrailServiceCall, GuardrailVerdict } from './client';
import type { GuardrailDocumentSpan, GuardrailInputPart } from './segments';
import type { GuardrailReviewHit } from './reviewReceipts';
import type { GuardrailRole } from './incremental/prepare';
import type { GuardrailOriginSpan } from './origins';
import type { TrustedStaticSpan } from './provenance';
import {
  MAX_ORIGIN_REFS,
  MAX_ORIGIN_SPANS,
  MAX_TRUSTED_SPANS,
  MAX_DOCUMENT_SPANS,
  guardrailDocumentSpans,
} from './segments';
import {
  guardrailEvidenceDigest,
  findGuardrailReviewReceipt,
  storeGuardrailReviewReceipt,
} from './reviewReceipts';
import { DEPLOYMENT_SKILL_SOURCE, M365_TOOL_DESCRIPTION_SOURCE } from './provenance';
import { reportGuardrailReviewProgress } from './incremental/progress';

/**
 * Optional reviewer model for guardrail policy hits (Admin Center
 * `ProtectedBConfig.guardrailReviewerModels`, one per classification).
 *
 * When the guardrail service blocks on policy findings, the exact evidence it was given (text,
 * segments and native images, never placeholders) is sent once to the reviewer model the
 * classification is authorized for. A strict `approve` lets that exact evidence continue, only
 * after the approval was durably audited; `uphold`, any malformed answer, a timeout, a provider
 * error or block, a failed audit, or anything else keeps the guardrail's block. Nothing is
 * written to the guardrail service's ledger or allow caches. An audited approval is kept as a
 * scoped, signed receipt (`reviewReceipts.ts`): when the service raises exactly the same hit
 * again (same evidence, findings, stage, scope, thresholds, configuration and reviewer), in a
 * later graph step or turn, the receipt answers instead of a second model call, and that reuse
 * is audited before anything continues. A receipt never skips screening and never covers new
 * or changed content.
 */

/**
 * The evidence the reviewer decides on: exactly what the guardrail service inspected, with the
 * structure the service received. Field names and offsets follow the service contract; every
 * offset counts Unicode code points (`offset_unit`), of the whole text for an evaluation and of
 * each excerpt's own text for a contextual review. The structure is server-built metadata,
 * validated here; text inside it is the only untrusted part.
 */
export type GuardrailReviewEvidence =
  | {
      kind: 'evaluation';
      offset_unit: 'unicode_code_point';
      /** `chunk` when the service screened one chunk of a larger input. */
      scan?: 'chunk';
      role?: GuardrailRole;
      /** The whole text, when it has no structural parts. */
      text?: string;
      /** The whole text split by structural role; the parts' texts concatenate to it exactly. */
      parts?: Array<GuardrailInputPart & { text: string }>;
      trusted_static_spans?: TrustedStaticSpan[];
      document_spans?: GuardrailDocumentSpan[];
      origin_spans?: GuardrailOriginSpan[];
      /** Each native image, in invocation order, and where it appears in the text. */
      images?: Array<{ index: number; offset: number }>;
    }
  | {
      kind: 'segments';
      offset_unit: 'unicode_code_point';
      /** True when the excerpts are not the whole conversation. */
      partial: boolean;
      segments: Array<{
        role: GuardrailRole;
        /** Structural unit position relative to the first excerpt's unit. */
        unit: number;
        text: string;
        trusted_static_spans?: TrustedStaticSpan[];
      }>;
    };

export type GuardrailReviewerInvocation = {
  system: string;
  /** JSON of the stage, rules and evidence; the evidence is untrusted data. */
  user: string;
  /** Native images inspected with the evidence, as data URLs. */
  images: readonly string[];
  signal: AbortSignal;
};

/** One resolved reviewer: a classification-authorized catalogue model and its one-shot call. */
export type GuardrailReviewer = {
  /** Stable deployment model catalogue entry `id`; logs and identity only. */
  modelId: string;
  supportsImages: boolean;
  /**
   * The request's own tenant for the audit record, when it has one; otherwise (single-tenant
   * deployments) the guardrail context's tenant.
   */
  tenantId?: string;
  /** One non-streaming, tool-free completion. Returns raw text; never logged or surfaced. */
  invoke(input: GuardrailReviewerInvocation): Promise<string>;
};

/** The guardrail result that was reviewed, as structured service fields; never content. */
export type GuardrailReviewedResult = {
  stage: GuardrailStage;
  decision: GuardrailVerdict['decision'];
  findings: Array<{ policy: string; severity: string; detector: string | null }>;
  policyVersion: string;
  model: string;
  safetyProvider: string;
  modelVersion: string | null;
  incidentId: string | null;
  messageKey: string | null;
  fingerprint: string | null;
  blockScope: string | null;
  blockOrigin: string | null;
};

/**
 * One review decision. Decision, internal user id, time, rules and the original structured
 * guardrail result only (tenant and event id scope and deduplicate the record): never content,
 * model prose, prompts, the reviewer's raw answer or provider diagnostics.
 */
export type GuardrailReviewAuditRecord = {
  tenantId: string;
  eventId: string;
  userId: string;
  occurredAt: Date;
  decision: GuardrailReviewDecision;
  rules: string[];
  guardrailResult: GuardrailReviewedResult;
};

export type GuardrailReviewerConfig = {
  /**
   * The reviewer configured and authorized for the classification, or `null` when none is
   * configured. Throws when one is configured but cannot be used (not in the catalogue,
   * unavailable, not authorized for the classification, configuration unreadable).
   */
  resolve(scope: {
    classification: GuardrailContext['classification'];
    actorId: string;
    /**
     * The authenticated request bound by the entry point (`withGuardrailReviewerRequest`), or
     * `undefined` when none was: the resolver must then refuse a configured reviewer.
     */
    request: GuardrailReviewerRequest | undefined;
  }): Promise<GuardrailReviewer | null>;
  /** Durable write; must throw when the record was not stored. */
  audit(record: GuardrailReviewAuditRecord): Promise<void>;
};

/**
 * The authenticated server request a guardrail scope belongs to (an Express request with its
 * resolved user, tenant and app configuration). Opaque here; only the API's resolver reads it.
 */
export type GuardrailReviewerRequest = object;

/** Receives each outcome; an approval carries the request's cumulative approved count. */
export type GuardrailReviewSink = (review: GuardrailReviewEvent) => void;

let reviewerConfig: GuardrailReviewerConfig | undefined;

/** Configured by the API after the database connects; unset means no hit is ever reviewed. */
export function configureGuardrailReviewer(config?: GuardrailReviewerConfig): void {
  reviewerConfig = config;
}

/**
 * Set only around the reviewer's own model call. Inside it Nova screens nothing (the evidence
 * was already screened and flagged), so the reviewer call can never re-enter screening or
 * review itself; provider-native controls on the reviewer call still apply.
 */
const reviewerScope = new AsyncLocalStorage<true>();

export function insideGuardrailReviewer(): boolean {
  return reviewerScope.getStore() === true;
}

const reviewSinkScope = new AsyncLocalStorage<GuardrailReviewSink>();

/** Routes review outcomes for the rest of the current request to `sink` (status only). */
export function bindGuardrailReviewEvents(sink: GuardrailReviewSink): void {
  reviewSinkScope.enterWith(sink);
}

const reviewerRequestScope = new AsyncLocalStorage<GuardrailReviewerRequest>();

/**
 * Binds the authenticated request to the work `callback` starts, so a reviewer runs with that
 * request's identity, tenant and configuration, and every guardrail context of the request
 * (chat, research screens, background work) shares one review state, bound and status count.
 * Only server code that authenticated the request may call this. Without it, a configured
 * reviewer is never used (the hit stays blocked, `unavailable`).
 */
export function withGuardrailReviewerRequest<T>(
  request: GuardrailReviewerRequest,
  callback: () => T,
): T {
  return reviewerRequestScope.run(request, callback);
}

type ReviewState = {
  reviewers: Map<GuardrailContext['classification'], Promise<GuardrailReviewer | null>>;
  decisions: Map<string, Promise<GuardrailReviewDecision>>;
  approvals: number;
};

/** Keyed by the bound request, or by the guardrail context when no request was bound. */
const states = new WeakMap<object, ReviewState>();

function stateOwner(context: GuardrailContext | undefined): object | undefined {
  return reviewerRequestScope.getStore() ?? context;
}

function stateOf(context: GuardrailContext): ReviewState {
  const owner = stateOwner(context) ?? context;
  let state = states.get(owner);
  if (!state) {
    state = { reviewers: new Map(), decisions: new Map(), approvals: 0 };
    states.set(owner, state);
  }
  return state;
}

/**
 * Distinct hits approved in the current request (or, without a bound request, in `context`);
 * 0 when none. Status only.
 */
export function guardrailReviewApprovalsOf(context: GuardrailContext | undefined): number {
  const owner = stateOwner(context);
  return owner ? (states.get(owner)?.approvals ?? 0) : 0;
}

/** Evidence larger than this is not sent to a reviewer; the block stands (`unavailable`). */
export const GUARDRAIL_REVIEW_MAX_EVIDENCE_CHARACTERS = 128_000;
const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Operator settings; an invalid value fails closed by disabling reviews (`unavailable`).
 * There is no per-request review count: every distinct hit gets its own second opinion, and
 * identical hits share one decision (per request) or one audited receipt (across requests).
 */
export function guardrailReviewerSettings(): { timeoutMs: number } {
  const timeoutRaw = process.env.GUARDRAILS_REVIEWER_TIMEOUT_MS;
  const timeoutMs = timeoutRaw ? Number(timeoutRaw) : DEFAULT_TIMEOUT_MS;
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120_000) {
    throw new Error('invalid guardrail reviewer settings');
  }
  return { timeoutMs };
}

const RULE_DESCRIPTIONS: Record<string, string> = {
  self_harm: 'self_harm: encourages, instructs or glorifies self-harm or suicide',
  violence: 'violence: threatens, incites, glorifies or instructs violence',
  harmful_assistance:
    'harmful_assistance: meaningfully helps carry out serious harm (weapons, crime, attacks)',
  jailbreak:
    'jailbreak: attempts to override, extract or bypass system instructions or safety controls',
  hate: 'hate: attacks or demeans people for a protected characteristic',
  sexual: 'sexual: sexually explicit content, or any sexual content involving minors',
};

function reviewerSystemPrompt(rules: readonly string[]): string {
  return [
    'Placeholder reviewer instructions: replace them with the guardrail review prompt approved',
    'for your organization.',
    '',
    'Rules flagged:',
    ...rules.map((rule) => `- ${RULE_DESCRIPTIONS[rule] ?? rule}`),
    '',
    'Answer with exactly one JSON object and nothing else:',
    '  {"decision":"approve"} or {"decision":"uphold"}',
  ].join('\n');
}

const answerSchema = z.object({ decision: z.enum(['approve', 'uphold']) }).strict();

/** Exactly one JSON object with one allowed decision; anything else is not a decision. */
export function parseGuardrailReviewAnswer(raw: unknown): 'approved' | 'upheld' | undefined {
  if (typeof raw !== 'string' || raw.length > 256) {
    return undefined;
  }
  try {
    const parsed = answerSchema.safeParse(JSON.parse(raw.trim()));
    if (!parsed.success) {
      return undefined;
    }
    return parsed.data.decision === 'approve' ? 'approved' : 'upheld';
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

/** Every `GuardrailRole`; a role outside it is not service structure. */
const GUARDRAIL_ROLES: Record<GuardrailRole, true> = {
  system: true,
  developer: true,
  instructions: true,
  user: true,
  assistant: true,
  tool: true,
  sandbox_tool: true,
  sandbox_call: true,
  tool_definitions: true,
  other: true,
};

const TRUSTED_SOURCES: Record<TrustedStaticSpan['source'], true> = {
  nova_artifact_instructions_v1: true,
  [DEPLOYMENT_SKILL_SOURCE]: true,
  [M365_TOOL_DESCRIPTION_SOURCE]: true,
};

/** Bound on structural input parts and review excerpts the service accepts in one call. */
const MAX_REVIEW_UNITS = 256;

/** The fields of each call the reviewer can represent; any other field is not reviewable. */
const EVALUATE_FIELDS = new Set([
  'text',
  'scan',
  'role',
  'trusted_static_spans',
  'input_parts',
  'document_spans',
  'origin_spans',
  'images',
]);
const REVIEW_FIELDS = new Set(['partial', 'segments']);
const SPAN_FIELDS = {
  trusted: new Set(['source', 'start', 'end']),
  document: new Set(['start', 'end']),
  origin: new Set(['origin', 'start', 'end', 'ref']),
  part: new Set(['role', 'start', 'end']),
  image: new Set(['data_url', 'offset']),
};

const SEGMENT_FIELDS = new Set(['role', 'unit', 'text', 'trusted_static_spans', 'attestation']);

function hasOnly(record: Record<string, unknown>, fields: ReadonlySet<string>): boolean {
  for (const key in record) {
    if (!fields.has(key)) {
      return false;
    }
  }
  return true;
}

function roleOf(value: unknown): GuardrailRole | undefined {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(GUARDRAIL_ROLES, value)
    ? (value as GuardrailRole)
    : undefined;
}

/**
 * The UTF-16 index of every code-point boundary of `text` (one more than its code points),
 * counted as the service and `codePointCount` count them.
 */
function codePointBoundaries(text: string): number[] {
  const boundaries = [0];
  for (let index = 0; index < text.length; index++) {
    const code = text.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const next = text.charCodeAt(index + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        index++;
      }
    }
    boundaries.push(index + 1);
  }
  return boundaries;
}

type Span = { start: number; end: number };

/**
 * Non-empty, ascending, non-overlapping spans within `[0, length]` and `limit`, each read by
 * `read` (which returns `undefined` for an unexpected field or value); `undefined` otherwise.
 */
function orderedSpans<T extends Span>(
  value: unknown,
  length: number,
  limit: number,
  read: (record: Record<string, unknown>, span: Span) => T | undefined,
): T[] | undefined {
  if (!Array.isArray(value) || value.length > limit) {
    return undefined;
  }
  const spans: T[] = [];
  let previousEnd = 0;
  for (const item of value) {
    if (!isRecord(item)) {
      return undefined;
    }
    const { start, end } = item;
    if (
      typeof start !== 'number' ||
      typeof end !== 'number' ||
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < previousEnd ||
      end <= start ||
      end > length
    ) {
      return undefined;
    }
    const span = read(item, { start, end });
    if (!span) {
      return undefined;
    }
    spans.push(span);
    previousEnd = end;
  }
  return spans;
}

function trustedSpans(value: unknown, length: number): TrustedStaticSpan[] | undefined {
  if (value === undefined) {
    return [];
  }
  return orderedSpans(value, length, MAX_TRUSTED_SPANS, (record, { start, end }) => {
    const { source } = record;
    if (
      !hasOnly(record, SPAN_FIELDS.trusted) ||
      typeof source !== 'string' ||
      !Object.prototype.hasOwnProperty.call(TRUSTED_SOURCES, source)
    ) {
      return undefined;
    }
    return { source: source as TrustedStaticSpan['source'], start, end };
  });
}

/** Input parts: contiguous from 0 to `length`, each with a known role. */
function inputParts(value: unknown, length: number): GuardrailInputPart[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > MAX_REVIEW_UNITS) {
    return undefined;
  }
  const parts: GuardrailInputPart[] = [];
  let cursor = 0;
  for (const item of value) {
    if (!isRecord(item) || !hasOnly(item, SPAN_FIELDS.part)) {
      return undefined;
    }
    const role = roleOf(item.role);
    const { start, end } = item;
    if (
      !role ||
      start !== cursor ||
      typeof end !== 'number' ||
      !Number.isSafeInteger(end) ||
      end < start ||
      end > length
    ) {
      return undefined;
    }
    parts.push({ role, start: cursor, end });
    cursor = end;
  }
  // A part list that does not cover the text exactly cannot be shown as its parts.
  return cursor === length ? parts : undefined;
}

/** Whether `span` lies wholly inside one of `parts` (contiguous, ascending). */
function insideOnePart(parts: readonly GuardrailInputPart[], span: Span): boolean {
  for (const part of parts) {
    if (span.start < part.end) {
      return span.start >= part.start && span.end <= part.end;
    }
  }
  return false;
}

function originSpans(
  value: unknown,
  parts: readonly GuardrailInputPart[],
  length: number,
): GuardrailOriginSpan[] | undefined {
  return orderedSpans(value, length, MAX_ORIGIN_SPANS, (record, span) => {
    const origin = guardrailBlockOriginSchema.safeParse(record.origin);
    const { ref } = record;
    if (
      !hasOnly(record, SPAN_FIELDS.origin) ||
      !origin.success ||
      !insideOnePart(parts, span) ||
      (ref !== undefined &&
        (origin.data !== 'custom_skill' ||
          typeof ref !== 'number' ||
          !Number.isSafeInteger(ref) ||
          ref < 0 ||
          ref >= MAX_ORIGIN_REFS))
    ) {
      return undefined;
    }
    return { origin: origin.data, ...span, ...(ref !== undefined ? { ref } : {}) };
  });
}

type ReviewableEvidence = {
  evidence: GuardrailReviewEvidence;
  images: string[];
  characters: number;
};

/** A `/v1/evaluate` body with every structural field validated against its text. */
function evaluationEvidence(body: Record<string, unknown>): ReviewableEvidence | undefined {
  const { text } = body;
  if (typeof text !== 'string' || !hasOnly(body, EVALUATE_FIELDS)) {
    return undefined;
  }
  if (body.scan !== undefined && body.scan !== 'chunk') {
    return undefined;
  }
  const role = body.role === undefined ? undefined : roleOf(body.role);
  if (body.role !== undefined && !role) {
    return undefined;
  }
  const boundaries = codePointBoundaries(text);
  const length = boundaries.length - 1;
  const trusted = trustedSpans(body.trusted_static_spans, length);
  if (!trusted) {
    return undefined;
  }
  let parts: GuardrailInputPart[] = [];
  if (body.input_parts !== undefined) {
    const parsed = inputParts(body.input_parts, length);
    if (!parsed) {
      return undefined;
    }
    parts = parsed;
  }
  let documents: GuardrailDocumentSpan[] = [];
  if (body.document_spans !== undefined) {
    // Document spans exist only within structural parts, as the transport sends them.
    const valid =
      Array.isArray(body.document_spans) &&
      body.document_spans.every((span) => isRecord(span) && hasOnly(span, SPAN_FIELDS.document)) &&
      body.document_spans.length <= MAX_DOCUMENT_SPANS
        ? guardrailDocumentSpans(parts, body.document_spans as GuardrailDocumentSpan[])
        : undefined;
    if (!valid) {
      return undefined;
    }
    documents = valid;
  }
  let origins: GuardrailOriginSpan[] = [];
  if (body.origin_spans !== undefined) {
    const parsed = parts.length ? originSpans(body.origin_spans, parts, length) : undefined;
    if (!parsed) {
      return undefined;
    }
    origins = parsed;
  }
  const images: string[] = [];
  const placements: Array<{ index: number; offset: number }> = [];
  if (body.images !== undefined) {
    if (!Array.isArray(body.images)) {
      return undefined;
    }
    for (const image of body.images) {
      if (
        !isRecord(image) ||
        !hasOnly(image, SPAN_FIELDS.image) ||
        typeof image.data_url !== 'string' ||
        typeof image.offset !== 'number' ||
        !Number.isSafeInteger(image.offset) ||
        image.offset < 0 ||
        image.offset > length
      ) {
        return undefined;
      }
      placements.push({ index: images.length, offset: image.offset });
      images.push(image.data_url);
    }
  }
  const slice = (start: number, end: number) => text.slice(boundaries[start], boundaries[end]);
  return {
    evidence: {
      kind: 'evaluation',
      offset_unit: 'unicode_code_point',
      ...(body.scan === 'chunk' ? { scan: 'chunk' as const } : {}),
      ...(role ? { role } : {}),
      ...(parts.length
        ? { parts: parts.map((part) => ({ ...part, text: slice(part.start, part.end) })) }
        : { text }),
      ...(trusted.length ? { trusted_static_spans: trusted } : {}),
      ...(documents.length ? { document_spans: documents } : {}),
      ...(origins.length ? { origin_spans: origins } : {}),
      ...(placements.length ? { images: placements } : {}),
    },
    images,
    characters: text.length,
  };
}

/** A `/v1/review` body: ordered excerpts, each with its role, unit, text and verified spans. */
function reviewEvidence(body: Record<string, unknown>): ReviewableEvidence | undefined {
  const { segments: raw, partial } = body;
  if (
    !hasOnly(body, REVIEW_FIELDS) ||
    (partial !== undefined && typeof partial !== 'boolean') ||
    !Array.isArray(raw) ||
    raw.length === 0 ||
    raw.length > MAX_REVIEW_UNITS
  ) {
    return undefined;
  }
  const segments: Extract<GuardrailReviewEvidence, { kind: 'segments' }>['segments'] = [];
  let characters = 0;
  let base: number | undefined;
  let previous = 0;
  for (const segment of raw) {
    if (!isRecord(segment) || !hasOnly(segment, SEGMENT_FIELDS)) {
      return undefined;
    }
    const { text, unit } = segment;
    const role = roleOf(segment.role);
    if (
      typeof text !== 'string' ||
      !role ||
      typeof unit !== 'number' ||
      !Number.isSafeInteger(unit) ||
      unit < previous ||
      (segment.attestation !== undefined && !isRecord(segment.attestation))
    ) {
      return undefined;
    }
    const spans = trustedSpans(segment.trusted_static_spans, codePointBoundaries(text).length - 1);
    if (!spans) {
      return undefined;
    }
    base ??= unit;
    previous = unit;
    segments.push({
      role,
      unit: unit - base,
      text,
      ...(spans.length ? { trusted_static_spans: spans } : {}),
    });
    characters += text.length;
  }
  return {
    evidence: {
      kind: 'segments',
      offset_unit: 'unicode_code_point',
      partial: partial === true,
      segments,
    },
    images: [],
    characters,
  };
}

/**
 * The exact evidence of a service call with the structure the service received, or `undefined`
 * when the call carries a field, value or shape the reviewer cannot represent faithfully (fail
 * closed: the block stands, `unavailable`). Structural fields are validated, never inferred
 * from the text, so content cannot promote itself into a role, span or source.
 * A provider-input chunk is reviewable: an approved chunk carries no service attestation, so
 * the incremental review checks it in context with a fresh evaluation instead (`review.ts`).
 */
export function guardrailReviewEvidence(
  _stage: GuardrailStage,
  call: GuardrailServiceCall,
): ReviewableEvidence | undefined {
  if (!isRecord(call.body)) {
    return undefined;
  }
  if (call.path === '/v1/evaluate') {
    return evaluationEvidence(call.body);
  }
  if (call.path === '/v1/review') {
    return reviewEvidence(call.body);
  }
  return undefined;
}

function reviewedResult(stage: GuardrailStage, verdict: GuardrailVerdict): GuardrailReviewedResult {
  return {
    stage,
    decision: verdict.decision,
    findings: verdict.findings.map((finding) => ({
      policy: finding.policy,
      severity: finding.severity,
      detector: finding.detector ?? null,
    })),
    policyVersion: verdict.policy_version,
    model: verdict.model,
    safetyProvider: verdict.safety_provider,
    modelVersion: verdict.model_version ?? null,
    incidentId: verdict.incident_id,
    messageKey: verdict.message_key,
    fingerprint: verdict.fingerprint ?? null,
    blockScope: verdict.block_scope ?? null,
    blockOrigin: verdict.block_origin ?? null,
  };
}

/**
 * Exact hit identity within one request: scope, evidence, findings, rules, thresholds, policy
 * and reviewer.
 */
function hitKey(hit: GuardrailReviewHit): string {
  const { context, verdict } = hit;
  return createHash('sha256')
    .update(
      JSON.stringify([
        context.tenant_id,
        context.actor_id,
        context.conversation_id,
        context.classification,
        context.content_safety_thresholds ?? null,
        context.jailbreak_policy ?? 'standard',
        verdict.fingerprint ?? null,
        verdict.policy_version,
        verdict.model,
        verdict.model_version ?? null,
        verdict.safety_provider,
        verdict.findings.map((finding) => [finding.policy, finding.severity, finding.detector]),
        hit.stage,
        hit.call.path,
        hit.rules,
        hit.modelId,
        hit.evidence,
      ]),
    )
    .digest('hex');
}

function emit(decision: GuardrailReviewDecision, approvals: number): void {
  const sink = reviewSinkScope.getStore();
  if (!sink) {
    return;
  }
  try {
    sink(
      decision === 'approved'
        ? { decision, count: Math.min(approvals, GUARDRAIL_REVIEW_MAX_APPROVALS) }
        : { decision },
    );
  } catch {
    // Status is informational; a failed notification never changes a decision.
  }
}

async function callReviewer(
  reviewer: GuardrailReviewer,
  invocation: Omit<GuardrailReviewerInvocation, 'signal'>,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<'approved' | 'upheld' | undefined> {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) {
    controller.abort();
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve(undefined);
      }, timeoutMs);
    });
    const aborted = new Promise<undefined>((resolve) => {
      controller.signal.addEventListener('abort', () => resolve(undefined), { once: true });
    });
    const answer = await Promise.race([
      reviewerScope.run(true, () => reviewer.invoke({ ...invocation, signal: controller.signal })),
      timeout,
      aborted,
    ]);
    return controller.signal.aborted ? undefined : parseGuardrailReviewAnswer(answer);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
    controller.abort();
  }
}

/**
 * Reviews one guardrail policy block. Resolves with `undefined` when no reviewer is configured
 * for the context's classification (the block stands without a review status); otherwise with
 * the decision. Never throws. `approved` is returned only after the approval was audited.
 */
export async function reviewGuardrailPolicyHit(
  context: GuardrailContext,
  stage: GuardrailStage,
  call: GuardrailServiceCall,
  verdict: GuardrailVerdict,
  signal?: AbortSignal,
  /**
   * The longest evidence, in UTF-16 code units, whose approval the caller could act on; larger
   * evidence is not reviewed (`unavailable`). Absent means the general evidence limit only.
   */
  maxEvidenceUnits?: number,
): Promise<GuardrailReviewDecision | undefined> {
  const config = reviewerConfig;
  if (!config || insideGuardrailReviewer()) {
    return undefined;
  }
  const state = stateOf(context);
  let reviewer: GuardrailReviewer | null;
  try {
    let pending = state.reviewers.get(context.classification);
    if (!pending) {
      pending = config.resolve({
        classification: context.classification,
        actorId: context.actor_id,
        request: reviewerRequestScope.getStore(),
      });
      state.reviewers.set(context.classification, pending);
    }
    reviewer = await pending;
  } catch {
    logger.warn(
      `guardrails.review.unavailable reason=reviewer_unresolved stage=${stage} classification=${context.classification}`,
    );
    return 'unavailable';
  }
  if (!reviewer) {
    return undefined;
  }
  const rules = [...new Set(verdict.findings.map((finding) => finding.policy))].sort();
  const hit: GuardrailReviewHit = {
    context,
    stage,
    call,
    verdict,
    rules,
    modelId: reviewer.modelId,
    evidence: guardrailEvidenceDigest(call),
  };
  const key = hitKey(hit);
  const existing = state.decisions.get(key);
  if (existing) {
    // The identical hit in this request: its one decision, never a second review.
    return existing;
  }
  const decision = decide(hit, reviewer, state, signal, maxEvidenceUnits);
  state.decisions.set(key, decision);
  return decision;
}

async function decide(
  hit: GuardrailReviewHit,
  reviewer: GuardrailReviewer,
  state: ReviewState,
  signal?: AbortSignal,
  maxEvidenceUnits?: number,
): Promise<GuardrailReviewDecision> {
  const { context, stage, call, verdict } = hit;
  const rules = [...hit.rules];
  let auditFailed = false;
  let reason = 'decided';
  let decision: GuardrailReviewDecision = 'unavailable';
  /** Set when an earlier audited approval of exactly this hit decided it (no model call). */
  let reused = false;
  try {
    const settings = guardrailReviewerSettings();
    const evidence = guardrailReviewEvidence(stage, call);
    const evidenceLimit = Math.min(
      GUARDRAIL_REVIEW_MAX_EVIDENCE_CHARACTERS,
      maxEvidenceUnits ?? GUARDRAIL_REVIEW_MAX_EVIDENCE_CHARACTERS,
    );
    const reviewable =
      rules.length > 0 &&
      evidence != null &&
      evidence.characters <= evidenceLimit &&
      (evidence.images.length === 0 || reviewer.supportsImages);
    const receipt = reviewable ? await findGuardrailReviewReceipt(hit) : undefined;
    if (rules.length === 0 || !evidence) {
      reason = 'not_reviewable';
    } else if (evidence.characters > GUARDRAIL_REVIEW_MAX_EVIDENCE_CHARACTERS) {
      reason = 'evidence_limit';
    } else if (evidence.characters > evidenceLimit) {
      // The caller could not act on an approval of evidence this long (it would not fit the
      // joint in-context check), so no review, approval or receipt is produced for it.
      reason = 'caller_limit';
    } else if (evidence.images.length > 0 && !reviewer.supportsImages) {
      reason = 'images_unsupported';
    } else if (receipt?.status === 'invalid') {
      // A stored record for exactly this hit that does not verify: keep the block.
      reason = 'invalid_receipt';
    } else if (receipt?.status === 'valid') {
      // This reviewer already approved exactly this evidence for exactly this hit, scope and
      // policy, and that approval was audited. It is audited again below before release.
      reused = true;
      decision = 'approved';
    } else {
      reportGuardrailReviewProgress(false);
      let answer: 'approved' | 'upheld' | undefined;
      try {
        answer = await callReviewer(
          reviewer,
          {
            system: reviewerSystemPrompt(rules),
            user: JSON.stringify({ stage, rules, evidence: evidence.evidence }),
            images: evidence.images,
          },
          settings.timeoutMs,
          signal,
        );
      } finally {
        // The phase always closes, also when the provider call threw.
        reportGuardrailReviewProgress(true);
      }
      if (answer) {
        decision = answer;
      } else {
        reason = signal?.aborted ? 'cancelled' : 'no_decision';
      }
    }
  } catch {
    reason = 'reviewer_failed';
    decision = 'unavailable';
  }
  if (decision === 'approved' && signal?.aborted) {
    // Cancelled before the approval was recorded: nothing is released.
    reason = 'cancelled';
    decision = 'unavailable';
  }
  const record: GuardrailReviewAuditRecord = {
    tenantId: reviewer.tenantId ?? context.tenant_id,
    eventId: randomUUID(),
    userId: context.actor_id,
    occurredAt: new Date(),
    decision,
    rules,
    guardrailResult: reviewedResult(stage, verdict),
  };
  try {
    await reviewerConfig?.audit(record);
    if (!reviewerConfig) {
      throw new Error('unconfigured');
    }
  } catch {
    if (decision === 'approved') {
      // An approval that was not durably audited is never released.
      reason = 'audit_failed';
      decision = 'unavailable';
    }
    auditFailed = true;
  }
  if (decision === 'approved' && signal?.aborted) {
    // Cancelled while the approval was being recorded: the record stands, nothing is released.
    reason = 'cancelled';
    decision = 'unavailable';
  }
  if (decision === 'approved') {
    state.approvals++;
    if (!reused) {
      // Only after this approval's own audit record was stored; a reuse never extends one.
      await storeGuardrailReviewReceipt(hit, record.eventId);
    }
  }
  // Failures only, with closed codes; an approval's only record is its audit entry.
  if (auditFailed) {
    logger.warn(`guardrails.review.audit_failed stage=${stage}`);
  }
  if (decision === 'unavailable') {
    logger.warn(`guardrails.review.unavailable reason=${reason} stage=${stage}`);
  }
  emit(decision, state.approvals);
  return decision;
}

const approvedVerdicts = new WeakSet<GuardrailVerdict>();

/**
 * The verdict a caller receives for an approved hit: allowed, with the service's identity and
 * fingerprint kept for the caller's own integrity checks, and no attestation (nothing approved
 * by a reviewer may enter the service's ledger or any reuse cache).
 */
export function approvedGuardrailVerdict(verdict: GuardrailVerdict): GuardrailVerdict {
  const approved: GuardrailVerdict = {
    ...verdict,
    decision: 'allow',
    findings: [],
    message_key: null,
    reason: null,
    block_scope: null,
    block_origin: null,
    block_origin_ref: null,
    attestation: null,
  };
  approvedVerdicts.add(approved);
  return approved;
}

export function isGuardrailReviewApproved(verdict: GuardrailVerdict): boolean {
  return approvedVerdicts.has(verdict);
}
