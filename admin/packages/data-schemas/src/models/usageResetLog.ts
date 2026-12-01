import usageResetLogSchema from '~/schema/usageResetLog';
import type * as t from '~/types';

/**
 * Creates or returns the UsageResetLog model using the provided mongoose instance and schema
 */
export function createUsageResetLogModel(mongoose: typeof import('mongoose')) {
  return (
    mongoose.models.UsageResetLog ||
    mongoose.model<t.IUsageResetLog>('UsageResetLog', usageResetLogSchema)
  );
}
