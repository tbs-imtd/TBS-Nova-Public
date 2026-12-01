import { Schema, Document, Types } from 'mongoose';

export interface IUsageResetLog extends Document {
  user: Types.ObjectId;
  month: string;
  previousUsage: number;
  monthGrossBeforeReset: number;
  resetBy: Types.ObjectId;
  resetByEmail?: string;
  resetByName?: string;
  createdAt?: Date;
  updatedAt?: Date;
  tenantId?: string;
}

const usageResetLogSchema = new Schema<IUsageResetLog>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    month: {
      type: String,
      required: true,
      index: true,
    },
    previousUsage: {
      type: Number,
      required: true,
      default: 0,
    },
    monthGrossBeforeReset: {
      type: Number,
      required: true,
      default: 0,
    },
    resetBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    resetByEmail: {
      type: String,
      default: '',
      trim: true,
    },
    resetByName: {
      type: String,
      default: '',
      trim: true,
    },
    tenantId: {
      type: String,
      index: true,
    },
  },
  { timestamps: true },
);

usageResetLogSchema.index({ user: 1, createdAt: -1 });

export default usageResetLogSchema;
