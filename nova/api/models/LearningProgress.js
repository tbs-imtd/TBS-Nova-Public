const mongoose = require('mongoose');

const { Schema } = mongoose;

const CompletionSchema = new Schema(
  {
    id: { type: String, required: true, trim: true },
    completedAt: { type: Date, required: true },
    contentVersion: { type: String, default: null, trim: true },
    source: {
      type: String,
      enum: ['server_derived', 'legacy_import'],
      default: 'legacy_import',
    },
  },
  { _id: false },
);

const ChecklistEntrySchema = new Schema(
  {
    id: { type: String, required: true, trim: true },
    items: { type: [String], default: [] },
    itemVersions: { type: Map, of: String, default: {} },
  },
  { _id: false },
);

const KnowledgeCheckEntrySchema = new Schema(
  {
    id: { type: String, required: true, trim: true },
    correctAnswers: { type: Number, required: true, min: 0 },
    totalQuestions: { type: Number, required: true, min: 1 },
    attempts: { type: Number, default: 1, min: 1 },
    firstCorrectAttempt: { type: Number, default: null, min: 1 },
    completedAt: { type: Date, required: true },
    contentVersion: { type: String, default: null, trim: true },
    source: {
      type: String,
      enum: ['server_derived', 'legacy_import'],
      default: 'legacy_import',
    },
  },
  { _id: false },
);

const LearningPreferencesSchema = new Schema(
  {
    role: { type: String, default: null, trim: true },
    confidence: {
      type: String,
      enum: ['beginner', 'intermediate', 'pro', null],
      default: null,
    },
    goalPathId: { type: String, default: null, trim: true },
  },
  { _id: false },
);

const LastVisitSchema = new Schema(
  {
    kind: {
      type: String,
      enum: ['home', 'path', 'module', 'lab', 'explore', 'support', 'updates'],
      required: true,
    },
    id: { type: String, default: null, trim: true },
  },
  { _id: false },
);

const LearningProgressSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    tenantId: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    schemaVersion: { type: Number, default: 2 },
    generation: { type: Number, default: 0, min: 0 },
    revision: { type: Number, default: 0, min: 0 },
    appliedMutationIds: { type: [String], default: [] },
    appliedResetMutationIds: { type: [String], default: [] },
    legacyMigrationCompleted: { type: Boolean, default: false },
    startedPathIds: { type: [String], default: [] },
    startedLabIds: { type: [String], default: [] },
    completedModules: { type: [CompletionSchema], default: [] },
    completedLabs: { type: [CompletionSchema], default: [] },
    completedPaths: { type: [CompletionSchema], default: [] },
    checklistByModule: { type: [ChecklistEntrySchema], default: [] },
    labStepsByLab: { type: [ChecklistEntrySchema], default: [] },
    knowledgeChecks: { type: [KnowledgeCheckEntrySchema], default: [] },
    preferences: { type: LearningPreferencesSchema, default: null },
    lastVisit: { type: LastVisitSchema, default: null },
    lastActivityAt: { type: Date, default: null },
    activityWeeks: { type: [String], default: [] },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
  },
);

module.exports =
  mongoose.models.LearningProgress || mongoose.model('LearningProgress', LearningProgressSchema);
