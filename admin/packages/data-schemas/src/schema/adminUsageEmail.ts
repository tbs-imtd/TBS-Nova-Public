import { Schema } from 'mongoose';
import type { AdminUsageEmailSettings } from 'librechat-data-provider';
import type { Types } from 'mongoose';

export interface IAdminUsageEmailSettings extends AdminUsageEmailSettings {
  _id: Types.ObjectId;
  key: string;
  tenantId: string | null;
  updatedBy: Types.ObjectId;
  updatedAt: Date;
}

export interface IAdminUsageEmailDelivery {
  _id: Types.ObjectId;
  tenantId: string | null;
  user: Types.ObjectId;
  month: string;
  periodKey: string;
  status: 'sending' | 'sent' | 'failed' | 'suppressed';
  errorCode?: string;
  createdAt: Date;
  sentAt?: Date;
  resetAt?: Date;
}

const contentSchema = new Schema(
  { subject: { type: String, required: true }, body: { type: String, required: true } },
  { _id: false },
);

export const adminUsageEmailSettingsSchema = new Schema<IAdminUsageEmailSettings>(
  {
    key: { type: String, required: true },
    tenantId: { type: String, default: null },
    enabled: { type: Boolean, required: true },
    autoResetEnabled: { type: Boolean, default: false },
    thresholdPercent: { type: Number, required: true, min: 1, max: 100 },
    content: {
      en: { type: contentSchema, required: true },
      fr: { type: contentSchema, required: true },
    },
    updatedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true },
);
adminUsageEmailSettingsSchema.index({ tenantId: 1, key: 1 }, { unique: true });

export const adminUsageEmailDeliverySchema = new Schema<IAdminUsageEmailDelivery>(
  {
    tenantId: { type: String, default: null },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    month: { type: String, required: true },
    periodKey: { type: String, required: true },
    status: { type: String, enum: ['sending', 'sent', 'failed', 'suppressed'], required: true },
    errorCode: { type: String },
    sentAt: { type: Date },
    resetAt: { type: Date },
  },
  { timestamps: true },
);
adminUsageEmailDeliverySchema.index(
  { tenantId: 1, user: 1, month: 1, periodKey: 1 },
  { unique: true },
);
adminUsageEmailDeliverySchema.index({ tenantId: 1, month: 1, status: 1 });
