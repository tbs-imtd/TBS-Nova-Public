import { Schema } from 'mongoose';
import type { InferSchemaType } from 'mongoose';

const RULES = ['self_harm', 'violence', 'harmful_assistance', 'jailbreak', 'hate', 'sexual'];

/**
 * The guardrail result a reviewer model decided on: the guardrail service's structured fields
 * only (closed vocabularies, versions and identifiers). Never content, prompts or model prose.
 */
const guardrailReviewedResultSchema = new Schema(
  {
    stage: {
      type: String,
      required: true,
      enum: ['input', 'output', 'tool_input', 'tool_output', 'retrieval', 'upload'],
    },
    decision: { type: String, required: true, enum: ['allow', 'block', 'error'] },
    findings: {
      type: [
        new Schema(
          {
            policy: { type: String, required: true, enum: RULES },
            severity: { type: String, required: true, enum: ['warning', 'high'] },
            detector: { type: String, default: null, maxlength: 64 },
          },
          { _id: false, strict: 'throw' },
        ),
      ],
      validate: (findings: unknown[]) => findings.length <= 6,
    },
    policyVersion: { type: String, required: true, maxlength: 128 },
    model: { type: String, required: true, maxlength: 64 },
    safetyProvider: { type: String, required: true, enum: ['local', 'azure'] },
    modelVersion: { type: String, default: null, maxlength: 10 },
    incidentId: { type: String, default: null, match: /^[a-f0-9-]{36}$/i },
    messageKey: { type: String, default: null, maxlength: 64 },
    fingerprint: { type: String, default: null, match: /^[0-9a-f]{32}$/ },
    blockScope: { type: String, default: null, maxlength: 32 },
    blockOrigin: { type: String, default: null, maxlength: 32 },
  },
  { _id: false, strict: 'throw' },
);

/**
 * Audit of one reviewer-model decision on a guardrail policy hit: the decision, the internal
 * user id, the time, the rules and the original structured guardrail result. `tenantId` and
 * `eventId` only scope and deduplicate the record. Immutable; never add content.
 */
export const guardrailReviewSchema = new Schema(
  {
    tenantId: { type: String, required: true, maxlength: 128, immutable: true },
    eventId: { type: String, required: true, match: /^[a-f0-9-]{36}$/i, immutable: true },
    userId: { type: String, required: true, maxlength: 128, immutable: true },
    occurredAt: { type: Date, required: true, immutable: true },
    decision: {
      type: String,
      required: true,
      enum: ['approved', 'upheld', 'unavailable'],
      immutable: true,
    },
    rules: {
      type: [String],
      required: true,
      enum: RULES,
      immutable: true,
      validate: (rules: string[]) => rules.length <= 6,
    },
    guardrailResult: { type: guardrailReviewedResultSchema, required: true, immutable: true },
  },
  { collection: 'guardrail_reviews', versionKey: false, strict: 'throw', bufferCommands: false },
);

export type GuardrailReviewRecord = InferSchemaType<typeof guardrailReviewSchema>;

guardrailReviewSchema.index({ tenantId: 1, eventId: 1 }, { unique: true });
guardrailReviewSchema.index({ tenantId: 1, occurredAt: -1, _id: -1 });
guardrailReviewSchema.index({ tenantId: 1, userId: 1, occurredAt: -1, _id: -1 });
