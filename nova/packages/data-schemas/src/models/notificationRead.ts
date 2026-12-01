import notificationReadSchema from '~/schema/notificationRead';
import type { INotificationRead } from '~/types';

export function createNotificationReadModel(mongoose: typeof import('mongoose')) {
  return (
    mongoose.models.NotificationRead ||
    mongoose.model<INotificationRead>('NotificationRead', notificationReadSchema)
  );
}
