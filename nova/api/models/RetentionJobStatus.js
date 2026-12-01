const mongoose = require('mongoose');
const { fileSchema } = require('@librechat/data-schemas');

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
    storageKey: {
      type: String,
      required: false,
    },
    storageRegion: {
      type: String,
      required: false,
    },
    source: {
      type: String,
      required: false,
    },
    embedded: {
      type: Boolean,
      required: false,
    },
    tenantId: {
      type: String,
      required: false,
    },
    renderedPreview: {
      type: fileSchema.path('renderedPreview').schema,
      default: undefined,
    },
    metadata: {
      codeEnvRef: {
        type: new Schema(
          {
            kind: {
              type: String,
              enum: ['skill', 'agent', 'user'],
              required: true,
            },
            id: { type: String, required: true },
            storage_session_id: { type: String, required: true },
            file_id: { type: String, required: true },
            version: { type: Number },
          },
          { _id: false },
        ),
        default: undefined,
      },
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
