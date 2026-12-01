import { Schema } from 'mongoose';

import type { Model, Types } from 'mongoose';

import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';

export interface NotificationReleaseState {
  userId: Types.ObjectId;
  tenantId?: string;
  acknowledgedKey: string;
  leaseToken?: string;
  leaseNotificationId?: string;
  leaseExpiresAt?: Date;
}

const schema = new Schema<NotificationReleaseState>(
  {
    userId: { type: Schema.Types.ObjectId, required: true, immutable: true },
    tenantId: { type: String, immutable: true },
    acknowledgedKey: { type: String, default: '' },
    leaseToken: String,
    leaseNotificationId: String,
    leaseExpiresAt: Date,
  },
  { timestamps: true },
);
schema.index({ tenantId: 1, userId: 1 }, { unique: true });
applyTenantIsolation(schema);

export function createNotificationReleaseStateModel(
  mongoose: typeof import('mongoose'),
): Model<NotificationReleaseState> {
  return (
    mongoose.models.NotificationReleaseState ||
    mongoose.model<NotificationReleaseState>('NotificationReleaseState', schema)
  );
}
