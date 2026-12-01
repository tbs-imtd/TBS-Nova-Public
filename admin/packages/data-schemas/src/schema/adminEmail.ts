import { Schema } from 'mongoose';
import {
  USER_ACCOUNT_TYPES,
  ADMIN_EMAIL_STATUSES,
  ADMIN_EMAIL_AUDIENCE_TYPES,
  ADMIN_EMAIL_BODY_MAX_LENGTH,
  ADMIN_EMAIL_SUBJECT_MAX_LENGTH,
} from 'librechat-data-provider';
import type { Document, Types } from 'mongoose';
import type {
  TUserAccountType,
  TAdminEmailStatus,
  TAdminEmailAudienceType,
} from 'librechat-data-provider';

export interface IAdminEmailAudience {
  type: TAdminEmailAudienceType;
  userIds?: Types.ObjectId[];
  role?: string | null;
  accountType?: TUserAccountType | null;
}

export interface IAdminEmailFailure {
  userId?: Types.ObjectId | null;
  email?: string | null;
  code: string;
}

/** An administrator-authored email and the delivery state of its background send. */
export interface IAdminEmail extends Document {
  _id: Types.ObjectId;
  subject: string;
  /** Markdown source as written by the administrator. */
  body: string;
  audience: IAdminEmailAudience;
  status: TAdminEmailStatus;
  recipientCount: number;
  sentCount: number;
  failedCount: number;
  failures: IAdminEmailFailure[];
  /** Highest user `_id` processed so far; recipients are iterated in ascending `_id` order. */
  lastRecipientId?: Types.ObjectId | null;
  cancelRequestedAt?: Date | null;
  startedAt?: Date | null;
  heartbeatAt?: Date | null;
  completedAt?: Date | null;
  errorCode?: string | null;
  /** Tenant captured from the creating request so the background send resolves the same users. */
  tenantId?: string | null;
  createdBy: Types.ObjectId;
  createdByName?: string | null;
  /** Actor details retained only so the background completion audit event can be attributed. */
  createdByRole?: string | null;
  createdByProvider?: string | null;
  auditCorrelationId?: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const adminEmailAudienceSchema = new Schema<IAdminEmailAudience>(
  {
    type: { type: String, enum: ADMIN_EMAIL_AUDIENCE_TYPES, required: true },
    userIds: { type: [Schema.Types.ObjectId], ref: 'User', default: undefined },
    role: { type: String, default: null },
    accountType: { type: String, enum: [...USER_ACCOUNT_TYPES, null], default: null },
  },
  { _id: false },
);

const adminEmailFailureSchema = new Schema<IAdminEmailFailure>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    email: { type: String, default: null },
    code: { type: String, required: true },
  },
  { _id: false },
);

export const adminEmailSchema = new Schema<IAdminEmail>(
  {
    subject: { type: String, required: true, maxlength: ADMIN_EMAIL_SUBJECT_MAX_LENGTH },
    body: { type: String, required: true, maxlength: ADMIN_EMAIL_BODY_MAX_LENGTH },
    audience: { type: adminEmailAudienceSchema, required: true },
    status: { type: String, enum: ADMIN_EMAIL_STATUSES, default: 'queued', required: true },
    recipientCount: { type: Number, default: 0, min: 0 },
    sentCount: { type: Number, default: 0, min: 0 },
    failedCount: { type: Number, default: 0, min: 0 },
    failures: { type: [adminEmailFailureSchema], default: [] },
    lastRecipientId: { type: Schema.Types.ObjectId, default: null },
    cancelRequestedAt: { type: Date, default: null },
    startedAt: { type: Date, default: null },
    heartbeatAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    errorCode: { type: String, default: null },
    tenantId: { type: String, default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdByName: { type: String, default: null },
    createdByRole: { type: String, default: null },
    createdByProvider: { type: String, default: null },
    auditCorrelationId: { type: String, default: null },
  },
  { timestamps: true },
);

adminEmailSchema.index({ status: 1, createdAt: 1, _id: 1 });
adminEmailSchema.index({ tenantId: 1, _id: -1 });
