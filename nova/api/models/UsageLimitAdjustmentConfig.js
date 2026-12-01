const mongoose = require('mongoose');
const {
  DEFAULT_MAX_USAGE_RESETS_PER_MONTH,
  MAX_USAGE_RESETS_PER_MONTH,
} = require('librechat-data-provider');

const { Schema } = mongoose;

const usageLimitAdjustmentConfigSchema = new Schema(
  {
    singletonKey: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
    },
    maxUsageResetsPerMonth: {
      type: Number,
      required: true,
      default: DEFAULT_MAX_USAGE_RESETS_PER_MONTH,
      min: 1,
      max: MAX_USAGE_RESETS_PER_MONTH,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: false,
    },
  },
  { timestamps: true },
);

module.exports =
  mongoose.models.UsageLimitAdjustmentConfig ||
  mongoose.model('UsageLimitAdjustmentConfig', usageLimitAdjustmentConfigSchema);
