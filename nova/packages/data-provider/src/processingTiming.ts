import { z } from 'zod';

/**
 * Server-measured processing time for one assistant response.
 *
 * The total is wall-clock elapsed time measured with a monotonic clock, never the sum of
 * spans: model, tool, and guardrail calls can overlap. Spans carry only durations and
 * allowlisted descriptors; prompts, outputs, arguments, URLs, identifiers, policy findings,
 * and exception text must never be stored here.
 */
export const PROCESSING_TIMING_VERSION = 1;
export const PROCESSING_TIMING_MAX_SPANS = 100;
export const PROCESSING_TIMING_MAX_MS = 86_400_000;
export const PROCESSING_TIMING_MAX_ATTEMPT = 99;
/** Upper bound for the serialized snapshot; 100 spans fit well within it. */
export const PROCESSING_TIMING_MAX_BYTES = 24_576;
/** Model and tool names already shown to the conversation owner; rejects paths and URLs. */
export const PROCESSING_TIMING_LABEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;

export const processingTimingCategories = [
  'setup',
  'guardrail',
  'model',
  'tool',
  'retrieval',
  'memory',
] as const;
export const processingTimingGuardrailStages = [
  'input',
  'output',
  'tool_input',
  'tool_output',
  'retrieval',
  'upload',
] as const;
export const processingTimingOutcomes = [
  'success',
  'blocked',
  'error',
  'cancelled',
  'incomplete',
] as const;
export const processingTimingStatuses = ['completed', 'interrupted', 'failed'] as const;
export const processingTimingModes = ['response', 'continuation'] as const;

export type ProcessingTimingCategory = (typeof processingTimingCategories)[number];
export type ProcessingTimingGuardrailStage = (typeof processingTimingGuardrailStages)[number];
export type ProcessingTimingOutcome = (typeof processingTimingOutcomes)[number];
export type ProcessingTimingStatus = (typeof processingTimingStatuses)[number];
export type ProcessingTimingMode = (typeof processingTimingModes)[number];

/** Returns a label only when it is a short identifier; anything else is dropped, not rewritten. */
export function sanitizeProcessingTimingLabel(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  // Provider resource names (for example ARNs) can embed account identifiers.
  if (!PROCESSING_TIMING_LABEL_PATTERN.test(value) || /^arn:/i.test(value)) {
    return undefined;
  }
  return value;
}

const durationSchema = z.number().int().min(0).max(PROCESSING_TIMING_MAX_MS);
const spanIdSchema = z.string().regex(/^s\d{1,4}$/);

export const processingTimingSpanSchema = z
  .object({
    id: spanIdSchema,
    parentId: spanIdSchema.optional(),
    category: z.enum(processingTimingCategories),
    stage: z.enum(processingTimingGuardrailStages).optional(),
    label: z
      .string()
      .refine((value) => sanitizeProcessingTimingLabel(value) === value)
      .optional(),
    startMs: durationSchema,
    /** Absent when the call never reported completion; missing time is never zero. */
    durationMs: durationSchema.optional(),
    attempt: z.number().int().min(1).max(PROCESSING_TIMING_MAX_ATTEMPT),
    outcome: z.enum(processingTimingOutcomes),
  })
  .strict()
  .refine((span) => (span.outcome === 'incomplete') === (span.durationMs === undefined), {
    message: 'Only incomplete spans may omit their duration',
  })
  .refine((span) => span.stage === undefined || span.category === 'guardrail', {
    message: 'Only guardrail spans have a stage',
  });

export const processingTimingSchema = z
  .object({
    version: z.literal(PROCESSING_TIMING_VERSION),
    totalMs: durationSchema,
    status: z.enum(processingTimingStatuses),
    mode: z.enum(processingTimingModes),
    /** False when any call is incomplete, spans were dropped, or work was not instrumented. */
    complete: z.boolean(),
    spans: z.array(processingTimingSpanSchema).max(PROCESSING_TIMING_MAX_SPANS),
    droppedSpans: z.number().int().min(0).max(PROCESSING_TIMING_MAX_MS),
  })
  .strict()
  .superRefine((timing, ctx) => {
    const ids = new Set<string>();
    for (const span of timing.spans) {
      if (ids.has(span.id)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Duplicate span id' });
        return;
      }
      ids.add(span.id);
      if (span.startMs + (span.durationMs ?? 0) > timing.totalMs) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Span exceeds total' });
        return;
      }
    }
    for (const span of timing.spans) {
      if (span.parentId !== undefined && !ids.has(span.parentId)) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Unknown parent span' });
        return;
      }
    }
    const hasGaps =
      timing.droppedSpans > 0 || timing.spans.some((span) => span.outcome === 'incomplete');
    if (timing.complete && hasGaps) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Incomplete timing marked complete' });
      return;
    }
    if (JSON.stringify(timing).length > PROCESSING_TIMING_MAX_BYTES) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Timing snapshot too large' });
    }
  });

export type ProcessingTimingSpan = z.infer<typeof processingTimingSpanSchema>;
export type ProcessingTiming = z.infer<typeof processingTimingSchema>;

/** Validates untrusted or persisted timing; invalid data is treated as absent. */
export function parseProcessingTiming(value: unknown): ProcessingTiming | undefined {
  if (value == null) {
    return undefined;
  }
  const result = processingTimingSchema.safeParse(value);
  return result.success ? result.data : undefined;
}
