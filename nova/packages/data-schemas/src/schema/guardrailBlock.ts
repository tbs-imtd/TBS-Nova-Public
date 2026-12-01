import { Schema } from 'mongoose';
import type { InferSchemaType } from 'mongoose';

/** Operational projection only. Never add content, conversation IDs or provider diagnostics. */
export const guardrailBlockSchema = new Schema(
  {
    tenantId: { type: String, required: true, maxlength: 128, immutable: true },
    eventId: { type: String, required: true, match: /^[a-f0-9-]{36}$/i, immutable: true },
    userId: { type: String, required: true, maxlength: 128, immutable: true },
    occurredAt: { type: Date, required: true, immutable: true },
    rules: {
      type: [String],
      required: true,
      enum: [
        'self_harm',
        'violence',
        'harmful_assistance',
        'jailbreak',
        'hate',
        'sexual',
        'azure_content_filter',
      ],
      immutable: true,
      validate: (rules: string[]) => rules.length > 0 && rules.length <= 7,
    },
  },
  { collection: 'guardrail_blocks', versionKey: false, strict: 'throw', bufferCommands: false },
);

export type GuardrailBlockRecord = InferSchemaType<typeof guardrailBlockSchema>;

guardrailBlockSchema.index({ tenantId: 1, eventId: 1 }, { unique: true });
guardrailBlockSchema.index({ tenantId: 1, occurredAt: -1, _id: -1 });
guardrailBlockSchema.index({ tenantId: 1, userId: 1, occurredAt: -1, _id: -1 });
guardrailBlockSchema.index({ occurredAt: 1 }, { expireAfterSeconds: 365 * 86400 });
