import { Types } from 'mongoose';
import { getTenantId } from '@librechat/data-schemas';
import {
  adminEmailIdSchema,
  adminEmailListQuerySchema,
  adminEmailSendRequestSchema,
  ADMIN_EMAIL_USER_SEARCH_LIMIT,
  adminEmailUserSearchQuerySchema,
  adminEmailRecipientCountQuerySchema,
} from 'librechat-data-provider';
import type {
  TAdminEmailDetail,
  TAdminEmailSummary,
  TAdminEmailListResponse,
  TAdminEmailUserSearchResponse,
  TAdminEmailRecipientCountResponse,
} from 'librechat-data-provider';
import type { IUser, IAdminEmail } from '@librechat/data-schemas';
import type { ZodType } from 'zod';
import type { Model } from 'mongoose';
import type { AdminEmailSummaryRecord, AdminEmailDetailRecord } from './serializers';
import type { AdminEmailActor, AdminEmailModels, AdminEmailRecipient } from './types';
import {
  toAdminEmailDetail,
  toAdminEmailSummary,
  ADMIN_EMAIL_SUMMARY_PROJECTION,
} from './serializers';
import { buildAdminEmailRecipientFilter, toStoredAdminEmailAudience } from './audience';
import { AdminEmailError } from './errors';
import { escapeRegex } from '~/mcp/utils';

export interface CreatedAdminEmail {
  record: IAdminEmail;
  summary: TAdminEmailSummary;
}

function parseRequest<T>(schema: ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AdminEmailError('INVALID_ADMIN_EMAIL_REQUEST', 400);
  }
  return result.data;
}

function notFound(): AdminEmailError {
  return new AdminEmailError('ADMIN_EMAIL_NOT_FOUND', 404);
}

/** Case-insensitive substring search on name, username and email among users that have an email. */
export async function searchAdminEmailUsers(
  User: Model<IUser>,
  input: unknown,
): Promise<TAdminEmailUserSearchResponse> {
  const { search } = parseRequest(adminEmailUserSearchQuerySchema, input);
  const pattern = new RegExp(escapeRegex(search), 'i');
  const users = await User.find(
    {
      $and: [
        buildAdminEmailRecipientFilter({ type: 'all' }),
        { $or: [{ email: pattern }, { name: pattern }, { username: pattern }] },
      ],
    },
    '_id name username email',
  )
    .sort({ name: 1, email: 1 })
    .limit(ADMIN_EMAIL_USER_SEARCH_LIMIT)
    .lean<AdminEmailRecipient[]>();

  return {
    users: users.map((user) => ({
      id: user._id.toString(),
      name: user.name || null,
      username: user.username || null,
      email: user.email,
    })),
  };
}

export async function countAdminEmailRecipients(
  User: Model<IUser>,
  input: unknown,
): Promise<TAdminEmailRecipientCountResponse> {
  const query = parseRequest(adminEmailRecipientCountQuerySchema, input);
  const count = await User.countDocuments(
    buildAdminEmailRecipientFilter(toStoredAdminEmailAudience(query)),
  );
  return { count };
}

/**
 * Validates a send request and persists it as a `queued` job. Callers must check the transport
 * configuration before, and emit the audit event and kick the runner after.
 * @throws {AdminEmailError} `INVALID_ADMIN_EMAIL_REQUEST` (400), `ADMIN_EMAIL_NO_RECIPIENTS` (422)
 */
export async function createAdminEmail(
  { AdminEmail, User }: AdminEmailModels,
  input: unknown,
  actor: AdminEmailActor,
): Promise<CreatedAdminEmail> {
  const { audience, content } = parseRequest(adminEmailSendRequestSchema, input);
  const storedAudience = toStoredAdminEmailAudience(audience);
  const recipientCount = await User.countDocuments(buildAdminEmailRecipientFilter(storedAudience));
  if (recipientCount === 0) {
    throw new AdminEmailError('ADMIN_EMAIL_NO_RECIPIENTS', 422);
  }

  const record = await AdminEmail.create({
    subject: content.subject,
    body: content.body,
    audience: storedAudience,
    status: 'queued',
    recipientCount,
    createdBy: new Types.ObjectId(actor.userId),
    createdByName: actor.name || actor.username || null,
    createdByRole: actor.role ?? null,
    createdByProvider: actor.provider ?? null,
    auditCorrelationId: actor.auditCorrelationId ?? null,
    tenantId: actor.tenantId === undefined ? (getTenantId() ?? null) : actor.tenantId,
  });
  return { record, summary: toAdminEmailSummary(record) };
}

/** Newest first, keyset-paginated on `_id`; bodies and failure lists are never loaded. */
export async function listAdminEmails(
  AdminEmail: Model<IAdminEmail>,
  input: unknown,
): Promise<TAdminEmailListResponse> {
  const { cursor, limit } = parseRequest(adminEmailListQuerySchema, input);
  const rows = await AdminEmail.find(
    cursor ? { _id: { $lt: new Types.ObjectId(cursor) } } : {},
    ADMIN_EMAIL_SUMMARY_PROJECTION,
  )
    .sort({ _id: -1 })
    .limit(limit + 1)
    .lean<AdminEmailSummaryRecord[]>();

  const page = rows.slice(0, limit);
  const hasMore = rows.length > limit;
  return {
    emails: page.map(toAdminEmailSummary),
    nextCursor: hasMore ? page[page.length - 1]._id.toString() : null,
  };
}

/** @throws {AdminEmailError} `INVALID_ADMIN_EMAIL_REQUEST` (400), `ADMIN_EMAIL_NOT_FOUND` (404) */
export async function getAdminEmailDetail(
  AdminEmail: Model<IAdminEmail>,
  emailId: unknown,
): Promise<TAdminEmailDetail> {
  const id = parseRequest(adminEmailIdSchema, emailId);
  const record = await AdminEmail.findById(id).lean<AdminEmailDetailRecord>();
  if (!record) {
    throw notFound();
  }
  return toAdminEmailDetail(record);
}

/**
 * Cancels a send with atomic conditional updates: a `queued` job is cancelled immediately, a
 * `sending` job is flagged so the runner stops after its current batch (repeat requests are
 * idempotent). Any other status is a conflict.
 * @throws {AdminEmailError} `INVALID_ADMIN_EMAIL_REQUEST` (400), `ADMIN_EMAIL_NOT_FOUND` (404),
 * `ADMIN_EMAIL_NOT_CANCELLABLE` (409)
 */
export async function cancelAdminEmail(
  AdminEmail: Model<IAdminEmail>,
  emailId: unknown,
  now: Date = new Date(),
): Promise<TAdminEmailSummary> {
  const _id = new Types.ObjectId(parseRequest(adminEmailIdSchema, emailId));

  const cancelled = await AdminEmail.findOneAndUpdate(
    { _id, status: 'queued' },
    { $set: { status: 'cancelled', completedAt: now } },
    { new: true, projection: ADMIN_EMAIL_SUMMARY_PROJECTION },
  ).lean<AdminEmailSummaryRecord>();
  if (cancelled) {
    return toAdminEmailSummary(cancelled);
  }

  const flagged = await AdminEmail.findOneAndUpdate(
    { _id, status: 'sending', cancelRequestedAt: null },
    { $set: { cancelRequestedAt: now } },
    { new: true, projection: ADMIN_EMAIL_SUMMARY_PROJECTION },
  ).lean<AdminEmailSummaryRecord>();
  if (flagged) {
    return toAdminEmailSummary(flagged);
  }

  const current = await AdminEmail.findById(
    _id,
    ADMIN_EMAIL_SUMMARY_PROJECTION,
  ).lean<AdminEmailSummaryRecord>();
  if (!current) {
    throw notFound();
  }
  if (current.status === 'sending') {
    return toAdminEmailSummary(current);
  }
  throw new AdminEmailError('ADMIN_EMAIL_NOT_CANCELLABLE', 409);
}
