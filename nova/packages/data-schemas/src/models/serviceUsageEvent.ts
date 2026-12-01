import type { Model } from 'mongoose';
import type * as t from '~/types';
import serviceUsageEventSchema from '~/schema/serviceUsageEvent';

export function createServiceUsageEventModel(
  mongoose: typeof import('mongoose'),
): Model<t.IServiceUsageEvent> {
  return (
    mongoose.models.ServiceUsageEvent ||
    mongoose.model<t.IServiceUsageEvent>('ServiceUsageEvent', serviceUsageEventSchema)
  );
}
