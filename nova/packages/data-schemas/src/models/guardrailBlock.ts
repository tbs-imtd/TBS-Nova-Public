import type { Model } from 'mongoose';
import type { GuardrailBlockRecord } from '~/schema/guardrailBlock';
import { applyTenantIsolation } from './plugins/tenantIsolation';
import { guardrailBlockSchema } from '~/schema/guardrailBlock';

export function createGuardrailBlockModel(
  mongoose: typeof import('mongoose'),
): Model<GuardrailBlockRecord> {
  applyTenantIsolation(guardrailBlockSchema);
  return mongoose.models.GuardrailBlock || mongoose.model('GuardrailBlock', guardrailBlockSchema);
}
