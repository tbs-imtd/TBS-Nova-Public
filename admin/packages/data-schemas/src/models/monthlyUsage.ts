import monthlyUsageSchema from '~/schema/monthlyUsage';
import type * as t from '~/types';

/**
 * Creates or returns the MonthlyUsage model using the provided mongoose instance and schema
 */
export function createMonthlyUsageModel(mongoose: typeof import('mongoose')) {
  return (
    mongoose.models.MonthlyUsage ||
    mongoose.model<t.IMonthlyUsage>('MonthlyUsage', monthlyUsageSchema)
  );
}
