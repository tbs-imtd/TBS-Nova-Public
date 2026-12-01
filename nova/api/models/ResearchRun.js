const mongoose = require('mongoose');

const { Schema } = mongoose;

const ResearchRunSchema = new Schema(
  {
    runId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    conversationId: {
      type: String,
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['queued', 'running', 'completed', 'cancelled', 'failed', 'expired'],
      required: true,
      index: true,
    },
    active: {
      type: Boolean,
      default: false,
      index: true,
    },
    activeUserSlot: {
      type: Number,
      default: null,
    },
    activeOrgSlot: {
      type: Number,
      default: null,
    },
    startedAt: {
      type: Date,
      required: true,
    },
    completedAt: {
      type: Date,
      default: null,
    },
    requestMessageId: {
      type: String,
      default: null,
    },
    responseMessageId: {
      type: String,
      default: null,
    },
    events: {
      type: [Schema.Types.Mixed],
      default: [],
    },
    result: {
      type: Schema.Types.Mixed,
      default: null,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: null,
    },
    error: {
      type: String,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

ResearchRunSchema.index({ user: 1, startedAt: -1 });
ResearchRunSchema.index({ 'metadata.organizationId': 1, startedAt: -1 });
ResearchRunSchema.index(
  { user: 1, activeUserSlot: 1 },
  {
    unique: true,
    partialFilterExpression: {
      active: true,
      activeUserSlot: { $type: 'number' },
    },
  },
);
ResearchRunSchema.index(
  { 'metadata.organizationId': 1, activeOrgSlot: 1 },
  {
    unique: true,
    partialFilterExpression: {
      active: true,
      activeOrgSlot: { $type: 'number' },
      'metadata.organizationId': { $type: 'string' },
    },
  },
);

module.exports = mongoose.models.ResearchRun || mongoose.model('ResearchRun', ResearchRunSchema);
