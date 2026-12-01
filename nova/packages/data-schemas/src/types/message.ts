import type { TFeedbackRating, TFeedbackTag, ProcessingTiming } from 'librechat-data-provider';
import type { Document } from 'mongoose';

// @ts-ignore
export interface IMessage extends Document {
  messageId: string;
  conversationId: string;
  user: string;
  model?: string;
  endpoint?: string;
  conversationSignature?: string;
  clientId?: string;
  invocationId?: number;
  parentMessageId?: string;
  tokenCount?: number;
  summaryTokenCount?: number;
  sender?: string;
  text?: string;
  summary?: string;
  isCreatedByUser: boolean;
  isTemporary?: boolean;
  unfinished?: boolean;
  error?: boolean;
  finish_reason?: string;
  feedback?: {
    rating: TFeedbackRating;
    tag: TFeedbackTag | undefined;
    text?: string;
  };
  _meiliIndex?: boolean;
  files?: unknown[];
  knowledgeBases?: string[];
  plugin?: {
    latest?: string;
    inputs?: unknown[];
    outputs?: string;
  };
  plugins?: unknown[];
  content?: unknown[];
  thread_id?: string;
  iconURL?: string;
  addedConvo?: boolean;
  metadata?: {
    classification?: 'unclassified' | 'protected_b';
    /**
     * User messages only: hits in this turn that AI review approved, letting the request
     * continue. Decision and count only; never reviewed content, model or reasoning.
     */
    guardrailReview?: { decision: 'approved'; count?: number };
    [key: string]: unknown;
  };
  contextMeta?: {
    calibrationRatio?: number;
    encoding?: string;
  };
  attachments?: unknown[];
  /** Skills the user invoked manually via the `$` popover on this turn. UI-only metadata for `SkillPills`. */
  manualSkills?: string[];
  /**
   * Skills auto-primed on this turn via `always-apply` frontmatter. Persisted
   * at turn time so pinned badges survive later flips of the skill's
   * `alwaysApply` flag — the audit trail follows what actually ran, not what
   * the current catalog says.
   */
  alwaysAppliedSkills?: string[];
  /** Verbatim excerpts the user quoted to reference on this turn. UI-only metadata for `MessageQuotes`. */
  quotes?: string[];
  /** Server-measured processing time; absent on historical and user messages. */
  processingTiming?: ProcessingTiming;
  expiredAt?: Date | null;
  tenantId?: string;
  createdAt?: Date;
  updatedAt?: Date;
}
