import { Schema, Document, Types } from 'mongoose';

export interface IMonthlyUsage extends Document {
  user: Types.ObjectId;
  usage: number;
  month: string;
  customQuota?: number | null;
  lastResetDate?: Date;
  resetCount?: number;
  selfServiceResetCount: number;
}

const monthlyUsageSchema = new Schema<IMonthlyUsage>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      index: true,
      required: true,
    },
    usage: {
      type: Number,
      default: 0,
    },
    month: {
      type: String,
      required: true,
    },
    customQuota: {
      type: Number,
      default: null,
    },
    lastResetDate: {
      type: Date,
      default: Date.now,
    },
    resetCount: {
      type: Number,
      default: 0,
    },
    selfServiceResetCount: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  { timestamps: true },
);

monthlyUsageSchema.index({ user: 1, month: 1 }, { unique: true });

export default monthlyUsageSchema;
