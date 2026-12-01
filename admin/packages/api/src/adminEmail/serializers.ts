import type {
  TAdminEmailDetail,
  TAdminEmailSummary,
  TAdminEmailAudienceSummary,
} from 'librechat-data-provider';
import type { IAdminEmail, IAdminEmailAudience } from '@librechat/data-schemas';

/** Fields read by the summary serializer; list queries project out `body` and `failures`. */
export type AdminEmailSummaryRecord = Pick<
  IAdminEmail,
  | '_id'
  | 'subject'
  | 'audience'
  | 'status'
  | 'recipientCount'
  | 'sentCount'
  | 'failedCount'
  | 'cancelRequestedAt'
  | 'createdBy'
  | 'createdByName'
  | 'createdAt'
  | 'startedAt'
  | 'completedAt'
>;

export type AdminEmailDetailRecord = AdminEmailSummaryRecord &
  Pick<IAdminEmail, 'body' | 'failures' | 'errorCode' | 'updatedAt'>;

/** Projection for history lists: never load message bodies or failure lists for a page. */
export const ADMIN_EMAIL_SUMMARY_PROJECTION = { body: 0, failures: 0 } as const;

function toIsoString(date: Date | null | undefined): string | null {
  return date ? new Date(date).toISOString() : null;
}

/** Selected user ids are never returned; the client only learns how many were selected. */
function toAudienceSummary(audience: IAdminEmailAudience): TAdminEmailAudienceSummary {
  return {
    type: audience.type,
    role: audience.type === 'role' ? (audience.role ?? null) : null,
    accountType: audience.type === 'accountType' ? (audience.accountType ?? null) : null,
    selectedUserCount: audience.type === 'users' ? (audience.userIds?.length ?? 0) : null,
  };
}

export function toAdminEmailSummary(record: AdminEmailSummaryRecord): TAdminEmailSummary {
  return {
    id: record._id.toString(),
    subject: record.subject,
    audience: toAudienceSummary(record.audience),
    status: record.status,
    recipientCount: record.recipientCount ?? 0,
    sentCount: record.sentCount ?? 0,
    failedCount: record.failedCount ?? 0,
    cancelRequested: record.cancelRequestedAt != null,
    createdBy: record.createdBy
      ? { id: record.createdBy.toString(), name: record.createdByName ?? null }
      : null,
    createdAt: new Date(record.createdAt).toISOString(),
    startedAt: toIsoString(record.startedAt),
    completedAt: toIsoString(record.completedAt),
  };
}

export function toAdminEmailDetail(record: AdminEmailDetailRecord): TAdminEmailDetail {
  const failures = (record.failures ?? []).map((failure) => ({
    userId: failure.userId?.toString() ?? null,
    email: failure.email ?? null,
    code: failure.code,
  }));
  const summary = toAdminEmailSummary(record);
  return {
    ...summary,
    body: record.body,
    failures,
    failuresTruncated: summary.failedCount > failures.length,
    errorCode: record.errorCode ?? null,
    updatedAt: new Date(record.updatedAt).toISOString(),
  };
}
