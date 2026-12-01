const mongoose = require('mongoose');

const { Schema } = mongoose;

const RetentionPolicyConfigSchema = new Schema(
  {
    singletonKey: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
    },
    standardConversationRetentionDays: {
      type: Number,
      required: true,
      default: 30,
      min: 1,
      max: 365,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: false,
    },
  },
  {
    timestamps: true,
  },
);

module.exports =
  mongoose.models.RetentionPolicyConfig ||
  mongoose.model('RetentionPolicyConfig', RetentionPolicyConfigSchema);
