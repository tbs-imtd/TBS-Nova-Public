import { Schema } from 'mongoose';
import type { INotificationRead } from '~/types';

const notificationReadSchema = new Schema<INotificationRead>(
  {
    notificationId: {
      type: Schema.Types.ObjectId,
      ref: 'Notification',
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    readAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
  },
  {
    timestamps: true,
  },
);

notificationReadSchema.index({ notificationId: 1, userId: 1 }, { unique: true });
notificationReadSchema.index({ userId: 1, readAt: -1 });

export default notificationReadSchema;
