import { Schema } from 'mongoose';
import type { IUsageLimitAdjustment } from '~/types';

const usageLimitAdjustmentSchema = new Schema<IUsageLimitAdjustment>(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
      immutable: true,
    },
    tenantId: {
      type: String,
      index: true,
      immutable: true,
    },
    resetUsage: {
      type: Boolean,
      required: true,
      immutable: true,
    },
    upgradeToPro: {
      type: Boolean,
      required: true,
      immutable: true,
    },
    justification: {
      type: String,
      required: true,
      maxlength: 2000,
      immutable: true,
    },
    outcome: {
      type: String,
      enum: ['processing', 'applied', 'failed'],
      required: true,
      default: 'processing',
      index: true,
    },
    previousAccountType: {
      type: String,
      required: true,
      immutable: true,
    },
    newAccountType: {
      type: String,
    },
    previousUsage: {
      type: Number,
      required: true,
      min: 0,
      immutable: true,
    },
    newUsage: {
      type: Number,
      min: 0,
    },
    previousQuota: {
      type: Number,
      min: 0,
    },
    newQuota: {
      type: Number,
      min: 0,
    },
    failureCode: {
      type: String,
    },
    appliedAt: {
      type: Date,
    },
  },
  { timestamps: true },
);

usageLimitAdjustmentSchema.index({ tenantId: 1, user: 1, createdAt: -1 });
usageLimitAdjustmentSchema.index({ tenantId: 1, resetUsage: 1, outcome: 1, createdAt: -1 });

export default usageLimitAdjustmentSchema;
