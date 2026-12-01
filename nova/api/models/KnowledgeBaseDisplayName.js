const mongoose = require('mongoose');

const { Schema } = mongoose;

const KnowledgeBaseDisplayNameSchema = new Schema(
  {
    kbId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },
    displayNameEn: {
      type: String,
      default: '',
      trim: true,
    },
    displayNameFr: {
      type: String,
      default: '',
      trim: true,
    },
    isVisible: {
      type: Boolean,
      default: true,
      index: true,
    },
    dataClassification: {
      type: [String],
      enum: ['unclassified', 'protected_b'],
      default: () => ['unclassified'],
      index: true,
    },
    queryParamsJson: {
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
  mongoose.models.KnowledgeBaseDisplayName ||
  mongoose.model('KnowledgeBaseDisplayName', KnowledgeBaseDisplayNameSchema);
