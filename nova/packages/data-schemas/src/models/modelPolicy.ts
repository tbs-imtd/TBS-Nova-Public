import modelPolicySchema from '~/schema/modelPolicy';
import type { IModelPolicy } from '~/types/modelPolicy';

export function createModelPolicyModel(mongoose: typeof import('mongoose')) {
  return (
    mongoose.models.ModelPolicy || mongoose.model<IModelPolicy>('ModelPolicy', modelPolicySchema)
  );
}
