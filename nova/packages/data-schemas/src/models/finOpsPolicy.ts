import finOpsPolicySchema from '~/schema/finOpsPolicy';
import type { IFinOpsPolicy } from '~/types/finOpsPolicy';

export function createFinOpsPolicyModel(mongoose: typeof import('mongoose')) {
  return (
    mongoose.models.FinOpsPolicy ||
    mongoose.model<IFinOpsPolicy>('FinOpsPolicy', finOpsPolicySchema)
  );
}
