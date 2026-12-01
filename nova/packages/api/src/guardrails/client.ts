import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { logger } from '@librechat/data-schemas';
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  guardrailDetectorSchema,
  GUARDRAIL_REVIEW_MAX_APPROVALS,
  guardrailBlockScopeSchema,
  guardrailBlockOriginSchema,
  guardrailFailureReasonSchema,
} from 'librechat-data-provider';
import type {
  GuardrailApprovalMetadata,
  GuardrailReviewDecision,
  GuardrailErrorDetails,
  GuardrailDetector,
  GuardrailStage,
} from 'librechat-data-provider';
import type { ProcessingSpanOutcome } from '~/processingTiming/collector';
import type { GuardrailInspection, GuardrailInputPart, GuardrailDocumentSpan } from './segments';
import type { GuardrailOrigins } from './origins';
import type { TrustedStaticSpan } from './provenance';
import type { SandboxToolRole } from './sandboxTools';
import type { GuardrailImage } from './images';
import { guardrailOperationFields, guardrailDiagnosticReference } from './diagnostics';
import type { GuardrailScreeningClassification } from './screeningPolicy';
import { guardrailContentSafetyThresholdsSchema } from './contentSafetyThresholds';
import { isGuardrailScreeningClassification } from './screeningPolicy';
import {
  insideGuardrailReviewer,
  reviewGuardrailPolicyHit,
  approvedGuardrailVerdict,
  guardrailReviewApprovalsOf,
} from './reviewer';
import {
  guardrailJailbreakPolicySchema,
  assertGuardrailJailbreakPolicySupported,
} from './jailbreakPolicy';
import { guardrailIncrementalSettings } from './incremental/settings';
import { measureProcessingSpan } from '~/processingTiming/scope';
import { readGuardrailBody } from './body';
import { GuardrailError } from './errors';
import { recordGuardrailBlock } from './monitoring';
import { segmentSpans, guardrailDocumentSpans } from './segments';
export { GuardrailError } from './errors';
export type { GuardrailInspection } from './segments';

export const guardrailContextSchema = z.object({
  actor_id: z.string().min(1).max(128),
  tenant_id: z.string().min(1).max(128),
  conversation_id: z.string().min(1).max(128),
  correlation_id: z.string().min(1).max(128),
  classification: z.enum(['unclassified', 'protected_b']),
  language: z.enum(['en', 'fr']).default('en'),
  source_ip: z.string().max(64).default(''),
  forwarded_ip: z.string().max(64).default(''),
  /**
   * The Admin Center Content Safety thresholds of `classification`, resolved by the server
   * code that establishes the scope (`guardrailContentSafetyThresholds`): the categories with
   * a valid saved level, or `null` when there is none. Required, so no entry point can omit
   * the lookup: a scope without the key is refused. Every evaluation, review and preparation
   * sends the scope's context (`guardrailWireContext`), and the incremental ledger scope binds
   * them, so screening records never cross a threshold change.
   */
  content_safety_thresholds: guardrailContentSafetyThresholdsSchema.nullable(),
  /**
   * The Admin Center jailbreak policy of `classification` (`guardrailJailbreakPolicy`). Absent
   * means `standard`, the enforcement before the setting existed, so existing callers keep it.
   * Sent only when `strict`, and then only to a service that advertises it
   * (`assertGuardrailJailbreakPolicySupported`); the incremental ledger scope binds it.
   */
  jailbreak_policy: guardrailJailbreakPolicySchema.optional(),
});

export type GuardrailContext = z.infer<typeof guardrailContextSchema>;

/**
 * The context as the guardrail service receives it. With no saved threshold the field is
 * omitted, so every category takes the service's fixed default, `medium`. The jailbreak policy
 * is sent only when `strict`; `standard` is every service's behaviour without the field.
 */
export function guardrailWireContext(context: GuardrailContext): Omit<
  GuardrailContext,
  'content_safety_thresholds' | 'jailbreak_policy'
> & {
  content_safety_thresholds?: NonNullable<GuardrailContext['content_safety_thresholds']>;
  jailbreak_policy?: 'strict';
} {
  const { content_safety_thresholds, jailbreak_policy, ...rest } = context;
  return {
    ...rest,
    ...(content_safety_thresholds == null ? {} : { content_safety_thresholds }),
    ...(jailbreak_policy === 'strict' ? { jailbreak_policy } : {}),
  };
}
export type { GuardrailStage } from 'librechat-data-provider';

/**
 * The default, and the local safety model's, bound on one complete evaluation in UTF-16 code
 * units. An Azure evaluator may be configured with a larger one; see `guardrailMaxTextLength`.
 */
export const GUARDRAIL_MAX_TEXT_LENGTH = 64000;
/** Matches the service's absolute ceiling; the configured model's budget is usually lower. */
const GUARDRAIL_ABSOLUTE_MAX_TEXT_LENGTH = 4_000_000;

/**
 * The most text inspected in one evaluation, as one complete context. Operator configuration
 * (`GUARDRAILS_MAX_TEXT_CHARACTERS`, rendered from the same value as the service's), never a
 * request value. The service independently enforces its own bound and the model's token
 * budget, refusing larger text whole; neither side truncates. An invalid value fails closed.
 */
export function guardrailMaxTextLength(): number {
  const raw = process.env.GUARDRAILS_MAX_TEXT_CHARACTERS;
  if (raw == null || raw === '') {
    return GUARDRAIL_MAX_TEXT_LENGTH;
  }
  const value = /^[1-9]\d{3,6}$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isSafeInteger(value) || value > GUARDRAIL_ABSOLUTE_MAX_TEXT_LENGTH) {
    throw new GuardrailError();
  }
  return value;
}

/**
 * Scale a byte bound established for the default text bound in proportion to the configured
 * one. The default configuration keeps its exact bounds.
 */
export function scaleGuardrailBound(bound: number): number {
  const length = guardrailMaxTextLength();
  return length > GUARDRAIL_MAX_TEXT_LENGTH
    ? Math.ceil((bound * length) / GUARDRAIL_MAX_TEXT_LENGTH)
    : bound;
}

const localModels = new Set(['llama_guard_3_1b', 'qwen3guard_gen_0_6b']);

const verdictSchema = z
  .object({
    decision: z.enum(['allow', 'block', 'error']),
    findings: z.array(
      z.object({
        policy: z.enum([
          'self_harm',
          'violence',
          'harmful_assistance',
          'jailbreak',
          /** Only from the opt-in Unclassified Azure AI Content Safety evaluator. */
          'hate',
          'sexual',
        ]),
        severity: z.enum(['warning', 'high']),
        /**
         * Absent from services that predate detector diagnostics. An unrecognized value is
         * dropped, never surfaced, and cannot change the verdict's decision.
         */
        detector: guardrailDetectorSchema.nullable().optional().catch(null),
      }),
    ),
    policy_version: z.string().min(1),
    /** A local model, or the operator-configured Azure model name; never a deployment. */
    model: z.string().regex(/^(?:llama_guard_3_1b|qwen3guard_gen_0_6b|[a-z0-9][a-z0-9.-]{0,63})$/),
    /** Absent from services that predate the Azure evaluator, which are local. */
    safety_provider: z.enum(['local', 'azure']).optional().default('local'),
    model_version: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable()
      .optional(),
    reasoning_effort: z.enum(['none', 'minimal', 'low', 'medium', 'high']).nullable().optional(),
    incident_id: z.string().uuid().nullable(),
    message_key: z
      .enum([
        'guardrail_blocked',
        'guardrail_harm',
        'guardrail_unavailable',
        'guardrail_evaluation_failed',
      ])
      .nullable(),
    evaluation_ms: z.number().int().min(0).max(86400000).nullable().optional(),
    /** Content-free explanation of a failed evaluation; never remote provider text. */
    reason: z
      .enum(['text_limit', 'azure_content_filter', 'invalid_evaluator_decision'])
      .nullable()
      .optional(),
    failure_reason: guardrailFailureReasonSchema.nullable().optional().catch(undefined),
    /** Advisory wording only; an unknown or malformed value is ignored, never a failure. */
    block_scope: guardrailBlockScopeSchema.nullable().optional().catch(undefined),
    /** Advisory, like `block_scope`; absent from services that predate block origins. */
    block_origin: guardrailBlockOriginSchema.nullable().optional().catch(undefined),
    /** This request's own skill ordinal (`GuardrailOrigins`); never an identifier. */
    block_origin_ref: z.number().int().min(0).max(63).nullable().optional().catch(undefined),
    /** The service configuration that decided; absent from services before the ledger. */
    fingerprint: z
      .string()
      .regex(/^[0-9a-f]{32}$/)
      .nullable()
      .optional(),
    /** Issued only for an allowed chunk screened incrementally. */
    attestation: z
      .object({
        token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
        expires_at: z.number().int().min(0).max(10_000_000_000),
      })
      .strict()
      .nullable()
      .optional(),
  })
  // A local identity must name a local model, and an Azure identity must not.
  .refine((verdict) => (verdict.safety_provider === 'local') === localModels.has(verdict.model));

export const guardrailScope = new AsyncLocalStorage<GuardrailContext>();
const scopeErrors = new WeakMap<GuardrailContext, GuardrailError>();

/** Preserve diagnostic metadata when SDK hooks turn a local exception into a halt reason. */
export function getGuardrailScopeError(): GuardrailError | undefined {
  const context = guardrailScope.getStore();
  return context ? scopeErrors.get(context) : undefined;
}

/**
 * Whether this deployment runs Nova's guardrails at all (`GUARDRAILS_ENABLED`). Global: it
 * selects deployment-wide behaviour that a per-classification Admin Center switch must never
 * change (prompt tracing stays suppressed, the OpenAI moderation fallback stays unused, the
 * unscreened direct tool route stays refused, only buffered providers are allowed, startup and
 * readiness checks run, generated-file release gates apply). An invalid value throws.
 */
export function guardrailsDeploymentEnabled(): boolean {
  const value = process.env.GUARDRAILS_ENABLED ?? 'false';
  if (!['true', 'false'].includes(value)) {
    throw new GuardrailError();
  }
  return value === 'true';
}

/**
 * Marks work for which an administrator turned Nova screening off for its server-resolved
 * classification (`withGuardrailScreeningOff`). Holds that classification. Never set from a
 * client value; cleared by every `withGuardrailContext`, so a nested screened scope screens.
 */
const screeningOffScope = new AsyncLocalStorage<GuardrailScreeningClassification | undefined>();

/**
 * Whether the current work is screened: the deployment runs guardrails and no authenticated
 * entry point established that screening is off for this work's classification. This is the
 * per-request gate every screening boundary checks. Outside any request (startup, a route
 * that establishes nothing) it equals `guardrailsDeploymentEnabled()`, so the default is to
 * screen; turning screening off requires an explicit, server-established scope.
 */
export function guardrailsEnabled(): boolean {
  // The reviewer model's own call is never screened or reviewed again (no recursion): its
  // evidence was already screened and flagged by this request.
  return (
    guardrailsDeploymentEnabled() &&
    screeningOffScope.getStore() == null &&
    !insideGuardrailReviewer()
  );
}

/**
 * Distinct guardrail policy hits the reviewer model approved in the current guardrail context
 * (one operation), so the turn can record that it continued after an approval. Status only:
 * never an authorization.
 */
export function guardrailReviewApprovalCount(): number {
  return guardrailReviewApprovalsOf(guardrailScope.getStore());
}

/**
 * The user-message status of a turn that continued after reviewer approvals
 * (`metadata.guardrailReview`), or `undefined` when nothing was approved in the current
 * guardrail context. Server-set only; never read back as an authorization.
 */
export function guardrailReviewApprovalMetadata(): GuardrailApprovalMetadata | undefined {
  const count = guardrailReviewApprovalCount();
  return count > 0
    ? { decision: 'approved', count: Math.min(count, GUARDRAIL_REVIEW_MAX_APPROVALS) }
    : undefined;
}

/**
 * The classification whose screening the Admin Center turned off for the current work, or
 * `undefined` when the work is screened or the deployment runs no guardrails.
 */
export function guardrailScreeningOffClassification():
  | GuardrailScreeningClassification
  | undefined {
  return guardrailsDeploymentEnabled() ? screeningOffScope.getStore() : undefined;
}

/**
 * Runs `callback`, including any asynchronous work it starts, unscreened because the Admin
 * Center turned screening off for `classification`. Only authenticated server code may call
 * this, with the classification it resolved for the request (never a client field) and the
 * switch it read once for the request (`guardrailScreeningEnabledFor`), so the decision is a
 * snapshot that a later Admin Center change does not alter mid-request. Any guardrail scope of
 * the caller is left, so nothing inside can be mistaken for screened work.
 */
export function withGuardrailScreeningOff<T>(
  classification: GuardrailScreeningClassification,
  callback: () => T,
): T {
  if (!isGuardrailScreeningClassification(classification)) {
    throw new GuardrailError();
  }
  // Fixed names only: evidence that this work ran unscreened by the Admin Center setting.
  logger.info(
    `guardrails.screening.skipped reason=admin_disabled classification=${classification}`,
  );
  return guardrailScope.exit(() => screeningOffScope.run(classification, callback));
}

export function guardrailSettings() {
  const url = new URL(process.env.GUARDRAILS_URL ?? 'http://guardrails:8090');
  const token = process.env.GUARDRAILS_SERVICE_TOKEN ?? '';
  const timeout = Number(process.env.GUARDRAILS_TIMEOUT_MS ?? 125000);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    token.length < 32 ||
    !['http:', 'https:'].includes(url.protocol) ||
    !Number.isInteger(timeout) ||
    timeout < 1000 ||
    timeout > 125000
  ) {
    throw new GuardrailError();
  }
  if (
    url.protocol === 'http:' &&
    !['guardrails', 'localhost', '127.0.0.1'].includes(url.hostname)
  ) {
    throw new GuardrailError();
  }
  return { url: url.origin, token, timeout };
}

/** Only authenticated server code may establish this scope; never copy client headers. */
/** Server-derived branch identity of each request, bound into its prepared contexts. */
const contextBranches = new WeakMap<GuardrailContext, string>();

/**
 * `branch` identifies the request's position in the conversation (parent, message and edit or
 * regeneration identifiers), derived by server code from validated request fields.
 */
export function withGuardrailContext<T>(
  context: GuardrailContext,
  callback: () => T,
  branch?: string,
): T {
  const parsed = guardrailContextSchema.parse(context);
  if (branch != null) {
    contextBranches.set(parsed, branch);
  }
  // A screened scope always screens, even inside work an outer entry point left unscreened.
  return screeningOffScope.run(undefined, () => guardrailScope.run(parsed, callback));
}

export function guardrailBranch(context: GuardrailContext): string {
  return contextBranches.get(context) ?? 'none';
}

/**
 * The largest complete context one boundary crossing may carry. Text beyond one complete
 * evaluation is screened in chunks and reviewed in context; no evaluation ever carries more
 * than the whole-context bound.
 */
export function guardrailInspectionLimit(): number {
  return guardrailIncrementalSettings().maxCharacters;
}

type GuardrailTokenRouter = (text: string, signal?: AbortSignal) => Promise<boolean>;

let tokenRouter: GuardrailTokenRouter | undefined;

/**
 * Registered by the incremental module when it loads, so this module never depends on it.
 * The router reports whether text within the character bound still exceeds the evaluator's
 * declared input token budget. Without one, such text is sent whole and the service, whose
 * own count decides, refuses it with `text_limit`.
 */
export function registerGuardrailTokenRouter(router: GuardrailTokenRouter): void {
  tokenRouter = router;
}

/**
 * Whether `text` fits one complete evaluation: within the character bound and, when the
 * evaluator declares one, its input token budget. Capability, settings and cancellation
 * failures throw rather than choose a route.
 */
export async function fitsGuardrailEvaluation(
  text: string,
  signal?: AbortSignal,
): Promise<boolean> {
  if (text.length > guardrailMaxTextLength()) {
    return false;
  }
  return !tokenRouter || !(await tokenRouter(text, signal));
}

/**
 * Whether `text` must be prepared incrementally before use. Text that fits one complete
 * evaluation is always evaluated whole and fresh instead.
 */
export async function requiresGuardrailPreparation(text: string): Promise<boolean> {
  if (!guardrailsEnabled()) {
    return false;
  }
  // Invalid settings throw here, so nothing is deferred that could never be prepared.
  guardrailIncrementalSettings();
  return !(await fitsGuardrailEvaluation(text));
}

/** Timing records only the stage and outcome; verdict details stay in the guardrail error. */
function guardrailTimingOutcome(error: unknown): ProcessingSpanOutcome {
  if (
    error instanceof GuardrailError &&
    ['guardrail_blocked', 'guardrail_harm'].includes(error.code)
  ) {
    return 'blocked';
  }
  return 'error';
}

/** Records one guardrail boundary in the processing report; stage and outcome only. */
export function measureGuardrailSpan<T>(
  stage: GuardrailStage,
  callback: () => Promise<T>,
): Promise<T> {
  return measureProcessingSpan(
    { category: 'guardrail', stage, errorOutcome: guardrailTimingOutcome },
    callback,
  );
}

/**
 * Stages whose evaluation may carry images, matching the guardrail service's
 * (`Evaluation.verify_images` in `services/guardrails/nova_guardrails/contracts.py`); change both
 * together.
 */
const GUARDRAIL_IMAGE_STAGES: ReadonlySet<GuardrailStage> = new Set(['input', 'tool_output']);

export async function evaluateGuardrail(
  text: string,
  stage: GuardrailStage,
  signal?: AbortSignal,
  trustedStaticSpans?: TrustedStaticSpan[],
  inputParts?: GuardrailInputPart[],
  images?: readonly GuardrailImage[],
  role?: SandboxToolRole,
  documentSpans?: GuardrailDocumentSpan[],
  origins?: GuardrailOrigins,
): Promise<void> {
  if (!guardrailsEnabled()) {
    return;
  }
  const context = guardrailScope.getStore();
  const hasImages = images != null && images.length > 0;
  const emptyText = !text.trim();
  // A request may consist of images alone; images exist only in provider input and in a
  // generated File's pictures (`screenGeneratedFile`), always in one whole evaluation.
  if (
    !context ||
    text.length > guardrailMaxTextLength() ||
    (hasImages ? !GUARDRAIL_IMAGE_STAGES.has(stage) : emptyText)
  ) {
    throw new GuardrailError('guardrail_unavailable', {
      errorId: randomUUID(),
      ruleIds: [],
      evaluationMs: null,
      stage,
      failureReason:
        context && !hasImages && stage === 'output' && emptyText
          ? 'empty_output'
          : 'invalid_context',
    });
  }
  // Measured from Nova's boundary; the service's internal model timing stays opaque.
  return measureProcessingSpan(
    { category: 'guardrail', stage, errorOutcome: guardrailTimingOutcome },
    () =>
      requestGuardrailVerdict(
        context,
        text,
        stage,
        signal,
        trustedStaticSpans,
        inputParts,
        images,
        role,
        stage === 'input' ? guardrailDocumentSpans(inputParts, documentSpans) : undefined,
        stage === 'input' && inputParts?.length ? origins : undefined,
      ),
  );
}

type GuardrailChunkScanner = (
  context: GuardrailContext,
  inspection: GuardrailInspection,
  stage: GuardrailStage,
  signal?: AbortSignal,
) => Promise<void>;

let chunkScanner: GuardrailChunkScanner | undefined;

/**
 * Registered by the incremental module when it loads, so this module never
 * depends on it. Without a registered scanner, oversized non-input text fails closed.
 */
export function registerGuardrailChunkScanner(scanner: GuardrailChunkScanner): void {
  chunkScanner = scanner;
}

/**
 * The role sent with a whole or chunked evaluation: the service accepts one only for a sandbox
 * tool's result at `tool_output` and for a sandbox tool call's arguments at `output`.
 */
function sandboxRole(stage: GuardrailStage, role?: SandboxToolRole): { role?: SandboxToolRole } {
  const accepted =
    (role === 'sandbox_tool' && stage === 'tool_output') ||
    (role === 'sandbox_call' && stage === 'output');
  return accepted ? { role } : {};
}

function unavailable(stage: GuardrailStage, reason?: 'text_limit'): GuardrailError {
  return new GuardrailError('guardrail_unavailable', {
    errorId: randomUUID(),
    ruleIds: [],
    evaluationMs: null,
    stage,
    ...(reason ? { reason } : {}),
  });
}

/**
 * Inspects text that fits one complete evaluation (`fitsGuardrailEvaluation`: characters and
 * the evaluator's token budget) whole and fresh, exactly as `evaluateGuardrail`. Larger
 * non-input text (tool calls and results, generated output, retrieval, uploads), including
 * dense text within the character bound, is screened chunk by chunk, every chunk a fresh
 * decision by every detector; provider input that large is prepared and reviewed in context instead
 * (`evaluatePreparedGuardrailInput`). Text beyond the admission bound is refused with the
 * `text_limit` reason, never truncated. Invalid guardrail settings reject every evaluation.
 */
export async function evaluateGuardrailText(
  inspection: GuardrailInspection | string,
  stage: GuardrailStage,
  signal?: AbortSignal,
): Promise<void> {
  if (!guardrailsEnabled()) {
    return;
  }
  const incremental = guardrailIncrementalSettings();
  const content: GuardrailInspection =
    typeof inspection === 'string' ? { text: inspection } : inspection;
  const { text, spans = [], images } = content;
  // Images are inspected only with their whole context, so only characters route them.
  if (
    images?.length
      ? text.length <= guardrailMaxTextLength()
      : await fitsGuardrailEvaluation(text, signal)
  ) {
    return evaluateWholeGuardrailText(content, stage, signal);
  }
  if (images?.length) {
    // Images are inspected only with their whole context, which must fit one evaluation.
    const failure = unavailable(stage, 'text_limit');
    logger.warn(
      `guardrails.incremental.rejected phase=admission stage=${stage} text_chars=${text.length} images=${images.length} error_reference=${failure.guardrail.errorId}`,
    );
    throw failure;
  }
  const context = guardrailScope.getStore();
  // Provider input is prepared and reviewed in context (prepareGuardrailContext and
  // reviewGuardrailContext); it never reaches this chunk-only path.
  const scanner = chunkScanner;
  if (
    !context ||
    !scanner ||
    stage === 'input' ||
    !/\S/.test(text) ||
    text.length > incremental.maxCharacters
  ) {
    const failure = unavailable(
      stage,
      text.length > incremental.maxCharacters ? 'text_limit' : undefined,
    );
    logger.warn(
      `guardrails.incremental.rejected phase=admission stage=${stage} text_chars=${text.length} error_reference=${failure.guardrail.errorId}`,
    );
    throw failure;
  }
  // Tool calls, tool results, generated output, retrieval and uploads: every chunk is a
  // fresh decision by every detector. Nothing is reused from or written to the ledger.
  return measureProcessingSpan(
    { category: 'guardrail', stage, errorOutcome: guardrailTimingOutcome },
    () => scanner(context, { text, spans, ...sandboxRole(stage, content.role) }, stage, signal),
  );
}

/**
 * One whole, fresh evaluation of an inspection the caller already routed as fitting one
 * evaluation (`fitsGuardrailEvaluation`); the service still enforces its own bounds.
 */
export async function evaluateWholeGuardrailText(
  inspection: GuardrailInspection,
  stage: GuardrailStage,
  signal?: AbortSignal,
): Promise<void> {
  const { text, spans = [], inputParts, images, role, documentSpans } = inspection;
  const { originSpans, originSkillIds } = inspection;
  const whole = segmentSpans(text, { start: 0, end: text.length }, spans);
  return evaluateGuardrail(
    text,
    stage,
    signal,
    whole.length ? whole : undefined,
    inputParts,
    images,
    sandboxRole(stage, role).role,
    documentSpans,
    originSpans?.length ? { spans: originSpans, skillIds: originSkillIds ?? [] } : undefined,
  );
}

async function requestGuardrailVerdict(
  context: GuardrailContext,
  text: string,
  stage: GuardrailStage,
  signal?: AbortSignal,
  trustedStaticSpans?: TrustedStaticSpan[],
  inputParts?: GuardrailInputPart[],
  images?: readonly GuardrailImage[],
  role?: SandboxToolRole,
  documentSpans?: GuardrailDocumentSpan[],
  origins?: GuardrailOrigins,
): Promise<void> {
  await requestGuardrailDecision(
    context,
    stage,
    {
      path: '/v1/evaluate',
      body: {
        text,
        ...(role ? { role } : {}),
        ...(trustedStaticSpans?.length ? { trusted_static_spans: trustedStaticSpans } : {}),
        ...(inputParts?.length ? { input_parts: inputParts } : {}),
        ...(inputParts?.length && documentSpans?.length ? { document_spans: documentSpans } : {}),
        ...(inputParts?.length && origins?.spans.length ? { origin_spans: origins.spans } : {}),
        ...(images?.length
          ? { images: images.map(({ dataUrl, offset }) => ({ data_url: dataUrl, offset })) }
          : {}),
      },
    },
    signal,
    origins?.skillIds,
  );
}

/**
 * The one skill a block names: only for a custom-skill origin, and only for an ordinal this
 * request assigned to a registered, omittable skill (`guardrailOriginSpans`).
 */
function blockedSkillId(
  verdict: GuardrailVerdict,
  skillIds: readonly string[] | undefined,
): string | undefined {
  const ref = verdict.block_origin_ref;
  if (verdict.block_origin !== 'custom_skill' || ref == null) {
    return undefined;
  }
  return skillIds?.[ref];
}

export type GuardrailVerdict = z.infer<typeof verdictSchema>;

/** A service call: one whole or chunk evaluation, or one contextual review. */
export type GuardrailServiceCall = {
  path: '/v1/evaluate' | '/v1/review';
  body: Record<string, unknown>;
};

/** How a policy block of one call may be reviewed by the classification's reviewer model. */
export type GuardrailReviewOptions = {
  /**
   * Called once, before a reviewer model is consulted, so the caller can release what it held
   * only for the service round-trip (a shared screening slot) during the longer reviewer wait.
   */
  onReview?: () => void;
  /**
   * The longest evidence, in UTF-16 code units, whose approval the caller could act on. A hit
   * above it is not reviewed: the block stands (`unavailable`), and no approval is audited for
   * a request that could not continue anyway.
   */
  maxEvidenceUnits?: number;
};

/**
 * One service decision. Resolves with the verdict only when the service allowed; a block
 * throws a localized refusal; invalid evaluations and service outages use distinct errors.
 */
export async function requestGuardrailDecision(
  context: GuardrailContext,
  stage: GuardrailStage,
  call: GuardrailServiceCall,
  signal?: AbortSignal,
  /** The skill each origin ordinal of `call` stands for; kept here, never sent. */
  originSkillIds?: readonly string[],
  reviewOptions?: GuardrailReviewOptions,
): Promise<GuardrailVerdict> {
  // Before anything is sent: `strict` reaches only a service that will enforce it. Standard,
  // the default, needs no check and adds no wait.
  if (context.jailbreak_policy === 'strict') {
    await assertGuardrailJailbreakPolicySupported(context.jailbreak_policy, signal);
  }
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  if (signal?.aborted) {
    controller.abort();
  }
  let timer: ReturnType<typeof setTimeout> | undefined;
  let failureReason: NonNullable<GuardrailErrorDetails['failureReason']> = 'invalid_configuration';
  let httpStatus: number | undefined;
  let timedOut = false;
  const started = performance.now();
  let responseReceived = false;
  let responseStatus = 200;
  try {
    const settings = guardrailSettings();
    timer = setTimeout(() => {
      timedOut = true;
      abort();
    }, settings.timeout);
    failureReason = 'network_error';
    const response = await fetch(`${settings.url}${call.path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.token}` },
      body: JSON.stringify({ context: guardrailWireContext(context), stage, ...call.body }),
      redirect: 'error',
      signal: controller.signal,
    });
    responseReceived = true;
    responseStatus = response.status;
    httpStatus = response.status;
    if (response.status === 413) {
      // The service refuses text over its configured bound whole, before any evaluation.
      await response.body?.cancel();
      failureReason = 'context_limit';
      throw unavailable(stage, 'text_limit');
    }
    if (!response.ok && ![422, 502, 503].includes(response.status)) {
      await response.body?.cancel();
      failureReason = 'http_error';
      throw new GuardrailError();
    }
    failureReason = 'invalid_response';
    const raw = (
      await readGuardrailBody(
        response.body,
        8192,
        [502, 503].includes(response.status)
          ? 'guardrail_unavailable'
          : 'guardrail_evaluation_failed',
      )
    ).toString('utf8');
    const verdict = verdictSchema.parse(JSON.parse(raw));
    const detectors = new Set<GuardrailDetector>();
    for (const finding of verdict.findings) {
      if (finding.detector) {
        detectors.add(finding.detector);
      }
    }
    const details = {
      errorId: verdict.incident_id ?? randomUUID(),
      ruleIds: [...new Set(verdict.findings.map((finding) => finding.policy))],
      evaluationMs: verdict.evaluation_ms ?? Math.round(performance.now() - started),
      stage,
      safetyProvider: verdict.safety_provider,
      ...(verdict.fingerprint ? { policyFingerprint: verdict.fingerprint } : {}),
      ...(detectors.size > 0 ? { detectors: [...detectors] } : {}),
    };
    if (!response.ok && response.status !== 422) {
      if (verdict.decision !== 'error') {
        throw new GuardrailError('guardrail_evaluation_failed', details);
      }
      throw new GuardrailError(
        verdict.message_key === 'guardrail_evaluation_failed'
          ? 'guardrail_evaluation_failed'
          : 'guardrail_unavailable',
        {
          errorId: details.errorId,
          ruleIds: [],
          evaluationMs: details.evaluationMs,
          stage,
          safetyProvider: details.safetyProvider,
          ...(details.policyFingerprint ? { policyFingerprint: details.policyFingerprint } : {}),
          failureReason: verdict.failure_reason ?? 'service_error',
          ...(verdict.decision === 'error' && verdict.reason != null
            ? { reason: verdict.reason }
            : {}),
        },
      );
    }
    if (
      verdict.decision === 'allow' &&
      response.status === 200 &&
      verdict.findings.length === 0 &&
      verdict.message_key === null &&
      verdict.reason == null
    ) {
      return verdict;
    }
    if (
      verdict.decision === 'block' &&
      [200, 422].includes(response.status) &&
      (verdict.message_key == null ||
        ['guardrail_blocked', 'guardrail_harm'].includes(verdict.message_key)) &&
      (verdict.reason == null ||
        (verdict.reason === 'azure_content_filter' &&
          verdict.safety_provider === 'azure' &&
          verdict.message_key === 'guardrail_blocked')) &&
      (verdict.findings.length > 0 ||
        (verdict.safety_provider === 'azure' &&
          verdict.reason === 'azure_content_filter' &&
          verdict.message_key === 'guardrail_blocked')) &&
      verdict.incident_id
    ) {
      // Only a conversation's provider input has history or assembled origins to point to, and
      // an origin means something only for a request that sent its labels.
      const origin = stage === 'input' && originSkillIds ? verdict.block_origin : undefined;
      const skillId = origin ? blockedSkillId(verdict, originSkillIds) : undefined;
      const refusal = new GuardrailError(verdict.message_key ?? 'guardrail_blocked', {
        ...details,
        ...(verdict.reason === 'azure_content_filter' ? { reason: verdict.reason } : {}),
        ...(stage === 'input' && verdict.block_scope ? { blockScope: verdict.block_scope } : {}),
        ...(origin ? { blockOrigin: origin } : {}),
        ...(skillId ? { skillId } : {}),
      });
      // A service policy block (findings), not a provider's own content filter: the classification's
      // reviewer model, when configured, decides on the exact evidence. Approved continues only
      // after the approval was audited; upheld or unavailable keeps this block.
      let review: GuardrailReviewDecision | undefined;
      if (verdict.reason == null && verdict.findings.length > 0) {
        // The service round-trip is over: whatever the caller held for it (a screening slot)
        // is not needed while a reviewer model, which may take much longer, decides.
        reviewOptions?.onReview?.();
        review = await reviewGuardrailPolicyHit(
          context,
          stage,
          call,
          verdict,
          signal,
          reviewOptions?.maxEvidenceUnits,
        );
      }
      if (review === 'approved') {
        return approvedGuardrailVerdict(verdict);
      }
      if (review) {
        refusal.guardrail.guardrailReview = { decision: review };
      }
      // Closed enums, validated identities and counts only. Never log inspected tool bodies.
      logger.warn(
        `guardrails.request.blocked stage=${stage} reason=${verdict.reason ?? 'policy'} policies=${details.ruleIds.join(',')} block_origin=${origin ?? 'none'} safety_provider=${verdict.safety_provider} model=${verdict.model} fingerprint=${verdict.fingerprint ?? 'none'} trusted_spans=${Array.isArray(call.body.trusted_static_spans) ? call.body.trusted_static_spans.length : 0}${guardrailOperationFields()} classification=${context.classification} correlation_id=${guardrailDiagnosticReference(context.correlation_id)} elapsed_ms=${details.evaluationMs} error_reference=${details.errorId}`,
      );
      throw refusal;
    }
    throw new GuardrailError('guardrail_evaluation_failed');
  } catch (error) {
    // Do not propagate transport/schema exceptions: they can contain inspected content.
    const failure =
      error instanceof GuardrailError
        ? error
        : new GuardrailError(
            responseReceived && ![502, 503].includes(responseStatus)
              ? 'guardrail_evaluation_failed'
              : 'guardrail_unavailable',
          );
    if (['guardrail_unavailable', 'guardrail_evaluation_failed'].includes(failure.code)) {
      if (signal?.aborted) {
        failureReason = 'cancelled';
      } else if (timedOut) {
        failureReason = 'timeout';
      }
      failure.guardrail.failureReason ??= failureReason;
      if (httpStatus !== undefined) {
        failure.guardrail.httpStatus = httpStatus;
      }
    }
    const timedFailure =
      failure.guardrail.evaluationMs === null || failure.guardrail.stage === undefined
        ? new GuardrailError(failure.code, {
            ...failure.guardrail,
            evaluationMs: failure.guardrail.evaluationMs ?? Math.round(performance.now() - started),
            stage,
          })
        : failure;
    scopeErrors.set(context, timedFailure);
    await recordGuardrailBlock(context, timedFailure);
    if (['guardrail_unavailable', 'guardrail_evaluation_failed'].includes(timedFailure.code)) {
      const event =
        timedFailure.code === 'guardrail_unavailable' ? 'unavailable' : 'evaluation_failed';
      logger.warn(
        `guardrails.request.${event} stage=${stage} path=${call.path} reason=${timedFailure.guardrail.failureReason} http_status=${httpStatus ?? 'none'}${guardrailOperationFields()} elapsed_ms=${timedFailure.guardrail.evaluationMs} error_reference=${timedFailure.guardrail.errorId}`,
      );
    }
    throw timedFailure;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

export function newGuardrailCorrelationId(): string {
  return randomUUID();
}
