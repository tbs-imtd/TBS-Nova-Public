import modelBillingConfigSchema, { type IModelBillingConfig } from '~/schema/modelBillingConfig';

export function createModelBillingConfigModel(mongoose: typeof import('mongoose')) {
  return (
    mongoose.models.ModelBillingConfig ||
    mongoose.model<IModelBillingConfig>('ModelBillingConfig', modelBillingConfigSchema)
  );
}
