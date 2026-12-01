const mongoose = require('mongoose');
const {
  LEARNING_EVENT_RETENTION_INDEX_NAME,
  learningEventRetentionSeconds,
} = require('./learningEventRetention');

const { Schema } = mongoose;

const LearningEventMetadataSchema = new Schema(
  {
    templateId: { type: String, trim: true },
    branch: { type: String, trim: true },
    resourceId: { type: String, trim: true },
    href: { type: String, trim: true },
    stepId: { type: String, trim: true },
    entryPoint: { type: String, trim: true },
    destination: { type: String, trim: true },
    interactionMode: { type: String, enum: ['chat', 'work'] },
    classification: {
      type: String,
      enum: ['unclassified', 'protected_b'],
    },
    attempt: { type: Number, min: 1, max: 100 },
    completionPercent: { type: Number, min: 0, max: 100 },
    resultCount: { type: Number, min: 0, max: 1000 },
    hadResults: { type: Boolean },
  },
  { _id: false },
);

const LearningEventSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    tenantId: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    eventName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    pathId: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    moduleId: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    labId: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    knowledgeCheckId: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    helpId: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    result: {
      type: String,
      enum: ['correct', 'incorrect', null],
      default: null,
      index: true,
    },
    audience: {
      type: String,
      enum: ['beginner', 'intermediate', 'pro', null],
      default: null,
      index: true,
    },
    source: {
      type: String,
      default: 'learning_hub',
      trim: true,
      index: true,
    },
    locale: {
      type: String,
      default: null,
      trim: true,
    },
    metadata: {
      type: LearningEventMetadataSchema,
      default: () => ({}),
    },
  },
  {
    timestamps: true,
  },
);

LearningEventSchema.index({ createdAt: -1, eventName: 1 });
LearningEventSchema.index({ createdAt: -1, moduleId: 1 });
LearningEventSchema.index({ createdAt: -1, pathId: 1 });
LearningEventSchema.index({ createdAt: -1, labId: 1 });
LearningEventSchema.index({ source: 1, createdAt: -1 });
LearningEventSchema.index({ tenantId: 1, source: 1, createdAt: -1 });
LearningEventSchema.index(
  { createdAt: 1 },
  {
    name: LEARNING_EVENT_RETENTION_INDEX_NAME,
    expireAfterSeconds: learningEventRetentionSeconds,
  },
);

module.exports =
  mongoose.models.LearningEvent || mongoose.model('LearningEvent', LearningEventSchema);
