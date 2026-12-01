import type { IUsageEmailUnsubscribe } from '~/schema/usageEmailUnsubscribe';
import type { Model } from 'mongoose';
import { usageEmailUnsubscribeSchema } from '~/schema/usageEmailUnsubscribe';
import { applyTenantIsolation } from './plugins/tenantIsolation';

export function createUsageEmailUnsubscribeModel(
  mongoose: typeof import('mongoose'),
): Model<IUsageEmailUnsubscribe> {
  applyTenantIsolation(usageEmailUnsubscribeSchema);
  return (
    mongoose.models.UsageEmailUnsubscribe ||
    mongoose.model<IUsageEmailUnsubscribe>('UsageEmailUnsubscribe', usageEmailUnsubscribeSchema)
  );
}
