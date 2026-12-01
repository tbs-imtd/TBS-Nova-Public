import type { NotificationMedia, NotificationMediaFile } from 'librechat-data-provider';
import type { Document, Types } from 'mongoose';

export type NotificationStatus = 'draft' | 'published' | 'archived';
export type NotificationType = 'general' | 'release_note';
export type NotificationSource = 'admin' | 'agent_share';
export type NotificationDelivery = 'broadcast' | 'recipient';

export interface INotification extends Document {
  publishedMediaFileIds?: string[];
  mediaGarbage?: string[];
  autoShow?: boolean;
  media?: NotificationMedia[];
  mediaFiles?: NotificationMediaFile[];
  status: NotificationStatus;
  type: NotificationType;
  source: NotificationSource;
  delivery: NotificationDelivery;
  version: string | null;
  titleEn: string;
  titleFr: string;
  bodyEn: string;
  bodyFr: string;
  recipientUserId?: Types.ObjectId | null;
  eventKey?: string | null;
  resourceType?: string | null;
  resourceId?: Types.ObjectId | null;
  actorUserId?: Types.ObjectId | null;
  actionPath?: string | null;
  publishedAt: Date | null;
  scheduledFor: Date | null;
  expiresAt: Date | null;
  createdBy?: Types.ObjectId | null;
  updatedBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface INotificationRead extends Document {
  notificationId: Types.ObjectId;
  userId: Types.ObjectId;
  readAt: Date;
  createdAt: Date;
  updatedAt: Date;
}
