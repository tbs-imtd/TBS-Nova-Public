import { Schema } from 'mongoose';
import {
  FINOPS_POLICY_SCHEMA_VERSION,
  MAX_FINOPS_ALERT_RECIPIENTS,
  MAX_FINOPS_ALERT_THRESHOLDS,
  MAX_FINOPS_USER_OVERRIDES,
} from 'librechat-data-provider';
import type {
  FinOpsAlertPolicy,
  FinOpsPolicySettings,
  FinOpsTierEnvelope,
  FinOpsUserEnvelopeOverride,
  ModelPolicyAuthor,
  ModelPolicyScope,
} from 'librechat-data-provider';
import type { IFinOpsPolicy } from '~/types/finOpsPolicy';

const authorSchema = new Schema<ModelPolicyAuthor>(
  {
    id: { type: String, required: true, trim: true, maxlength: 200 },
    displayName: { type: String, trim: true, maxlength: 160 },
  },
  { _id: false },
);

const scopeSchema = new Schema<ModelPolicyScope>(
  {
    kind: { type: String, enum: ['global'], required: true, immutable: true },
    key: { type: String, enum: ['global'], required: true, immutable: true },
  },
  { _id: false },
);

const tierEnvelopeSchema = new Schema<FinOpsTierEnvelope>(
  {
    monthlyBudgetCAD: { type: Number, min: 0, max: 1_000_000_000, default: null },
  },
  { _id: false },
);

const userOverrideSchema = new Schema<FinOpsUserEnvelopeOverride>(
  {
    userId: { type: String, required: true, trim: true, maxlength: 200 },
    email: { type: String, trim: true, maxlength: 320 },
    displayName: { type: String, trim: true, maxlength: 160 },
    monthlyBudgetCAD: { type: Number, required: true, min: 0, max: 1_000_000_000 },
  },
  { _id: false },
);

const alertPolicySchema = new Schema<FinOpsAlertPolicy>(
  {
    thresholdsPercent: {
      type: [Number],
      required: true,
      validate: {
        validator(values: number[]) {
          return (
            values.length >= 1 &&
            values.length <= MAX_FINOPS_ALERT_THRESHOLDS &&
            values.every((value) => Number.isInteger(value) && value >= 1 && value <= 100) &&
            new Set(values).size === values.length
          );
        },
        message: 'FinOps alert thresholds must be unique percentages between 1 and 100',
      },
    },
    forecastOverrunEnabled: { type: Boolean, required: true },
    recipientEmails: {
      type: [String],
      required: true,
      validate: {
        validator(values: string[]) {
          const normalized = values.map((value) => value.trim().toLowerCase());
          return (
            values.length <= MAX_FINOPS_ALERT_RECIPIENTS &&
            new Set(normalized).size === normalized.length
          );
        },
        message: 'FinOps alert recipients must be unique',
      },
    },
  },
  { _id: false },
);

const settingsSchema = new Schema<FinOpsPolicySettings>(
  {
    currency: { type: String, enum: ['CAD'], required: true },
    enforcementMode: { type: String, enum: ['soft_request_boundary'], required: true },
    organizationMonthlyBudgetCAD: {
      type: Number,
      min: 0,
      max: 1_000_000_000,
      default: null,
    },
    tiers: {
      type: new Schema(
        {
          plus: { type: tierEnvelopeSchema, required: true },
          pro: { type: tierEnvelopeSchema, required: true },
        },
        { _id: false },
      ),
      required: true,
    },
    userOverrides: {
      type: [userOverrideSchema],
      required: true,
      default: [],
      validate: {
        validator(overrides: FinOpsUserEnvelopeOverride[]) {
          return (
            overrides.length <= MAX_FINOPS_USER_OVERRIDES &&
            new Set(overrides.map((override) => override.userId)).size === overrides.length
          );
        },
        message: 'FinOps user envelope overrides must have unique user IDs',
      },
    },
    alerts: { type: alertPolicySchema, required: true },
  },
  { _id: false },
);

const finOpsPolicySchema = new Schema<IFinOpsPolicy>(
  {
    schemaVersion: {
      type: Number,
      enum: [FINOPS_POLICY_SCHEMA_VERSION],
      required: true,
      immutable: true,
    },
    scope: { type: scopeSchema, required: true, immutable: true },
    version: { type: Number, required: true, min: 1, immutable: true },
    status: {
      type: String,
      enum: ['draft', 'published', 'superseded'],
      required: true,
      index: true,
    },
    changeSummary: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 500,
      immutable: (document: IFinOpsPolicy) => document.status !== 'draft',
    },
    settings: {
      type: settingsSchema,
      required: true,
      immutable: (document: IFinOpsPolicy) => document.status !== 'draft',
    },
    createdBy: { type: authorSchema, required: true, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
    updatedBy: { type: authorSchema, required: true },
    updatedAt: { type: Date, required: true },
    publishedBy: {
      type: authorSchema,
      required(this: IFinOpsPolicy) {
        return this.status === 'published' || this.status === 'superseded';
      },
    },
    publishedAt: {
      type: Date,
      required(this: IFinOpsPolicy) {
        return this.status === 'published' || this.status === 'superseded';
      },
    },
    supersededAt: {
      type: Date,
      required(this: IFinOpsPolicy) {
        return this.status === 'superseded';
      },
    },
    supersededByVersion: {
      type: Number,
      min: 1,
      required(this: IFinOpsPolicy) {
        return this.status === 'superseded';
      },
    },
  },
  {
    minimize: false,
    optimisticConcurrency: true,
  },
);

finOpsPolicySchema.index({ 'scope.kind': 1, 'scope.key': 1, version: 1 }, { unique: true });
finOpsPolicySchema.index(
  { 'scope.kind': 1, 'scope.key': 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'published' },
    name: 'one_published_finops_policy_per_scope',
  },
);
finOpsPolicySchema.index(
  { 'scope.kind': 1, 'scope.key': 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'draft' },
    name: 'one_draft_finops_policy_per_scope',
  },
);
finOpsPolicySchema.index({ 'scope.kind': 1, 'scope.key': 1, createdAt: -1, version: -1 });

export default finOpsPolicySchema;
