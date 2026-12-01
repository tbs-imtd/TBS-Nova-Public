import { Schema } from 'mongoose';
import type { Types } from 'mongoose';

export interface IUsageEmailUnsubscribe {
  user: Types.ObjectId;
  tenantId: string | null;
  tokenHash: string;
  preferenceVersion: string | null;
  expiresAt: Date;
}

export const usageEmailUnsubscribeSchema = new Schema<IUsageEmailUnsubscribe>({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  tenantId: { type: String, default: null },
  tokenHash: { type: String, required: true },
  preferenceVersion: { type: String, default: null },
  expiresAt: { type: Date, required: true },
});
usageEmailUnsubscribeSchema.index({ tokenHash: 1 }, { unique: true });
usageEmailUnsubscribeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
