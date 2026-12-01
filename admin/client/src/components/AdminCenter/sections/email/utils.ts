import axios from 'axios';
import { adminEmailErrorCodeSchema } from 'librechat-data-provider';
import type {
  TUserAccountType,
  TAdminEmailStatus,
  TAdminEmailAudience,
  TAdminEmailErrorCode,
  TAdminEmailUserOption,
  TAdminEmailAudienceType,
  TAdminEmailErrorResponse,
  TAdminEmailAudienceSummary,
  TAdminEmailRecipientCountQuery,
} from 'librechat-data-provider';
import type useLocalize from '~/hooks/useLocalize';
import type { TranslationKeys } from '~/hooks';

type Localize = ReturnType<typeof useLocalize>;

/** In-progress audience selection; every mode keeps its own value so switching modes is lossless. */
export type AdminEmailAudienceDraft = {
  type: TAdminEmailAudienceType;
  users: TAdminEmailUserOption[];
  role: string;
  accountType: TUserAccountType | '';
};

export const INITIAL_AUDIENCE_DRAFT: AdminEmailAudienceDraft = {
  type: 'users',
  users: [],
  role: '',
  accountType: '',
};

/** GC navy focus indicator shared by every interactive control in the Email section. */
export const focusRingClassName =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy focus-visible:ring-offset-2 focus-visible:ring-offset-surface-primary dark:focus-visible:ring-gc-navy-light';

export const fieldClassName =
  'w-full rounded-lg border border-border-medium bg-surface-primary px-3 text-sm text-text-primary shadow-sm placeholder:text-text-secondary';

export const fieldErrorClassName = 'border-red-800 dark:border-red-300';

export const errorTextClassName = 'text-sm font-medium text-red-800 dark:text-red-300';

/** Text colours stay at or above 7:1 against their badge backgrounds; the label carries meaning. */
export const statusBadgeClassNames: Record<TAdminEmailStatus, string> = {
  queued: 'bg-surface-tertiary text-text-primary',
  sending: 'bg-blue-100 text-blue-900 dark:bg-blue-900/40 dark:text-blue-100',
  completed: 'bg-green-100 text-green-900 dark:bg-green-900/40 dark:text-green-100',
  completed_with_errors: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100',
  failed: 'bg-red-100 text-red-900 dark:bg-red-900/40 dark:text-red-100',
  cancelled: 'bg-surface-tertiary text-text-primary',
  interrupted: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-100',
};

export const statusLabelKeys: Record<TAdminEmailStatus, TranslationKeys> = {
  queued: 'com_ui_admin_emails_status_queued',
  sending: 'com_ui_admin_emails_status_sending',
  completed: 'com_ui_admin_emails_status_completed',
  completed_with_errors: 'com_ui_admin_emails_status_completed_with_errors',
  failed: 'com_ui_admin_emails_status_failed',
  cancelled: 'com_ui_admin_emails_status_cancelled',
  interrupted: 'com_ui_admin_emails_status_interrupted',
};

export const accountTypeLabelKeys: Record<TUserAccountType, TranslationKeys> = {
  Plus: 'com_ui_admin_usage_tier_plus',
  Pro: 'com_ui_admin_usage_tier_pro',
  Trial: 'com_ui_admin_usage_tier_trial',
  Preview: 'com_ui_admin_usage_tier_preview',
  custom: 'com_ui_admin_usage_tier_custom',
};

const errorMessageKeys: Record<TAdminEmailErrorCode, TranslationKeys> = {
  INVALID_ADMIN_EMAIL_REQUEST: 'com_ui_admin_emails_error_invalid_request',
  ADMIN_EMAIL_NOT_CONFIGURED: 'com_ui_admin_emails_error_not_configured',
  ADMIN_EMAIL_NO_RECIPIENTS: 'com_ui_admin_emails_error_no_recipients',
  ADMIN_EMAIL_NOT_FOUND: 'com_ui_admin_emails_error_not_found',
  ADMIN_EMAIL_NOT_CANCELLABLE: 'com_ui_admin_emails_error_not_cancellable',
  ADMIN_EMAIL_RATE_LIMITED: 'com_ui_admin_emails_error_rate_limited',
  ADMIN_EMAIL_TEST_NO_ADDRESS: 'com_ui_admin_emails_error_test_no_address',
  ADMIN_EMAIL_TEST_FAILED: 'com_ui_admin_emails_error_test_failed',
  ADMIN_EMAIL_UNAVAILABLE: 'com_ui_admin_emails_error_unavailable',
};

/** Record-level processing codes stored by the background runner. */
const recordErrorMessageKeys: Partial<Record<string, TranslationKeys>> = {
  NOT_CONFIGURED: 'com_ui_admin_emails_record_error_not_configured',
  PROCESSING_ERROR: 'com_ui_admin_emails_record_error_processing',
};

/** Reads the stable `{ code }` contract from an API error; server text is never surfaced. */
export const getAdminEmailErrorCode = (error: unknown): TAdminEmailErrorCode | null => {
  if (!axios.isAxiosError<TAdminEmailErrorResponse>(error)) {
    return null;
  }
  const parsed = adminEmailErrorCodeSchema.safeParse(error.response?.data?.code);
  return parsed.success ? parsed.data : null;
};

export const getAdminEmailErrorKey = (
  error: unknown,
  fallbackKey: TranslationKeys,
): TranslationKeys => {
  const code = getAdminEmailErrorCode(error);
  return code ? errorMessageKeys[code] : fallbackKey;
};

export const getRecordErrorKey = (errorCode: string): TranslationKeys =>
  recordErrorMessageKeys[errorCode] ?? 'com_ui_admin_emails_record_error_generic';

/** Returns the send payload audience, or `null` while the selected mode is incomplete. */
export const buildAudience = (draft: AdminEmailAudienceDraft): TAdminEmailAudience | null => {
  switch (draft.type) {
    case 'users':
      return draft.users.length > 0
        ? { type: 'users', userIds: draft.users.map((user) => user.id) }
        : null;
    case 'all':
      return { type: 'all' };
    case 'role':
      return draft.role ? { type: 'role', role: draft.role } : null;
    case 'accountType':
      return draft.accountType ? { type: 'accountType', accountType: draft.accountType } : null;
  }
};

/** Bulk audiences are counted by the server; selected users are counted locally. */
export const getRecipientCountParams = (
  draft: AdminEmailAudienceDraft,
): TAdminEmailRecipientCountQuery | null => {
  const audience = buildAudience(draft);
  if (audience == null || audience.type === 'users') {
    return null;
  }
  return audience;
};

export const getUserLabel = (user: TAdminEmailUserOption): string =>
  user.name || user.username || user.email;

export const formatCount = (value: number): string => new Intl.NumberFormat().format(value);

export const formatDateTime = (value: string): string =>
  new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );

export const getAudienceLabel = (
  localize: Localize,
  audience: TAdminEmailAudienceSummary,
): string => {
  switch (audience.type) {
    case 'users':
      return localize('com_ui_admin_emails_audience_users_summary', {
        count: audience.selectedUserCount ?? 0,
      });
    case 'all':
      return localize('com_ui_admin_emails_audience_all');
    case 'role':
      return localize('com_ui_admin_emails_audience_role_summary', { role: audience.role ?? '' });
    case 'accountType':
      return localize('com_ui_admin_emails_audience_account_type_summary', {
        accountType: audience.accountType
          ? localize(accountTypeLabelKeys[audience.accountType])
          : '',
      });
  }
};

/**
 * Moves focus once the current dialog has released its focus trap. Radix dialogs opened without
 * a trigger do not restore focus themselves, so callers name the element (and a fallback when
 * the original control may have disappeared, e.g. a Cancel button after cancellation).
 */
export const focusAfterDialog = (
  target: HTMLElement | null | undefined,
  fallback?: HTMLElement | null,
) => {
  setTimeout(() => {
    const element = target?.isConnected ? target : fallback;
    element?.focus();
  }, 0);
};
