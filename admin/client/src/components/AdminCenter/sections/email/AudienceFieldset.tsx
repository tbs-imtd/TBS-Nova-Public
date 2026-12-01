import { forwardRef, useImperativeHandle, useRef } from 'react';
import { AlertCircle } from 'lucide-react';
import {
  USER_ACCOUNT_TYPES,
  userAccountTypeSchema,
  ADMIN_EMAIL_AUDIENCE_TYPES,
} from 'librechat-data-provider';
import type { TAdminEmailAudienceType } from 'librechat-data-provider';
import type { RecipientPickerHandle } from './RecipientPicker';
import type { AdminEmailAudienceDraft } from './utils';
import type { TranslationKeys } from '~/hooks';
import {
  fieldClassName,
  focusRingClassName,
  errorTextClassName,
  fieldErrorClassName,
  accountTypeLabelKeys,
} from './utils';
import { useListRoles } from '~/data-provider';
import RecipientPicker from './RecipientPicker';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export type RecipientCountState =
  | { status: 'incomplete' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; count: number };

export type AudienceFieldsetHandle = { focus: () => void };

type AudienceFieldsetProps = {
  draft: AdminEmailAudienceDraft;
  onChange: (draft: AdminEmailAudienceDraft) => void;
  recipientCount: RecipientCountState;
  errorKey?: TranslationKeys;
};

const audienceOptionKeys: Record<
  TAdminEmailAudienceType,
  { label: TranslationKeys; description: TranslationKeys }
> = {
  users: {
    label: 'com_ui_admin_emails_audience_users',
    description: 'com_ui_admin_emails_audience_users_description',
  },
  all: {
    label: 'com_ui_admin_emails_audience_all',
    description: 'com_ui_admin_emails_audience_all_description',
  },
  role: {
    label: 'com_ui_admin_emails_audience_role',
    description: 'com_ui_admin_emails_audience_role_description',
  },
  accountType: {
    label: 'com_ui_admin_emails_audience_account_type',
    description: 'com_ui_admin_emails_audience_account_type_description',
  },
};

const incompleteMessageKeys: Record<TAdminEmailAudienceType, TranslationKeys> = {
  users: 'com_ui_admin_emails_recipients_choose_users',
  all: 'com_ui_admin_emails_recipients_counting',
  role: 'com_ui_admin_emails_recipients_choose_role',
  accountType: 'com_ui_admin_emails_recipients_choose_account_type',
};

const ERROR_ID = 'admin-email-audience-error';
const STATUS_ID = 'admin-email-recipient-status';

const AudienceFieldset = forwardRef<AudienceFieldsetHandle, AudienceFieldsetProps>(
  function AudienceFieldset({ draft, onChange, recipientCount, errorKey }, ref) {
    const localize = useLocalize();
    const rolesQuery = useListRoles({ enabled: draft.type === 'role' });
    const pickerRef = useRef<RecipientPickerHandle>(null);
    const roleSelectRef = useRef<HTMLSelectElement>(null);
    const accountTypeSelectRef = useRef<HTMLSelectElement>(null);
    const radioRefs = useRef<Partial<Record<TAdminEmailAudienceType, HTMLInputElement | null>>>({});
    const describedBy = cn(STATUS_ID, errorKey && ERROR_ID);

    useImperativeHandle(
      ref,
      () => ({
        focus: () => {
          if (draft.type === 'users') {
            pickerRef.current?.focus();
          } else if (draft.type === 'role') {
            roleSelectRef.current?.focus();
          } else if (draft.type === 'accountType') {
            accountTypeSelectRef.current?.focus();
          } else {
            radioRefs.current[draft.type]?.focus();
          }
        },
      }),
      [draft.type],
    );

    const getStatusMessage = () => {
      switch (recipientCount.status) {
        case 'incomplete':
          return localize(incompleteMessageKeys[draft.type]);
        case 'loading':
          return localize('com_ui_admin_emails_recipients_counting');
        case 'error':
          return localize('com_ui_admin_emails_recipients_count_error');
        case 'ready':
          return localize('com_ui_admin_emails_recipients_count', {
            count: recipientCount.count,
          });
      }
    };

    const selectClassName = (invalid: boolean) =>
      cn(fieldClassName, 'h-11', focusRingClassName, invalid && fieldErrorClassName);

    return (
      <fieldset className="space-y-4">
        <legend className="mb-3 text-sm font-semibold text-text-primary">
          {localize('com_ui_admin_emails_audience')}
        </legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {ADMIN_EMAIL_AUDIENCE_TYPES.map((type) => {
            const inputId = `admin-email-audience-${type}`;
            const descriptionId = `${inputId}-description`;
            return (
              <label
                key={type}
                htmlFor={inputId}
                className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-border-light bg-surface-primary px-3 py-2.5 hover:border-border-heavy has-[:checked]:border-gc-navy has-[:checked]:bg-surface-secondary dark:has-[:checked]:border-gc-navy-light"
              >
                <input
                  ref={(element) => {
                    radioRefs.current[type] = element;
                  }}
                  id={inputId}
                  type="radio"
                  name="admin-email-audience"
                  value={type}
                  checked={draft.type === type}
                  onChange={() => onChange({ ...draft, type })}
                  aria-labelledby={`${inputId}-label`}
                  aria-describedby={descriptionId}
                  className={cn('mt-0.5 size-4 shrink-0 accent-gc-navy', focusRingClassName)}
                />
                <span className="text-sm">
                  <span id={`${inputId}-label`} className="block font-medium text-text-primary">
                    {localize(audienceOptionKeys[type].label)}
                  </span>
                  <span id={descriptionId} className="block text-xs text-text-secondary">
                    {localize(audienceOptionKeys[type].description)}
                  </span>
                </span>
              </label>
            );
          })}
        </div>

        {draft.type === 'users' && (
          <RecipientPicker
            ref={pickerRef}
            selectedUsers={draft.users}
            onChange={(users) => onChange({ ...draft, users })}
            describedBy={describedBy}
            invalid={errorKey != null}
          />
        )}

        {draft.type === 'role' && (
          <div className="flex flex-col gap-2">
            <label htmlFor="admin-email-role" className="text-sm font-medium text-text-primary">
              {localize('com_ui_role')}
            </label>
            <select
              ref={roleSelectRef}
              id="admin-email-role"
              value={draft.role}
              onChange={(event) => onChange({ ...draft, role: event.target.value })}
              aria-describedby={describedBy}
              aria-invalid={errorKey != null || undefined}
              className={selectClassName(errorKey != null)}
            >
              <option value="">{localize('com_ui_admin_emails_role_placeholder')}</option>
              {(rolesQuery.data?.roles ?? []).map((role) => (
                <option key={role.name} value={role.name}>
                  {role.name}
                </option>
              ))}
            </select>
            {rolesQuery.isError && (
              <p className={errorTextClassName} role="alert">
                {localize('com_ui_admin_emails_roles_load_error')}
              </p>
            )}
          </div>
        )}

        {draft.type === 'accountType' && (
          <div className="flex flex-col gap-2">
            <label
              htmlFor="admin-email-account-type"
              className="text-sm font-medium text-text-primary"
            >
              {localize('com_ui_admin_emails_account_type')}
            </label>
            <select
              ref={accountTypeSelectRef}
              id="admin-email-account-type"
              value={draft.accountType}
              onChange={(event) => {
                const parsed = userAccountTypeSchema.safeParse(event.target.value);
                onChange({ ...draft, accountType: parsed.success ? parsed.data : '' });
              }}
              aria-describedby={describedBy}
              aria-invalid={errorKey != null || undefined}
              className={selectClassName(errorKey != null)}
            >
              <option value="">{localize('com_ui_admin_emails_account_type_placeholder')}</option>
              {USER_ACCOUNT_TYPES.map((accountType) => (
                <option key={accountType} value={accountType}>
                  {localize(accountTypeLabelKeys[accountType])}
                </option>
              ))}
            </select>
          </div>
        )}

        {errorKey && (
          <p id={ERROR_ID} className={cn('flex items-start gap-2', errorTextClassName)}>
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            {localize(errorKey)}
          </p>
        )}

        <p
          id={STATUS_ID}
          role="status"
          className="rounded-lg bg-surface-secondary px-3 py-2 text-sm text-text-primary"
        >
          {getStatusMessage()}
        </p>
      </fieldset>
    );
  },
);

export default AudienceFieldset;
