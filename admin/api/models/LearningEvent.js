const mongoose = require('mongoose');

const { Schema } = mongoose;

const LearningEventSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    eventName: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    moduleId: {
      type: String,
      default: null,
      trim: true,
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
      type: Schema.Types.Mixed,
      default: {},
    },
  },
  {
    timestamps: true,
  },
);

LearningEventSchema.index({ createdAt: -1, eventName: 1 });
LearningEventSchema.index({ createdAt: -1, moduleId: 1 });
LearningEventSchema.index({ source: 1, createdAt: -1 });

module.exports =
  mongoose.models.LearningEvent || mongoose.model('LearningEvent', LearningEventSchema);
