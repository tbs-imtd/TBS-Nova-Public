import { Schema } from 'mongoose';
import {
  MAX_MODEL_CATALOGUE_ENTRIES,
  MODEL_ASSIGNMENT_KEYS,
  MODEL_POLICY_SCHEMA_VERSION,
  TRANSITIONAL_MODEL_ASSIGNMENT_KEYS,
} from 'librechat-data-provider';
import type {
  ModelAssignment,
  ModelAssignmentKey,
  ModelAssignmentPreset,
  ModelBillingPolicyEntry,
  ModelCadPricing,
  ModelPolicyAuthor,
  ModelPolicyScope,
} from 'librechat-data-provider';
import type { IModelPolicy, PersistedModelPolicyAssignments } from '~/types/modelPolicy';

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

const assignmentPresetSchema = new Schema<ModelAssignmentPreset>(
  {
    reasoningEffort: {
      type: String,
      enum: ['auto', 'none', 'minimal', 'low', 'medium', 'high', 'xhigh'],
      required: true,
      default: 'auto',
    },
    verbosity: {
      type: String,
      enum: ['auto', 'low', 'medium', 'high'],
      required: true,
      default: 'auto',
    },
    allowUserReasoningOverride: { type: Boolean, required: true, default: false },
    onUnavailable: {
      type: String,
      enum: ['use_catalogue_fallback', 'fail_closed'],
      required: true,
      default: 'fail_closed',
    },
  },
  { _id: false },
);

const assignmentSchema = new Schema<ModelAssignment>(
  {
    modelId: { type: String, required: true, trim: true, maxlength: 200 },
    preset: { type: assignmentPresetSchema, required: true },
  },
  { _id: false },
);

const assignmentsSchema = new Schema<PersistedModelPolicyAssignments>(
  {
    chat_default: { type: assignmentSchema },
    work_default: { type: assignmentSchema },
    title_generation: { type: assignmentSchema },
    memory_agent: { type: assignmentSchema },
    protected_b_default_agent: { type: assignmentSchema },
    protected_b_source_analysis: { type: assignmentSchema },
    protected_b_knowledge_base: { type: assignmentSchema },
    deep_research: { type: assignmentSchema },
    agent_translation: { type: assignmentSchema },
    agent_builder_describe: { type: assignmentSchema },
    agent_builder_runtime: { type: assignmentSchema },
  },
  { _id: false },
);

const pricingSchema = new Schema<ModelCadPricing>(
  {
    inputCadPerMillion: { type: Number, required: true, min: 0 },
    outputCadPerMillion: { type: Number, required: true, min: 0 },
    cachedInputCadPerMillion: { type: Number, min: 0 },
    cacheWriteCadPerMillion: { type: Number, min: 0 },
  },
  { _id: false },
);

const billingEntrySchema = new Schema<ModelBillingPolicyEntry>(
  {
    modelId: { type: String, required: true, trim: true, maxlength: 200 },
    ptuBacked: { type: Boolean, required: true },
    pricing: { type: pricingSchema, required: true },
  },
  { _id: false },
);

const transitionalAssignmentKeys = new Set<ModelAssignmentKey>(TRANSITIONAL_MODEL_ASSIGNMENT_KEYS);

const hasEveryAssignment = (assignments: PersistedModelPolicyAssignments): boolean =>
  MODEL_ASSIGNMENT_KEYS.every(
    (key: ModelAssignmentKey) => transitionalAssignmentKeys.has(key) || assignments[key] != null,
  );

const modelPolicySchema = new Schema<IModelPolicy>(
  {
    schemaVersion: {
      type: Number,
      enum: [MODEL_POLICY_SCHEMA_VERSION],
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
    catalogueVersion: {
      type: String,
      required: true,
      match: /^[a-f0-9]{64}$/,
      immutable: (document: IModelPolicy) => document.status !== 'draft',
    },
    changeSummary: {
      type: String,
      required: true,
      trim: true,
      minlength: 1,
      maxlength: 500,
      immutable: (document: IModelPolicy) => document.status !== 'draft',
    },
    assignments: {
      type: assignmentsSchema,
      required: true,
      immutable: (document: IModelPolicy) => document.status !== 'draft',
      validate: {
        validator(this: IModelPolicy, assignments: PersistedModelPolicyAssignments) {
          return this.status === 'draft' || hasEveryAssignment(assignments);
        },
        message: 'Published model policy versions require every registered assignment',
      },
    },
    billing: {
      type: [billingEntrySchema],
      required: true,
      default: [],
      immutable: (document: IModelPolicy) => document.status !== 'draft',
      validate: {
        validator(entries: ModelBillingPolicyEntry[]) {
          return entries.length <= MAX_MODEL_CATALOGUE_ENTRIES;
        },
        message: `Model policy billing cannot exceed ${MAX_MODEL_CATALOGUE_ENTRIES} entries`,
      },
    },
    createdBy: { type: authorSchema, required: true, immutable: true },
    createdAt: { type: Date, required: true, immutable: true },
    updatedBy: { type: authorSchema, required: true },
    updatedAt: { type: Date, required: true },
    publishedBy: {
      type: authorSchema,
      required(this: IModelPolicy) {
        return this.status === 'published' || this.status === 'superseded';
      },
    },
    publishedAt: {
      type: Date,
      required(this: IModelPolicy) {
        return this.status === 'published' || this.status === 'superseded';
      },
    },
    supersededAt: {
      type: Date,
      required(this: IModelPolicy) {
        return this.status === 'superseded';
      },
    },
    supersededByVersion: {
      type: Number,
      min: 1,
      required(this: IModelPolicy) {
        return this.status === 'superseded';
      },
    },
  },
  {
    minimize: false,
    optimisticConcurrency: true,
  },
);

modelPolicySchema.index({ 'scope.kind': 1, 'scope.key': 1, version: 1 }, { unique: true });
modelPolicySchema.index(
  { 'scope.kind': 1, 'scope.key': 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'published' },
    name: 'one_published_model_policy_per_scope',
  },
);
modelPolicySchema.index(
  { 'scope.kind': 1, 'scope.key': 1, status: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'draft' },
    name: 'one_draft_model_policy_per_scope',
  },
);
modelPolicySchema.index({ 'scope.kind': 1, 'scope.key': 1, createdAt: -1, version: -1 });

export default modelPolicySchema;
