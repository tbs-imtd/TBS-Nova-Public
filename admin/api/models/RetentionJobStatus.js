const mongoose = require('mongoose');

const { Schema } = mongoose;

const PendingFileCleanupSchema = new Schema(
  {
    user: {
      type: Schema.Types.Mixed,
      required: false,
    },
    conversationId: {
      type: String,
      required: false,
    },
    file_id: {
      type: String,
      required: true,
    },
    filepath: {
      type: String,
      required: true,
    },
    source: {
      type: String,
      required: false,
    },
    embedded: {
      type: Boolean,
      required: false,
    },
  },
  { _id: false },
);

const RetentionJobStatusSchema = new Schema(
  {
    jobName: {
      type: String,
      required: true,
      unique: true,
    },
    lastStartedAt: {
      type: Date,
      default: null,
    },
    lastSucceededAt: {
      type: Date,
      default: null,
    },
    lastFailedAt: {
      type: Date,
      default: null,
    },
    lastStatus: {
      type: String,
      default: 'idle',
      enum: ['idle', 'running', 'success', 'failed', 'skipped'],
    },
    lastSummary: {
      type: Schema.Types.Mixed,
      default: null,
    },
    lastError: {
      type: String,
      default: null,
    },
    pendingFileCleanup: {
      type: [PendingFileCleanupSchema],
      default: [],
    },
  },
  {
    timestamps: true,
  },
);

module.exports =
  mongoose.models.RetentionJobStatus ||
  mongoose.model('RetentionJobStatus', RetentionJobStatusSchema);
