import { z } from 'zod';

export const DEFAULT_GUARDRAIL_REPORT_EMAIL = 'user-b451814b@example.gc.ca';

/** Single plain mailbox only; never a URI, recipient list or mail header/query string. */
export const guardrailReportEmailSchema = z
  .string()
  .max(254)
  .email()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._+-]*@[A-Za-z0-9.-]+$/)
  .refine((mailbox) => !/\s/.test(mailbox));

/** Boundary at which Nova asked the guardrail service for a verdict. */
export const guardrailStageSchema = z.enum([
  'input',
  'output',
  'tool_input',
  'tool_output',
  'retrieval',
  'upload',
]);

/**
 * Closed vocabulary naming which check produced a finding. Never a matched value, excerpt,
 * score or model explanation, so it is safe to show users.
 */
export const guardrailDetectorSchema = z.enum(['safety_model']);

/** Content-free operational causes; never provider messages, URLs or inspected text. */
export const guardrailFailureReasonSchema = z.enum([
  'timeout',
  'cancelled',
  'network_error',
  'http_error',
  'invalid_response',
  'invalid_configuration',
  'invalid_context',
  'empty_output',
  'provider_content_filter',
  'service_error',
  'detector_error',
  'audit_unavailable',
  'configuration_changed',
  'authentication_failed',
  'content_filter',
  'rate_limited',
  'deployment_unavailable',
  'context_limit',
  'incomplete',
]);

/**
 * Which class of conversation content a block lies in, so the person can be told what would let
 * them continue: the message being sent, the previous answer with its tool results, or an
 * earlier message. A class only: never a position, a message identifier or inspected text.
 */
export const guardrailBlockScopeSchema = z.enum([
  'current_message',
  'last_exchange',
  'earlier_history',
]);

/**
 * Where the content every blocking hit lies in came from, as Nova's server assembled the request:
 * the person's own message, a custom skill primed into it, saved memory, Nova's system
 * instructions, an assembled document, a previous answer or a tool result. A class only; absent
 * when hits span origins or could not be attributed.
 */
export const guardrailBlockOriginSchema = z.enum([
  'user',
  'custom_skill',
  'memory',
  'system',
  'document',
  'assistant',
  'tool',
]);

/** A skill's database identifier as Nova stores it; never a name, path or body. */
export const guardrailSkillIdSchema = z.string().regex(/^[a-f0-9]{24}$/);

/**
 * Values from retired guardrails: classification marking and the sensitive-information rail
 * with its detectors. Saved errors may still carry them; they are dropped on replay so the rest
 * of the details, including the error reference, survive and render as a generic refusal.
 */
const retiredGuardrailValues: ReadonlySet<unknown> = new Set([
  'classification_leak',
  'security_marking',
  'sensitive_data',
  'person_name',
  'email_address',
  'phone_number',
  'payment_card',
  'iban',
  'canadian_sin',
]);

function withoutRetiredGuardrailValues(value: unknown): unknown {
  return Array.isArray(value) ? value.filter((item) => !retiredGuardrailValues.has(item)) : value;
}

/**
 * Outcome of the AI review a policy hit can receive before Nova decides to block. A closed
 * vocabulary only: never the reviewed content, the reviewing model, its reasoning or scores.
 * - `approved`: the review found the hit legitimate and the request continued.
 * - `upheld`: the review confirmed the hit and the request was blocked.
 * - `unavailable`: the review could not run, so the original guardrail block applied.
 */
export const guardrailReviewDecisionSchema = z.enum(['approved', 'upheld', 'unavailable']);

/** Upper bound on approvals counted for one turn; larger values are rejected. */
export const GUARDRAIL_REVIEW_MAX_APPROVALS = 100;

const guardrailApprovalCountSchema = z.number().int().min(1).max(GUARDRAIL_REVIEW_MAX_APPROVALS);

/**
 * Payload of `GUARDRAIL_REVIEW_EVENT`. With `approved`, `count` is the cumulative number of hits
 * AI review has approved in this turn so far (absent means 1), so a replayed or repeated event
 * never inflates the total: clients keep the highest count seen. Not valid with other decisions.
 */
export const guardrailReviewSchema = z
  .object({
    decision: guardrailReviewDecisionSchema,
    count: guardrailApprovalCountSchema.optional(),
  })
  .strict()
  .refine((review) => review.count == null || review.decision === 'approved');

/**
 * Review of the hit that blocked a request, carried in `GuardrailErrorDetails.guardrailReview`.
 * Only outcomes that end in a block are valid there; anything else is dropped on replay.
 */
export const guardrailBlockReviewSchema = z
  .object({ decision: z.enum(['upheld', 'unavailable']) })
  .strict();

/** Server-sent event announcing an AI review outcome for the request being generated. */
export const GUARDRAIL_REVIEW_EVENT = 'on_guardrail_review';

/**
 * Persisted on the user message as `metadata.guardrailReview` when one or more hits in that
 * turn were approved by AI review and the request continued. `count` is the cumulative number of
 * approved hits (default 1), the same value as the turn's latest approval event. Blocking outcomes are recorded on the error message, never here.
 */
export const guardrailApprovalMetadataSchema = z
  .object({
    decision: z.literal('approved'),
    count: guardrailApprovalCountSchema.optional(),
  })
  .strict();

export type GuardrailReviewDecision = z.infer<typeof guardrailReviewDecisionSchema>;
export type GuardrailReview = z.infer<typeof guardrailReviewSchema>;
export type GuardrailBlockReview = z.infer<typeof guardrailBlockReviewSchema>;
export type GuardrailApprovalMetadata = z.infer<typeof guardrailApprovalMetadataSchema>;

export const guardrailErrorDetailsSchema = z.object({
  errorId: z.string().uuid(),
  /** Server error occurrence in UTC; absent on older saved errors, never synthesized on replay. */
  occurredAt: z
    .string()
    .datetime()
    .refine((timestamp) => !/\s/.test(timestamp))
    .optional()
    .catch(undefined),
  ruleIds: z.preprocess(
    withoutRetiredGuardrailValues,
    z
      .array(z.enum(['self_harm', 'violence', 'harmful_assistance', 'jailbreak', 'hate', 'sexual']))
      .max(6),
  ),
  evaluationMs: z.number().int().min(0).max(86400000).nullable(),
  reason: z
    .enum([
      'text_limit',
      'file_withheld',
      'message_too_large',
      'azure_content_filter',
      'invalid_evaluator_decision',
      /** The chat model gave no response; no safety check failed or blocked anything. */
      'provider_unreachable',
    ])
    .optional(),
  failureReason: guardrailFailureReasonSchema.optional().catch(undefined),
  httpStatus: z.number().int().min(100).max(599).optional(),
  /** Evaluator identity from the service, never the chat model or an endpoint. */
  safetyProvider: z.enum(['local', 'azure']).optional().catch(undefined),
  policyFingerprint: z
    .string()
    .regex(/^[a-f0-9]{32}$/)
    .optional()
    .catch(undefined),
  /** Absent on errors recorded before stage diagnostics or raised before evaluation. */
  stage: guardrailStageSchema.optional(),
  /** Input blocks only, and only when every hit lies in one class; absent otherwise. */
  blockScope: guardrailBlockScopeSchema.optional().catch(undefined),
  /** Input blocks only, and only when every hit lies in one origin; absent otherwise. */
  blockOrigin: guardrailBlockOriginSchema.optional().catch(undefined),
  /**
   * With `blockOrigin: 'custom_skill'` only: the one active skill, primed for the caller in this
   * turn, that every blocking hit lies in, so the caller can retry once without it. Absent when
   * the evidence names no single such skill.
   */
  skillId: guardrailSkillIdSchema.optional().catch(undefined),
  detectors: z.preprocess(
    withoutRetiredGuardrailValues,
    z.array(guardrailDetectorSchema).max(1).optional(),
  ),
  /** Policy blocks only: the AI review of the blocking hit; absent when none was attempted. */
  guardrailReview: guardrailBlockReviewSchema.optional().catch(undefined),
});

export type GuardrailStage = z.infer<typeof guardrailStageSchema>;
export type GuardrailDetector = z.infer<typeof guardrailDetectorSchema>;
export type GuardrailBlockScope = z.infer<typeof guardrailBlockScopeSchema>;
export type GuardrailBlockOrigin = z.infer<typeof guardrailBlockOriginSchema>;

/** Public metadata only; never include inspected content or personal identifiers. */
export type GuardrailErrorDetails = z.infer<typeof guardrailErrorDetailsSchema>;

/** RAG upload rules use a separate allowlist from the chat safety model. */
export const uploadGuardrailDetailsSchema = guardrailErrorDetailsSchema.extend({
  ruleIds: z.array(z.enum(['jailbreak', 'protected_material', 'hate'])).max(1),
});

export type UploadGuardrailDetails = z.infer<typeof uploadGuardrailDetailsSchema>;

/** Server-sent event announcing safety preparation of a large context before it is used. */
export const GUARDRAIL_PREPARATION_EVENT = 'on_guardrail_preparation';

/**
 * Preparation progress shown to the user. Phases and counts only: never content, sizes in
 * characters or tokens, configuration or failure details.
 * - `preparing`: screening chunks the service has not screened before; `completed` of `total`.
 * - `reviewing`: the fresh contextual safety review of the current request.
 * - `ai_review`: an AI review of a flagged hit is deciding whether the request may continue.
 * - `ready`: preparation and review passed; the request proceeds.
 */
export const guardrailPreparationProgressSchema = z
  .object({
    phase: z.enum(['preparing', 'reviewing', 'ai_review', 'ready']),
    completed: z.number().int().min(0).max(1_000_000),
    total: z.number().int().min(0).max(1_000_000),
  })
  .strict()
  .refine((progress) => progress.completed <= progress.total);

export type GuardrailPreparationProgress = z.infer<typeof guardrailPreparationProgressSchema>;

/**
 * Request field for the single explicit retry offered when a guardrail block names the skill
 * whose content was flagged. It only removes that skill from the retried turn: the server
 * keeps its own ACL, scoping and screening, and never adds access or replays earlier tool
 * calls. The identifier is a skill document id; nothing else is accepted.
 */
export const guardrailSkillRetrySchema = z
  .object({
    skillId: z.string().regex(/^[a-f0-9]{24}$/),
  })
  .strict();

export type GuardrailSkillRetry = z.infer<typeof guardrailSkillRetrySchema>;

/**
 * Data of a `GUARDRAIL_REVIEW_EVENT`. An approval carries the request's cumulative,
 * server-counted approvals (`count`), so a replayed or resumed event sets the status rather than
 * adding to it; a blocking outcome carries only its decision (the error renders the block).
 */
export const guardrailReviewEventSchema = z.union([
  guardrailApprovalMetadataSchema,
  guardrailBlockReviewSchema,
]);

export type GuardrailReviewEvent = z.infer<typeof guardrailReviewEventSchema>;
