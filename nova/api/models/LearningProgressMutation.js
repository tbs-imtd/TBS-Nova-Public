const mongoose = require('mongoose');

const { Schema } = mongoose;

const LearningProgressMutationSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    mutationId: { type: String, required: true, trim: true },
    tenantId: { type: String, default: null, trim: true, index: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);

LearningProgressMutationSchema.index({ user: 1, mutationId: 1 }, { unique: true });
LearningProgressMutationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports =
  mongoose.models.LearningProgressMutation ||
  mongoose.model('LearningProgressMutation', LearningProgressMutationSchema);
