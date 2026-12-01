import { Schema } from 'mongoose';
import type {
  ICommandCenterAction,
  ICommandCenterCredential,
  ICommandCenterJob,
  ICommandCenterPreference,
  ICommandCenterSchedulerLease,
  ICommandCenterSnapshot,
} from '~/types/commandCenter';

const localizedTextSchema = new Schema(
  { en: { type: String, required: true }, fr: { type: String, required: true } },
  { _id: false },
);

export const commandCenterCredentialSchema = new Schema<ICommandCenterCredential>(
  {
    tenantId: { type: String, required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    entraTenantId: { type: String, required: true },
    entraUserId: { type: String, required: true },
    encryptedCredential: { type: String, required: true, select: false },
    wrappedDataKey: { type: String, required: true, select: false },
    keyId: { type: String, required: true },
    algorithm: { type: String, enum: ['A256GCM'], required: true },
    consentedScopes: { type: [String], required: true },
    state: {
      type: String,
      enum: ['connected', 'reconnect_required', 'revoked'],
      default: 'connected',
      index: true,
    },
    lastValidatedAt: Date,
    revokedAt: Date,
  },
  { timestamps: true },
);
commandCenterCredentialSchema.index({ tenantId: 1, user: 1 }, { unique: true });
commandCenterCredentialSchema.index({ entraTenantId: 1, entraUserId: 1 }, { unique: true });

export const commandCenterPreferenceSchema = new Schema<ICommandCenterPreference>(
  {
    tenantId: { type: String, required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    layout: {
      type: [
        new Schema(
          {
            id: { type: String, required: true },
            x: { type: Number, required: true },
            y: { type: Number, required: true },
            w: { type: Number, required: true },
            h: { type: Number, required: true },
          },
          { _id: false },
        ),
      ],
      default: undefined,
    },
    hidden: { type: [String], required: true },
    widgetSettings: {
      calendar: {
        calendarId: { type: String, maxlength: 512, default: null },
      },
    },
    left: { type: [String], default: undefined },
    right: { type: [String], default: undefined },
    heights: { type: Map, of: Number, default: undefined },
    revision: { type: Number, default: 1 },
  },
  { timestamps: true },
);
commandCenterPreferenceSchema.index({ tenantId: 1, user: 1 }, { unique: true });

const calendarEventSchema = new Schema(
  {
    id: { type: String, required: true },
    title: { type: String, required: true },
    start: { type: Date, required: true },
    end: { type: Date, required: true },
    isAllDay: { type: Boolean, required: true },
    isPrivate: { type: Boolean, required: true },
    location: String,
    joinUrl: String,
    showAs: {
      type: String,
      enum: ['free', 'tentative', 'busy', 'oof', 'workingElsewhere', 'unknown'],
      default: 'busy',
      required: true,
    },
    responseStatus: {
      type: String,
      enum: ['none', 'organizer', 'tentativelyAccepted', 'accepted', 'declined', 'notResponded'],
      default: 'none',
      required: true,
    },
    isCancelled: { type: Boolean, default: false, required: true },
    conflict: { type: Boolean, required: true },
  },
  { _id: false },
);

const deadlineSchema = new Schema(
  {
    id: { type: String, required: true },
    title: { type: localizedTextSchema, required: true },
    dueAt: { type: Date, required: true },
    sourceLabel: String,
  },
  { _id: false },
);

const inBriefSchema = new Schema(
  {
    id: { type: String, required: true },
    title: { type: localizedTextSchema, required: true },
    summary: { type: localizedTextSchema, required: true },
    category: { type: localizedTextSchema, required: true },
    publishedAt: { type: Date, required: true },
    isMock: { type: Boolean, required: true },
  },
  { _id: false },
);

export const commandCenterSnapshotSchema = new Schema<ICommandCenterSnapshot>(
  {
    tenantId: { type: String, required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    localDate: { type: String, required: true },
    classification: { type: String, enum: ['protected_b'], default: 'protected_b' },
    yesterday: localizedTextSchema,
    yesterdayMetrics: { type: [localizedTextSchema], default: [] },
    calendar: { type: [calendarEventSchema], default: [] },
    calendarWorkingHours: {
      daysOfWeek: { type: [String], default: [] },
      startTime: String,
      endTime: String,
      timeZone: String,
    },
    deadlines: { type: [deadlineSchema], default: [] },
    inBrief: { type: [inBriefSchema], default: [] },
    generatedAt: Date,
    calendarUpdatedAt: Date,
    modelInvocationAt: Date,
    modelOutput: { type: Schema.Types.Mixed, select: false },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);
commandCenterSnapshotSchema.index({ tenantId: 1, user: 1, localDate: 1 }, { unique: true });
commandCenterSnapshotSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const commandCenterActionSchema = new Schema<ICommandCenterAction>(
  {
    tenantId: { type: String, required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    title: { type: localizedTextSchema, required: true },
    note: localizedTextSchema,
    status: {
      type: String,
      enum: ['open', 'completed', 'dismissed', 'snoozed'],
      default: 'open',
      required: true,
    },
    dueAt: Date,
    snoozedUntil: Date,
    source: { type: String, enum: ['generated', 'manual'], required: true },
    sourceLabel: String,
    sourceFingerprint: String,
    completedAt: Date,
    expiresAt: Date,
  },
  { timestamps: true },
);
commandCenterActionSchema.index({ tenantId: 1, user: 1, status: 1, dueAt: 1 });
commandCenterActionSchema.index(
  { tenantId: 1, user: 1, sourceFingerprint: 1 },
  { unique: true, partialFilterExpression: { sourceFingerprint: { $type: 'string' } } },
);
commandCenterActionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const commandCenterJobSchema = new Schema<ICommandCenterJob>(
  {
    tenantId: { type: String, required: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    localDate: { type: String, required: true },
    jobKey: { type: String, required: true, unique: true },
    type: { type: String, enum: ['daily_refresh', 'calendar_refresh'], required: true },
    status: {
      type: String,
      enum: ['queued', 'running', 'succeeded', 'retry', 'dead_letter', 'cancelled'],
      default: 'queued',
      required: true,
    },
    priority: { type: Number, default: 0 },
    availableAt: { type: Date, required: true },
    leaseOwner: String,
    leaseUntil: Date,
    attempts: { type: Number, default: 0 },
    maxAttempts: { type: Number, default: 5 },
    failureCode: { type: String, maxlength: 80 },
    retryAfterMs: Number,
    completedAt: Date,
    expiresAt: Date,
  },
  { timestamps: true },
);
commandCenterJobSchema.index({ status: 1, availableAt: 1, leaseUntil: 1, priority: -1 });
commandCenterJobSchema.index({ tenantId: 1, status: 1, leaseUntil: 1 });
commandCenterJobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const commandCenterSchedulerLeaseSchema = new Schema<ICommandCenterSchedulerLease>(
  {
    leaseKey: { type: String, required: true, unique: true },
    owner: { type: String, required: true },
    leaseUntil: { type: Date, required: true },
    localDate: { type: String, required: true },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true },
);
commandCenterSchedulerLeaseSchema.index({ leaseUntil: 1 });
commandCenterSchedulerLeaseSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
