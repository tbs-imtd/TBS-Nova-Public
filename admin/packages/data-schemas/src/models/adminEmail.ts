import type { Model } from 'mongoose';
import type { IAdminEmail } from '~/schema/adminEmail';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import { adminEmailSchema } from '~/schema/adminEmail';

export function createAdminEmailModel(mongoose: typeof import('mongoose')): Model<IAdminEmail> {
  applyTenantIsolation(adminEmailSchema);
  return mongoose.models.AdminEmail || mongoose.model<IAdminEmail>('AdminEmail', adminEmailSchema);
}
