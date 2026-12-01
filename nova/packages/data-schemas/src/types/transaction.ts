import type { ModelAssignmentKey, ModelCadPricing } from 'librechat-data-provider';

/**
 * UTF-8 byte sizes of each component of a single outbound model request.
 * `total` is the sum of the other members.
 */
export interface TransactionInputBytes {
  /** System / instructions text sent with this call. */
  system: number;
  /** Serialized tool definitions bound to this call. */
  tools: number;
  /** Skill bodies injected into the message list. */
  skills: number;
  /** Remaining conversation history (excludes system and skill bodies). */
  history: number;
  /** `system + tools + skills + history`. */
  total: number;
}

/**
 * Per-model-call attribution for a single transaction, so token spend can be
 * broken down by loop iteration and by which part of the request paid for it.
 * Observability only — never an input to pricing (see `applyBillingAttribution`
 * in `api/models/Transaction.js` for the separate *billing* attribution).
 */
export interface TransactionAttribution {
  /**
   * 0-based index of the model call within the run (first call of the turn is
   * 0), or `-1` when the call was not observed — e.g. usage recorded outside
   * the agent graph, where only the provider token details are known.
   */
  iteration: number;
  /** Names of the tool calls whose results immediately precede this model call. */
  triggeringTools: string[];
  inputBytes: TransactionInputBytes;
  /** Provider-reported cache-write tokens, or `null` when not reported. */
  cacheWriteTokens: number | null;
  /** Provider-reported reasoning tokens, or `null` when not reported. */
  reasoningTokens: number | null;
}

export interface TransactionData {
  user: string;
  conversationId: string;
  tokenType: string;
  model?: string;
  endpoint?: string;
  provider?: string;
  agent_id?: string;
  context?: string;
  valueKey?: string;
  rate?: number;
  rawAmount?: number;
  tokenValue?: number;
  finopsTokenValue?: number;
  userCredits?: number;
  estimatedCadCost?: number;
  pricingSource?: 'legacy' | 'model_policy';
  pricingPolicyVersion?: number;
  pricingCatalogueVersion?: string;
  assignmentRole?: ModelAssignmentKey;
  billingModelId?: string;
  isPtuBacked?: boolean;
  pricingSnapshot?: ModelCadPricing;
  inputTokens?: number;
  writeTokens?: number;
  readTokens?: number;
  textPromptTokens?: number;
  imagePromptTokens?: number;
  completionTokens?: number;
  messageId?: string;
  inputTokenCount?: number;
  rateDetail?: Record<string, number>;
  tenantId?: string;
  attribution?: TransactionAttribution;
}
