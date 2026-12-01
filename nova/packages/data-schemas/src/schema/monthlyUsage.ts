import { Schema, Document, Types } from 'mongoose';

export interface IMonthlyUsage extends Document {
  user: Types.ObjectId;
  usage: number;
  month: string;
  customQuota?: number | null;
  lastResetDate?: Date;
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
    selfServiceResetCount: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  { timestamps: true },
);

monthlyUsageSchema.index({ user: 1, month: 1 }, { unique: true });
monthlyUsageSchema.index({ month: 1, user: 1 });

export default monthlyUsageSchema;
