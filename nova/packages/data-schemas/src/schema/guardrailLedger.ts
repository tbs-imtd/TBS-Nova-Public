import { Schema } from 'mongoose';
import type {
  IGuardrailScanWindow,
  IGuardrailReviewReceipt,
  IGuardrailContextPreparation,
} from '~/types';

const digestField = {
  type: String,
  required: true,
  match: /^[0-9a-f]{64}$/,
  immutable: true,
} as const;
const fingerprintField = {
  type: String,
  required: true,
  match: /^[0-9a-f]{32}$/,
  immutable: true,
} as const;
const countField = { type: Number, required: true, min: 0, max: 1_000_000_000 } as const;

// The identity (key, scope, configuration, stage, role) is immutable. The attestation, its
// expiry and the MAC change only when the ledger renews a record that already expired; the MAC
// still covers every field, so no write without the ledger secret can extend or forge one.
export const guardrailScanWindowSchema = new Schema<IGuardrailScanWindow>(
  {
    key: digestField,
    scopeKey: digestField,
    fingerprint: fingerprintField,
    stage: { type: String, required: true, maxlength: 32, immutable: true },
    role: { type: String, required: true, maxlength: 32, immutable: true },
    characters: countField,
    tokens: countField,
    attestationToken: { type: String, required: true, match: /^[A-Za-z0-9_-]{43}$/ },
    attestationExpiresAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    mac: { type: String, required: true, match: /^[0-9a-f]{64}$/ },
    tenantId: { type: String, index: true, immutable: true },
  },
  { versionKey: false, timestamps: { createdAt: true, updatedAt: false } },
);

// Chunks are content-addressed within one scope and configuration: a live record is kept.
guardrailScanWindowSchema.index({ key: 1 }, { unique: true });
guardrailScanWindowSchema.index({ scopeKey: 1, fingerprint: 1 });
guardrailScanWindowSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const guardrailContextPreparationSchema = new Schema<IGuardrailContextPreparation>(
  {
    key: digestField,
    scopeKey: digestField,
    fingerprint: fingerprintField,
    stage: { type: String, required: true, maxlength: 32, immutable: true },
    status: {
      type: String,
      enum: ['pending', 'ready', 'failed', 'cancelled'],
      required: true,
    },
    leaseOwner: { type: String, default: null, maxlength: 64 },
    leaseExpiresAt: { type: Date, required: true },
    version: { type: Number, required: true, min: 0 },
    units: countField,
    windows: countField,
    completedWindows: countField,
    scannedWindows: countField,
    characters: countField,
    preparedId: { type: String, default: null, maxlength: 64 },
    readyAt: { type: Date, default: null },
    expiresAt: { type: Date, required: true },
    mac: { type: String, default: null, match: /^[0-9a-f]{64}$/ },
    tenantId: { type: String, index: true, immutable: true },
  },
  { versionKey: false, timestamps: true },
);

guardrailContextPreparationSchema.index({ key: 1 }, { unique: true });
guardrailContextPreparationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Immutable: a receipt is never extended or rewritten; an expired one is removed and a new
// approval writes a new one.
export const guardrailReviewReceiptSchema = new Schema<IGuardrailReviewReceipt>(
  {
    key: digestField,
    scopeKey: digestField,
    fingerprint: fingerprintField,
    stage: { type: String, required: true, maxlength: 32, immutable: true },
    auditEventId: {
      type: String,
      required: true,
      match: /^[a-f0-9-]{36}$/i,
      immutable: true,
    },
    expiresAt: { type: Date, required: true, immutable: true },
    mac: { type: String, required: true, match: /^[0-9a-f]{64}$/, immutable: true },
    tenantId: { type: String, index: true, immutable: true },
  },
  { versionKey: false, timestamps: { createdAt: true, updatedAt: false } },
);

guardrailReviewReceiptSchema.index({ key: 1 }, { unique: true });
guardrailReviewReceiptSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
