import mongoose, { Schema, Document, Types } from 'mongoose';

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
}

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
  },
  {
    timestamps: true,
  },
);

transactionSchema.index({ createdAt: 1, tokenType: 1 }, { name: 'finops_createdAt_tokenType' });
transactionSchema.index({ user: 1, createdAt: -1 }, { name: 'admin_usage_user_createdAt' });
transactionSchema.index(
  { tenantId: 1, tokenType: 1, createdAt: 1 },
  { name: 'admin_overview_tenant_tokenType_createdAt' },
);

export default transactionSchema;
