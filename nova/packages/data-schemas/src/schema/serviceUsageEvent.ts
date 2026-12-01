import { Schema } from 'mongoose';
import type { IServiceUsageEvent } from '~/types';

const usageMetricSchema = new Schema(
  {
    metric: { type: String, required: true, immutable: true },
    unit: { type: String, required: true, immutable: true },
    value: { type: Number, required: true, min: 0, immutable: true },
  },
  { _id: false },
);

const sourceSchema = new Schema(
  {
    component: { type: String, required: true, immutable: true },
    adapterVersion: { type: Number, required: true, min: 1, immutable: true },
    serviceVersion: { type: String, required: false, immutable: true },
  },
  { _id: false },
);

const serviceUsageEventSchema = new Schema<IServiceUsageEvent>({
  schemaVersion: { type: Number, required: true, min: 1, immutable: true },
  eventId: { type: String, required: true, unique: true, immutable: true },
  occurredAt: { type: Date, required: true, index: true, immutable: true },
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true, immutable: true },
  service: { type: String, required: true, index: true, immutable: true },
  operation: { type: String, required: true, index: true, immutable: true },
  requestId: { type: String, required: false, immutable: true },
  serviceRequestId: { type: String, required: false, immutable: true },
  conversationId: { type: String, required: false, index: true, immutable: true },
  messageId: { type: String, required: false, immutable: true },
  runId: { type: String, required: false, immutable: true },
  classification: {
    type: String,
    enum: ['unclassified', 'protected_b'],
    required: true,
    index: true,
    immutable: true,
  },
  interactionMode: {
    type: String,
    enum: ['chat', 'work', 'unknown'],
    required: true,
    index: true,
    immutable: true,
  },
  durationMs: { type: Number, required: false, min: 0, immutable: true },
  outcome: {
    type: String,
    enum: ['success', 'error', 'timeout'],
    required: true,
    immutable: true,
  },
  coverage: {
    type: String,
    enum: ['measured', 'estimated', 'unavailable'],
    required: true,
    immutable: true,
  },
  usage: { type: [usageMetricSchema], required: true, immutable: true },
  source: { type: sourceSchema, required: true, immutable: true },
  costCad: { type: Number, required: true, default: 0, min: 0, immutable: true },
  creditValue: { type: Number, required: true, default: 0, min: 0, immutable: true },
  billableToUser: { type: Boolean, required: true, default: false, immutable: true },
  billingStatus: {
    type: String,
    enum: ['pending', 'processing', 'recorded', 'failed'],
    required: false,
    index: true,
  },
  billingUpdatedAt: { type: Date, required: false },
  pricingPolicyVersion: { type: String, required: false, immutable: true },
  createdAt: { type: Date, required: true, default: Date.now, immutable: true },
});

serviceUsageEventSchema.index({ service: 1, occurredAt: -1 });
serviceUsageEventSchema.index({ operation: 1, occurredAt: -1 });

export default serviceUsageEventSchema;
