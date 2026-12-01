import mongoose, { Schema, type Document, type Types } from 'mongoose';
import { EModelEndpoint } from 'librechat-data-provider';

export interface IModelBillingEntry {
  modelKey: string;
  creditMultiplier: number;
}

export interface IModelBillingConfig extends Document {
  singletonKey: string;
  ptuCreditMultiplier: number;
  ptuModelKey?: string | null;
  ptuBillingEntries: IModelBillingEntry[];
  scopedEndpoints: string[];
  updatedBy?: Types.ObjectId;
}

const modelBillingEntrySchema = new Schema<IModelBillingEntry>(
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
  { _id: false },
);

const modelBillingConfigSchema = new Schema<IModelBillingConfig>(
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
      type: [modelBillingEntrySchema],
      default: [],
    },
    scopedEndpoints: {
      type: [String],
      default: [EModelEndpoint.azureOpenAI],
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: false,
    },
  },
  { timestamps: true },
);

export default modelBillingConfigSchema;
