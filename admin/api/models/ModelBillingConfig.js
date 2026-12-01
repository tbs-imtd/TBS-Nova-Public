const mongoose = require('mongoose');
const { EModelEndpoint } = require('librechat-data-provider');

const { Schema } = mongoose;

const ModelBillingEntrySchema = new Schema(
  {
    modelKey: {
      type: String,
      required: true,
      trim: true,
    },
    creditMultiplier: {
      type: Number,
      required: true,
      min: 0,
      max: 1,
    },
  },
  {
    _id: false,
  },
);

const ModelBillingConfigSchema = new Schema(
  {
    singletonKey: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
    },
    ptuCreditMultiplier: {
      type: Number,
      required: true,
      default: 0.1,
      min: 0,
      max: 1,
    },
    ptuModelKey: {
      type: String,
      default: null,
      trim: true,
    },
    ptuBillingEntries: {
      type: [ModelBillingEntrySchema],
      default: [],
    },
    scopedEndpoints: {
      type: [String],
      default: [EModelEndpoint.azureOpenAI],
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
  mongoose.models.ModelBillingConfig ||
  mongoose.model('ModelBillingConfig', ModelBillingConfigSchema);
