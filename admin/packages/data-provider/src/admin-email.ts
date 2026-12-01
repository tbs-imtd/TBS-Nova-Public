import { z } from 'zod';

export const ADMIN_EMAIL_SUBJECT_MAX_LENGTH = 200;
export const ADMIN_EMAIL_BODY_MAX_LENGTH = 20_000;
export const ADMIN_EMAIL_MAX_SELECTED_USERS = 500;
export const ADMIN_EMAIL_ROLE_MAX_LENGTH = 100;
export const ADMIN_EMAIL_HISTORY_PAGE_SIZE = 20;
export const ADMIN_EMAIL_HISTORY_MAX_PAGE_SIZE = 50;
export const ADMIN_EMAIL_USER_SEARCH_MIN_LENGTH = 2;
export const ADMIN_EMAIL_USER_SEARCH_MAX_LENGTH = 100;
export const ADMIN_EMAIL_USER_SEARCH_LIMIT = 10;
/** Maximum number of individual delivery failures retained on a send record. */
export const ADMIN_EMAIL_MAX_STORED_FAILURES = 100;

/** Canonical user account types, mirroring the `accountType` enum on the user schema. */
export const USER_ACCOUNT_TYPES = ['Plus', 'Pro', 'Trial', 'Preview', 'custom'] as const;
export const userAccountTypeSchema = z.enum(USER_ACCOUNT_TYPES);

export const ADMIN_EMAIL_AUDIENCE_TYPES = ['users', 'all', 'role', 'accountType'] as const;
export const adminEmailAudienceTypeSchema = z.enum(ADMIN_EMAIL_AUDIENCE_TYPES);

export const ADMIN_EMAIL_STATUSES = [
  'queued',
  'sending',
  'completed',
  'completed_with_errors',
  'failed',
  'cancelled',
  'interrupted',
] as const;
export const adminEmailStatusSchema = z.enum(ADMIN_EMAIL_STATUSES);
/** Statuses for which delivery is still pending or in progress. */
export const ADMIN_EMAIL_ACTIVE_STATUSES = ['queued', 'sending'] as const;

/** Stable machine-readable error codes returned by `/api/admin/email` routes. */
export const ADMIN_EMAIL_ERROR_CODES = [
  'INVALID_ADMIN_EMAIL_REQUEST',
  'ADMIN_EMAIL_NOT_CONFIGURED',
  'ADMIN_EMAIL_NO_RECIPIENTS',
  'ADMIN_EMAIL_NOT_FOUND',
  'ADMIN_EMAIL_NOT_CANCELLABLE',
  'ADMIN_EMAIL_RATE_LIMITED',
  'ADMIN_EMAIL_TEST_NO_ADDRESS',
  'ADMIN_EMAIL_TEST_FAILED',
  'ADMIN_EMAIL_UNAVAILABLE',
] as const;
export const adminEmailErrorCodeSchema = z.enum(ADMIN_EMAIL_ERROR_CODES);

export const adminEmailIdSchema = z.string().regex(/^[a-f\d]{24}$/i);

/** Rejects CR, LF and other control characters so a subject can never inject mail headers. */
const CONTROL_CHARACTER_PATTERN = new RegExp('\\p{Cc}', 'u');

const adminEmailSubjectSchema = z
  .string()
  .trim()
  .max(ADMIN_EMAIL_SUBJECT_MAX_LENGTH)
  .refine((value) => !CONTROL_CHARACTER_PATTERN.test(value));

const adminEmailBodySchema = z.string().max(ADMIN_EMAIL_BODY_MAX_LENGTH);

/** Complete message content required to send (subject and Markdown body). */
export const adminEmailContentSchema = z
  .object({
    subject: adminEmailSubjectSchema.pipe(z.string().min(1)),
    body: adminEmailBodySchema.refine((value) => value.trim().length > 0),
  })
  .strict();

/** In-progress draft content used for previews; empty fields are allowed. */
export const adminEmailDraftContentSchema = z
  .object({
    subject: adminEmailSubjectSchema,
    body: adminEmailBodySchema,
  })
  .strict();

export const adminEmailRoleSchema = z.string().trim().min(1).max(ADMIN_EMAIL_ROLE_MAX_LENGTH);

export const adminEmailAudienceSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('users'),
      userIds: z
        .array(adminEmailIdSchema)
        .min(1)
        .max(ADMIN_EMAIL_MAX_SELECTED_USERS)
        .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length),
    })
    .strict(),
  z.object({ type: z.literal('all') }).strict(),
  z.object({ type: z.literal('role'), role: adminEmailRoleSchema }).strict(),
  z.object({ type: z.literal('accountType'), accountType: userAccountTypeSchema }).strict(),
]);

/**
 * Message content is nested under `content` so the Admin audit middleware records only the
 * key name, never the subject or body text.
 */
export const adminEmailSendRequestSchema = z
  .object({
    audience: adminEmailAudienceSchema,
    content: adminEmailContentSchema,
  })
  .strict();

export const adminEmailPreviewRequestSchema = z
  .object({ content: adminEmailDraftContentSchema })
  .strict();

export const adminEmailTestRequestSchema = z.object({ content: adminEmailContentSchema }).strict();

/** Bulk audiences whose size is computed on the server; `users` is counted by the client. */
export const adminEmailRecipientCountQuerySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('all') }).strict(),
  z.object({ type: z.literal('role'), role: adminEmailRoleSchema }).strict(),
  z.object({ type: z.literal('accountType'), accountType: userAccountTypeSchema }).strict(),
]);

export const adminEmailUserSearchQuerySchema = z
  .object({
    search: z
      .string()
      .trim()
      .min(ADMIN_EMAIL_USER_SEARCH_MIN_LENGTH)
      .max(ADMIN_EMAIL_USER_SEARCH_MAX_LENGTH),
  })
  .strict();

export const adminEmailListQuerySchema = z
  .object({
    cursor: adminEmailIdSchema.optional(),
    limit: z.coerce
      .number()
      .int()
      .min(1)
      .max(ADMIN_EMAIL_HISTORY_MAX_PAGE_SIZE)
      .default(ADMIN_EMAIL_HISTORY_PAGE_SIZE),
  })
  .strict();

export const adminEmailUserOptionSchema = z.object({
  id: adminEmailIdSchema,
  name: z.string().nullable(),
  username: z.string().nullable(),
  email: z.string(),
});

/** Stored audience as returned to the client; `users` exposes only how many were selected. */
export const adminEmailAudienceSummarySchema = z.object({
  type: adminEmailAudienceTypeSchema,
  role: z.string().nullable(),
  accountType: userAccountTypeSchema.nullable(),
  selectedUserCount: z.number().int().nonnegative().nullable(),
});

export const adminEmailActorSchema = z.object({
  id: z.string(),
  name: z.string().nullable(),
});

export const adminEmailSummarySchema = z.object({
  id: adminEmailIdSchema,
  subject: z.string(),
  audience: adminEmailAudienceSummarySchema,
  status: adminEmailStatusSchema,
  recipientCount: z.number().int().nonnegative(),
  sentCount: z.number().int().nonnegative(),
  failedCount: z.number().int().nonnegative(),
  cancelRequested: z.boolean(),
  createdBy: adminEmailActorSchema.nullable(),
  createdAt: z.string().datetime(),
  startedAt: z.string().datetime().nullable(),
  completedAt: z.string().datetime().nullable(),
});

export const adminEmailFailureSchema = z.object({
  userId: z.string().nullable(),
  email: z.string().nullable(),
  /** Sanitized transport error code (e.g. `ECONNECTION`, `SMTP_550`), never a raw message. */
  code: z.string(),
});

export const adminEmailDetailSchema = adminEmailSummarySchema.extend({
  body: z.string(),
  failures: z.array(adminEmailFailureSchema),
  /** True when more failures occurred than are retained on the record. */
  failuresTruncated: z.boolean(),
  errorCode: z.string().nullable(),
  updatedAt: z.string().datetime(),
});

export const adminEmailConfigResponseSchema = z.object({ configured: z.boolean() });
export const adminEmailRecipientCountResponseSchema = z.object({
  count: z.number().int().nonnegative(),
});
export const adminEmailUserSearchResponseSchema = z.object({
  users: z.array(adminEmailUserOptionSchema),
});
export const adminEmailListResponseSchema = z.object({
  emails: z.array(adminEmailSummarySchema),
  nextCursor: adminEmailIdSchema.nullable(),
});
export const adminEmailDetailResponseSchema = z.object({ email: adminEmailDetailSchema });
export const adminEmailMutationResponseSchema = z.object({ email: adminEmailSummarySchema });
export const adminEmailPreviewResponseSchema = z.object({ html: z.string() });
export const adminEmailTestResponseSchema = z.object({ sent: z.literal(true) });
export const adminEmailErrorResponseSchema = z.object({ code: adminEmailErrorCodeSchema });

export type TUserAccountType = z.infer<typeof userAccountTypeSchema>;
export type TAdminEmailAudienceType = z.infer<typeof adminEmailAudienceTypeSchema>;
export type TAdminEmailStatus = z.infer<typeof adminEmailStatusSchema>;
export type TAdminEmailErrorCode = z.infer<typeof adminEmailErrorCodeSchema>;
export type TAdminEmailContent = z.infer<typeof adminEmailContentSchema>;
export type TAdminEmailDraftContent = z.infer<typeof adminEmailDraftContentSchema>;
export type TAdminEmailAudience = z.infer<typeof adminEmailAudienceSchema>;
export type TAdminEmailSendRequest = z.infer<typeof adminEmailSendRequestSchema>;
export type TAdminEmailPreviewRequest = z.infer<typeof adminEmailPreviewRequestSchema>;
export type TAdminEmailTestRequest = z.infer<typeof adminEmailTestRequestSchema>;
export type TAdminEmailRecipientCountQuery = z.infer<typeof adminEmailRecipientCountQuerySchema>;
export type TAdminEmailUserSearchQuery = z.infer<typeof adminEmailUserSearchQuerySchema>;
export type TAdminEmailListQuery = z.input<typeof adminEmailListQuerySchema>;
export type TAdminEmailUserOption = z.infer<typeof adminEmailUserOptionSchema>;
export type TAdminEmailAudienceSummary = z.infer<typeof adminEmailAudienceSummarySchema>;
export type TAdminEmailActor = z.infer<typeof adminEmailActorSchema>;
export type TAdminEmailSummary = z.infer<typeof adminEmailSummarySchema>;
export type TAdminEmailFailure = z.infer<typeof adminEmailFailureSchema>;
export type TAdminEmailDetail = z.infer<typeof adminEmailDetailSchema>;
export type TAdminEmailConfigResponse = z.infer<typeof adminEmailConfigResponseSchema>;
export type TAdminEmailRecipientCountResponse = z.infer<
  typeof adminEmailRecipientCountResponseSchema
>;
export type TAdminEmailUserSearchResponse = z.infer<typeof adminEmailUserSearchResponseSchema>;
export type TAdminEmailListResponse = z.infer<typeof adminEmailListResponseSchema>;
export type TAdminEmailDetailResponse = z.infer<typeof adminEmailDetailResponseSchema>;
export type TAdminEmailMutationResponse = z.infer<typeof adminEmailMutationResponseSchema>;
export type TAdminEmailPreviewResponse = z.infer<typeof adminEmailPreviewResponseSchema>;
export type TAdminEmailTestResponse = z.infer<typeof adminEmailTestResponseSchema>;
export type TAdminEmailErrorResponse = z.infer<typeof adminEmailErrorResponseSchema>;
