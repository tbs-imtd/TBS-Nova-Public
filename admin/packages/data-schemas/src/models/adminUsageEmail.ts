import type { Model } from 'mongoose';
import type { IAdminUsageEmailDelivery, IAdminUsageEmailSettings } from '~/schema/adminUsageEmail';
import {
  adminUsageEmailDeliverySchema,
  adminUsageEmailSettingsSchema,
} from '~/schema/adminUsageEmail';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';

export function createAdminUsageEmailSettingsModel(
  mongoose: typeof import('mongoose'),
): Model<IAdminUsageEmailSettings> {
  applyTenantIsolation(adminUsageEmailSettingsSchema);
  return (
    mongoose.models.AdminUsageEmailSettings ||
    mongoose.model<IAdminUsageEmailSettings>(
      'AdminUsageEmailSettings',
      adminUsageEmailSettingsSchema,
    )
  );
}

export function createAdminUsageEmailDeliveryModel(
  mongoose: typeof import('mongoose'),
): Model<IAdminUsageEmailDelivery> {
  applyTenantIsolation(adminUsageEmailDeliverySchema);
  return (
    mongoose.models.AdminUsageEmailDelivery ||
    mongoose.model<IAdminUsageEmailDelivery>(
      'AdminUsageEmailDelivery',
      adminUsageEmailDeliverySchema,
    )
  );
}
