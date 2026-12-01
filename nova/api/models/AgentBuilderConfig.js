const mongoose = require('mongoose');

const { Schema } = mongoose;

const AgentBuilderConfigSchema = new Schema(
  {
    singletonKey: {
      type: String,
      required: true,
      unique: true,
      default: 'default',
    },
    builderProvider: {
      type: String,
      default: '',
      trim: true,
    },
    builderModel: {
      type: String,
      default: '',
      trim: true,
    },
    runtimeProvider: {
      type: String,
      default: '',
      trim: true,
    },
    runtimeModel: {
      type: String,
      default: '',
      trim: true,
    },
    translationProvider: {
      type: String,
      default: '',
      trim: true,
    },
    translationModel: {
      type: String,
      default: '',
      trim: true,
    },
    showModelPickerToAdmins: {
      type: Boolean,
      default: false,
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
  mongoose.models.AgentBuilderConfig ||
  mongoose.model('AgentBuilderConfig', AgentBuilderConfigSchema);
