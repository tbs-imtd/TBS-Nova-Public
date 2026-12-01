const mongoose = require('mongoose');
const { QualityTiers, CostTiers, CapabilityTags } = require('~/server/constants/modelMetadata');

const { Schema } = mongoose;

const ModelMetadataSchema = new Schema(
  {
    modelKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      index: true,
    },
    qualityTier: {
      type: String,
      enum: [...QualityTiers, null],
      default: null,
    },
    costTier: {
      type: String,
      enum: [...CostTiers, null],
      default: null,
    },
    capabilities: {
      type: [String],
      default: [],
      validate: {
        validator: (arr) => arr.every((tag) => CapabilityTags.includes(tag)),
        message: (props) => `Invalid capability tag in: ${props.value}`,
      },
    },
    descriptionEn: {
      type: String,
      default: '',
      trim: true,
    },
    descriptionFr: {
      type: String,
      default: '',
      trim: true,
    },
    displayNameEn: {
      type: String,
      trim: true,
    },
    displayNameFr: {
      type: String,
      trim: true,
    },
    ragLlmCode: {
      type: String,
      default: '',
      trim: true,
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
  mongoose.models.ModelMetadata || mongoose.model('ModelMetadata', ModelMetadataSchema);
