import type { Model } from 'mongoose';
import type { IUsageLimitAdjustment } from '~/types';
import usageLimitAdjustmentSchema from '~/schema/usageLimitAdjustment';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';

export function createUsageLimitAdjustmentModel(
  mongoose: typeof import('mongoose'),
): Model<IUsageLimitAdjustment> {
  applyTenantIsolation(usageLimitAdjustmentSchema);
  return (
    mongoose.models.UsageLimitAdjustment ||
    mongoose.model<IUsageLimitAdjustment>('UsageLimitAdjustment', usageLimitAdjustmentSchema)
  );
}
