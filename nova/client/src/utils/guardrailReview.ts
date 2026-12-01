import {
  guardrailReviewSchema,
  GUARDRAIL_REVIEW_MAX_APPROVALS,
  guardrailApprovalMetadataSchema,
} from 'librechat-data-provider';
import type { TMessage, GuardrailReview } from 'librechat-data-provider';

/** Validated review outcome from a server event; anything malformed or extra is rejected. */
export function parseGuardrailReview(data: unknown): GuardrailReview | undefined {
  const parsed = guardrailReviewSchema.safeParse(data);
  return parsed.success ? parsed.data : undefined;
}

/**
 * Approved hits recorded on a user message, or 0. Stored values that do not match the closed
 * contract (unknown decisions, extra fields, out-of-range counts) show nothing.
 */
export function guardrailApprovalCount(message?: Pick<TMessage, 'metadata'> | null): number {
  const parsed = guardrailApprovalMetadataSchema.safeParse(message?.metadata?.guardrailReview);
  return parsed.success ? (parsed.data.count ?? 1) : 0;
}

function withApprovalCount<T extends Pick<TMessage, 'metadata'>>(message: T, count: number): T {
  return {
    ...message,
    metadata: {
      ...message.metadata,
      guardrailReview: {
        decision: 'approved',
        count: Math.min(count, GUARDRAIL_REVIEW_MAX_APPROVALS),
      },
    },
  };
}

/**
 * The user message with at least `count` approved hits, for an `approved` review event carrying
 * the turn's cumulative count. Idempotent: a replayed, repeated or older event never raises the
 * total, and the same object is returned when nothing changes.
 */
export function mergeGuardrailApproval<T extends Pick<TMessage, 'metadata'>>(
  message: T,
  count: number,
): T {
  return count > guardrailApprovalCount(message) ? withApprovalCount(message, count) : message;
}

/**
 * The server's finalized request message, keeping approvals seen live in this stream when the
 * server copy reports fewer, so a caption shown during generation does not vanish at the end.
 * The server copy is authoritative for everything else.
 */
export function keepGuardrailApprovals<T extends Pick<TMessage, 'metadata'>>(
  serverMessage: T,
  liveMessage?: Pick<TMessage, 'metadata'> | null,
): T {
  return mergeGuardrailApproval(serverMessage, guardrailApprovalCount(liveMessage));
}
