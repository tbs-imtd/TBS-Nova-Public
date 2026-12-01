import type { Model } from 'mongoose';
import type { GuardrailReviewRecord } from '~/schema/guardrailReview';
import { applyTenantIsolation } from './plugins/tenantIsolation';
import { guardrailReviewSchema } from '~/schema/guardrailReview';

export function createGuardrailReviewModel(
  mongoose: typeof import('mongoose'),
): Model<GuardrailReviewRecord> {
  applyTenantIsolation(guardrailReviewSchema);
  return (
    mongoose.models.GuardrailReview || mongoose.model('GuardrailReview', guardrailReviewSchema)
  );
}
