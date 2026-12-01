import type { Model } from 'mongoose';
import type { IOnboardingTourReceipt } from '~/types';
import { applyTenantIsolation } from '~/models/plugins/tenantIsolation';
import onboardingTourReceiptSchema from '~/schema/onboardingTourReceipt';

export function createOnboardingTourReceiptModel(
  mongoose: typeof import('mongoose'),
): Model<IOnboardingTourReceipt> {
  applyTenantIsolation(onboardingTourReceiptSchema);
  return (
    mongoose.models.OnboardingTourReceipt ||
    mongoose.model<IOnboardingTourReceipt>('OnboardingTourReceipt', onboardingTourReceiptSchema)
  );
}
