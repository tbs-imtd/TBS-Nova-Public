import { Schema } from 'mongoose';
import type { INotification } from '~/types';

const variantSchema = new Schema(
  {
    fileId: { type: String, required: true },
    description: { type: String, maxlength: 2000, default: '' },
    transcript: { type: String, maxlength: 20000, default: '' },
    captions: { type: String, maxlength: 64000, default: '' },
  },
  { _id: false },
);
const mediaSchema = new Schema(
  {
    id: { type: String, required: true },
    kind: { type: String, enum: ['image', 'video'], required: true },
    en: { type: variantSchema, default: undefined },
    fr: { type: variantSchema, default: undefined },
  },
  { _id: false },
);
const mediaFileSchema = new Schema(
  {
    id: { type: String, required: true },
    kind: { type: String, enum: ['image', 'video'], required: true },
    mimeType: { type: String, required: true },
    bytes: { type: Number, required: true },
  },
  { _id: false },
);

const notificationSchema = new Schema<INotification>(
  {
    publishedMediaFileIds: { type: [String], default: [] },
    mediaGarbage: { type: [String], default: [] },
    autoShow: { type: Boolean, default: false },
    media: { type: [mediaSchema], default: [] },
    mediaFiles: { type: [mediaFileSchema], default: [] },
    status: {
      type: String,
      enum: ['draft', 'published', 'archived'],
      default: 'draft',
      index: true,
    },
    type: {
      type: String,
      enum: ['general', 'release_note'],
      default: 'general',
      index: true,
    },
    source: {
      type: String,
      enum: ['admin', 'agent_share'],
      default: 'admin',
      index: true,
    },
    delivery: {
      type: String,
      enum: ['broadcast', 'recipient'],
      default: 'broadcast',
      index: true,
    },
    version: {
      type: String,
      default: null,
      trim: true,
    },
    titleEn: {
      type: String,
      default: '',
      trim: true,
    },
    titleFr: {
      type: String,
      default: '',
      trim: true,
    },
    bodyEn: {
      type: String,
      default: '',
      trim: true,
    },
    bodyFr: {
      type: String,
      default: '',
      trim: true,
    },
    recipientUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
      index: true,
    },
    eventKey: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    resourceType: {
      type: String,
      default: null,
      trim: true,
      index: true,
    },
    resourceId: {
      type: Schema.Types.ObjectId,
      default: null,
      index: true,
    },
    actorUserId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    actionPath: {
      type: String,
      default: null,
      trim: true,
    },
    publishedAt: {
      type: Date,
      default: null,
      index: true,
    },
    scheduledFor: {
      type: Date,
      default: null,
      index: true,
    },
    expiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

notificationSchema.index({ status: 1, type: 1, autoShow: 1, publishedAt: -1, _id: -1 });
notificationSchema.index({ status: 1, publishedAt: -1, _id: -1 });
notificationSchema.index({ status: 1, scheduledFor: 1, publishedAt: -1, _id: -1 });
notificationSchema.index({ updatedAt: -1, _id: -1 });
notificationSchema.index({ delivery: 1, recipientUserId: 1, publishedAt: -1, _id: -1 });
notificationSchema.index({ source: 1, updatedAt: -1, _id: -1 });

export default notificationSchema;
