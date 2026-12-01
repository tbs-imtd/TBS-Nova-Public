import type { Document, Types } from 'mongoose';

export type CommandCenterJobType = 'daily_refresh' | 'calendar_refresh';
export type CommandCenterJobStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'retry'
  | 'dead_letter'
  | 'cancelled';

export interface ICommandCenterCredential extends Document {
  tenantId: string;
  user: Types.ObjectId;
  entraTenantId: string;
  entraUserId: string;
  encryptedCredential: string;
  wrappedDataKey: string;
  keyId: string;
  algorithm: 'A256GCM';
  consentedScopes: string[];
  state: 'connected' | 'reconnect_required' | 'revoked';
  lastValidatedAt?: Date;
  revokedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICommandCenterPreference extends Document {
  tenantId: string;
  user: Types.ObjectId;
  layout: Array<{
    id: string;
    x: number;
    y: number;
    w: number;
    h: number;
  }>;
  hidden: string[];
  widgetSettings: { calendar: { calendarId?: string | null } };
  left?: string[];
  right?: string[];
  heights?: Partial<Record<string, number>>;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICommandCenterSnapshot extends Document {
  tenantId: string;
  user: Types.ObjectId;
  localDate: string;
  classification: 'protected_b';
  yesterday?: { en: string; fr: string };
  yesterdayMetrics: Array<{ en: string; fr: string }>;
  calendar: Array<{
    id: string;
    title: string;
    start: Date;
    end: Date;
    isAllDay: boolean;
    isPrivate: boolean;
    location?: string;
    joinUrl?: string;
    showAs: 'free' | 'tentative' | 'busy' | 'oof' | 'workingElsewhere' | 'unknown';
    responseStatus:
      | 'none'
      | 'organizer'
      | 'tentativelyAccepted'
      | 'accepted'
      | 'declined'
      | 'notResponded';
    isCancelled: boolean;
    conflict: boolean;
  }>;
  calendarWorkingHours?: {
    daysOfWeek: string[];
    startTime: string;
    endTime: string;
    timeZone?: string;
  } | null;
  deadlines: Array<{
    id: string;
    title: { en: string; fr: string };
    dueAt: Date;
    sourceLabel?: string;
  }>;
  inBrief: Array<{
    id: string;
    title: { en: string; fr: string };
    summary: { en: string; fr: string };
    category: { en: string; fr: string };
    publishedAt: Date;
    isMock: boolean;
  }>;
  generatedAt?: Date;
  calendarUpdatedAt?: Date;
  modelInvocationAt?: Date;
  modelOutput?: {
    yesterday: { en: string; fr: string };
    yesterdayMetrics: Array<{ en: string; fr: string }>;
    actions: Array<{
      title: { en: string; fr: string };
      note?: { en: string; fr: string } | null;
      dueAt?: string | null;
      sourceIndex: number;
    }>;
    deadlines: Array<{
      title: { en: string; fr: string };
      dueAt: string;
      sourceIndex: number;
    }>;
    inBriefIds: string[];
  };
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICommandCenterAction extends Document {
  tenantId: string;
  user: Types.ObjectId;
  title: { en: string; fr: string };
  note?: { en: string; fr: string };
  status: 'open' | 'completed' | 'dismissed' | 'snoozed';
  dueAt?: Date;
  snoozedUntil?: Date;
  source: 'generated' | 'manual';
  sourceLabel?: string;
  sourceFingerprint?: string;
  completedAt?: Date;
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICommandCenterJob extends Document {
  tenantId: string;
  user: Types.ObjectId;
  localDate: string;
  jobKey: string;
  type: CommandCenterJobType;
  status: CommandCenterJobStatus;
  priority: number;
  availableAt: Date;
  leaseOwner?: string;
  leaseUntil?: Date;
  attempts: number;
  maxAttempts: number;
  failureCode?: string;
  retryAfterMs?: number;
  completedAt?: Date;
  expiresAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

export interface ICommandCenterSchedulerLease extends Document {
  leaseKey: string;
  owner: string;
  leaseUntil: Date;
  localDate: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}
