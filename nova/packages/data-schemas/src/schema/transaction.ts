import mongoose, { Schema, Document, Types } from 'mongoose';
import type { ModelAssignmentKey, ModelCadPricing } from 'librechat-data-provider';
import type { TransactionAttribution } from '~/types';

// @ts-ignore
export interface ITransaction extends Document {
  user: Types.ObjectId;
  conversationId?: string;
  tokenType: 'prompt' | 'completion' | 'credits' | 'image_generation';
  model?: string;
  endpoint?: string;
  provider?: string;
  agent_id?: string;
  context?: string;
  valueKey?: string;
  rate?: number;
  rateDetail?: Record<string, number>;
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
  inputTokenCount?: number;
  inputTokens?: number;
  writeTokens?: number;
  readTokens?: number;
  textPromptTokens?: number;
  imagePromptTokens?: number;
  completionTokens?: number;
  messageId?: string;
  createdAt?: Date;
  updatedAt?: Date;
  tenantId?: string;
  attribution?: TransactionAttribution;
}

/**
 * Per-model-call attribution (loop iteration, triggering tools, request
 * component byte sizes, cache-write / reasoning tokens). Optional and purely
 * observational: existing records and every other endpoint are unaffected, and
 * nothing here feeds pricing.
 */
const attributionSchema = new Schema<TransactionAttribution>(
  {
    /** `-1` when the model call itself was not observed; see the type doc. */
    iteration: { type: Number },
    triggeringTools: { type: [String], default: undefined },
    inputBytes: {
      system: { type: Number },
      tools: { type: Number },
      skills: { type: Number },
      history: { type: Number },
      total: { type: Number },
    },
    cacheWriteTokens: { type: Number, default: null },
    reasoningTokens: { type: Number, default: null },
  },
  {
    _id: false,
    /**
     * No validators anywhere in this subdocument: it is observability data
     * attached to a *billing* write, so an unexpected provider value must
     * never be able to reject the transaction it rides on.
     */
  },
);

const transactionSchema: Schema<ITransaction> = new Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
      required: true,
    },
    conversationId: {
      type: String,
      ref: 'Conversation',
      index: true,
    },
    tokenType: {
      type: String,
      enum: ['prompt', 'completion', 'credits', 'image_generation'],
      required: true,
    },
    model: {
      type: String,
      index: true,
    },
    endpoint: {
      type: String,
      index: true,
    },
    provider: {
      type: String,
      index: true,
    },
    agent_id: {
      type: String,
      index: true,
    },
    context: {
      type: String,
    },
    valueKey: {
      type: String,
    },
    rate: Number,
    rateDetail: { type: Map, of: Number },
    rawAmount: Number,
    tokenValue: Number,
    finopsTokenValue: Number,
    userCredits: { type: Number, min: 0 },
    estimatedCadCost: { type: Number, min: 0 },
    pricingSource: { type: String, enum: ['legacy', 'model_policy'], index: true },
    pricingPolicyVersion: { type: Number, min: 1, index: true },
    pricingCatalogueVersion: String,
    assignmentRole: {
      type: String,
      enum: [
        'chat_default',
        'work_default',
        'title_generation',
        'memory_agent',
        'protected_b_default_agent',
        'protected_b_source_analysis',
        'protected_b_knowledge_base',
        'deep_research',
        'agent_translation',
        'agent_builder_describe',
        'agent_builder_runtime',
      ],
      index: true,
    },
    billingModelId: { type: String, index: true },
    isPtuBacked: { type: Boolean, index: true },
    pricingSnapshot: {
      inputCadPerMillion: { type: Number, min: 0 },
      outputCadPerMillion: { type: Number, min: 0 },
      cachedInputCadPerMillion: { type: Number, min: 0 },
      cacheWriteCadPerMillion: { type: Number, min: 0 },
    },
    inputTokenCount: { type: Number },
    inputTokens: { type: Number },
    writeTokens: { type: Number },
    readTokens: { type: Number },
    textPromptTokens: { type: Number },
    imagePromptTokens: { type: Number },
    completionTokens: { type: Number },
    messageId: { type: String },
    tenantId: {
      type: String,
      index: true,
    },
    attribution: { type: attributionSchema, default: undefined },
  },
  {
    timestamps: true,
  },
);

export default transactionSchema;
