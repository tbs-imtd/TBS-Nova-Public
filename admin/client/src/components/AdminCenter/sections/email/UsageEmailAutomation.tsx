import { useMemo, useRef, useState } from 'react';
import { Button, Input, Textarea } from '@librechat/client';
import {
  adminUsageEmailSettingsSchema,
  renderAdminUsageEmailContent,
} from 'librechat-data-provider';
import type { AdminUsageEmailResponse } from 'librechat-data-provider';
import type { FormEvent } from 'react';
import type { TranslationKeys } from '~/hooks';
import {
  useGetAdminUsageEmailQuery,
  useUpdateAdminUsageEmailMutation,
  useSendAdminTestEmailMutation,
} from '~/data-provider';
import { fieldClassName, errorTextClassName, focusRingClassName } from './utils';
import { useAuthContext, useLocalize } from '~/hooks';
import EmailPreviewFrame from './EmailPreviewFrame';

function AutomationForm({
  data,
  configured,
}: {
  data: AdminUsageEmailResponse;
  configured: boolean;
}) {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const save = useUpdateAdminUsageEmailMutation();
  const test = useSendAdminTestEmailMutation();
  const [draft, setDraft] = useState(data.settings);
  const [threshold, setThreshold] = useState(String(data.settings.thresholdPercent));
  const [showPreview, setShowPreview] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [message, setMessage] = useState<TranslationKeys | null>(null);
  const [error, setError] = useState<TranslationKeys | null>(null);
  const lock = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const settings = useMemo(
    () => ({ ...draft, thresholdPercent: Number(threshold) }),
    [draft, threshold],
  );
  const preview = useMemo(() => renderAdminUsageEmailContent(settings), [settings]);
  const busy = save.isLoading || test.isLoading;
  const clearFeedback = () => {
    setMessage(null);
    setError(null);
    setInvalid(false);
  };

  const validate = () => {
    const result = adminUsageEmailSettingsSchema.safeParse(settings);
    setMessage(null);
    setError(null);
    setInvalid(!result.success);
    if (!result.success) {
      setError('com_ui_admin_emails_automation_invalid');
      const path = result.error.issues[0]?.path.join('.');
      const name = path?.startsWith('content.') ? path : 'thresholdPercent';
      form.current?.querySelector<HTMLElement>(`[name="${name}"]`)?.focus();
      return null;
    }
    return result.data;
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (lock.current) return;
    const validated = validate();
    if (!validated) return;
    lock.current = true;
    save.mutate(validated, {
      onSuccess: () => setMessage('com_ui_admin_emails_automation_saved'),
      onError: () => setError('com_ui_admin_emails_automation_save_error'),
      onSettled: () => {
        lock.current = false;
      },
    });
  };
  const sendTest = () => {
    if (lock.current || !configured || !user?.email) return;
    const validated = validate();
    if (!validated) return;
    lock.current = true;
    test.mutate(
      { content: renderAdminUsageEmailContent(validated) },
      {
        onSuccess: () => setMessage('com_ui_admin_emails_automation_test_sent'),
        onError: () => setError('com_ui_admin_emails_error_test_failed'),
        onSettled: () => {
          lock.current = false;
        },
      },
    );
  };
  const editContent = (language: 'en' | 'fr', field: 'subject' | 'body', value: string) => {
    clearFeedback();
    setDraft((current) => ({
      ...current,
      content: {
        ...current.content,
        [language]: { ...current.content[language], [field]: value },
      },
    }));
  };

  return (
    <form ref={form} onSubmit={submit} noValidate aria-busy={busy} className="space-y-5">
      <p role="status" className="text-sm font-medium text-text-primary">
        {localize(
          data.settings.enabled
            ? 'com_ui_admin_emails_automation_active'
            : 'com_ui_admin_emails_automation_inactive',
        )}
      </p>
      <label className="flex items-center gap-3 text-sm font-medium text-text-primary">
        <input
          type="checkbox"
          checked={draft.enabled}
          onChange={(event) => {
            clearFeedback();
            setDraft({ ...draft, enabled: event.target.checked });
          }}
          disabled={busy}
          aria-describedby="usage-email-behavior"
          className={`size-5 ${focusRingClassName}`}
        />
        {localize('com_ui_admin_emails_automation_enabled')}
      </label>
      <p id="usage-email-behavior" className="text-sm text-text-secondary">
        {localize('com_ui_admin_emails_automation_behavior')}
      </p>
      <label className="flex items-center gap-3 text-sm font-medium text-text-primary">
        <input
          type="checkbox"
          checked={draft.autoResetEnabled}
          onChange={(event) => {
            clearFeedback();
            setDraft({ ...draft, autoResetEnabled: event.target.checked });
          }}
          disabled={busy}
          aria-describedby="usage-email-auto-reset-help"
          className={`size-5 ${focusRingClassName}`}
        />
        {localize('com_ui_admin_emails_automation_auto_reset')}
      </label>
      <p id="usage-email-auto-reset-help" className="text-sm text-text-secondary">
        {localize('com_ui_admin_emails_automation_auto_reset_help')}
      </p>
      <div className="max-w-xs space-y-2">
        <label
          htmlFor="usage-email-threshold"
          className="block text-sm font-medium text-text-primary"
        >
          {localize('com_ui_admin_emails_automation_threshold')}
        </label>
        <Input
          id="usage-email-threshold"
          name="thresholdPercent"
          type="number"
          min={1}
          max={100}
          step={1}
          value={threshold}
          onChange={(event) => {
            clearFeedback();
            setThreshold(event.target.value);
          }}
          disabled={busy}
          aria-invalid={invalid}
          aria-describedby={invalid ? 'usage-email-error' : undefined}
          className={fieldClassName}
        />
      </div>
      <p className="text-sm text-text-secondary" id="usage-email-placeholders">
        {localize('com_ui_admin_emails_automation_placeholders')}
      </p>
      <div className="grid min-w-0 gap-5 lg:grid-cols-2">
        {(['en', 'fr'] as const).map((language) => (
          <fieldset key={language} disabled={busy} className="min-w-0 space-y-3">
            <legend className="mb-2 text-base font-semibold text-text-primary">
              {localize(
                language === 'en'
                  ? 'com_ui_admin_emails_automation_english'
                  : 'com_ui_admin_emails_automation_french',
              )}
            </legend>
            <div className="space-y-2">
              <label
                htmlFor={`usage-email-subject-${language}`}
                className="block text-sm font-medium text-text-primary"
              >
                {localize(
                  language === 'en'
                    ? 'com_ui_admin_emails_automation_subject_en'
                    : 'com_ui_admin_emails_automation_subject_fr',
                )}
              </label>
              <Input
                id={`usage-email-subject-${language}`}
                name={`content.${language}.subject`}
                lang={language}
                value={draft.content[language].subject}
                onChange={(event) => editContent(language, 'subject', event.target.value)}
                maxLength={90}
                aria-invalid={invalid}
                aria-describedby={invalid ? 'usage-email-error' : 'usage-email-placeholders'}
                className={fieldClassName}
              />
            </div>
            <div className="space-y-2">
              <label
                htmlFor={`usage-email-body-${language}`}
                className="block text-sm font-medium text-text-primary"
              >
                {localize(
                  language === 'en'
                    ? 'com_ui_admin_emails_automation_body_en'
                    : 'com_ui_admin_emails_automation_body_fr',
                )}
              </label>
              <Textarea
                id={`usage-email-body-${language}`}
                name={`content.${language}.body`}
                lang={language}
                value={draft.content[language].body}
                onChange={(event) => editContent(language, 'body', event.target.value)}
                rows={7}
                maxLength={9000}
                aria-invalid={invalid}
                aria-describedby={invalid ? 'usage-email-error' : 'usage-email-placeholders'}
                className={`${fieldClassName} min-h-[180px]`}
              />
            </div>
          </fieldset>
        ))}
      </div>
      {error && (
        <p id="usage-email-error" role="alert" className={errorTextClassName}>
          {localize(error)}
        </p>
      )}
      {busy && (
        <p role="status" className="text-sm text-text-primary">
          {localize(
            save.isLoading
              ? 'com_ui_admin_emails_automation_saving'
              : 'com_ui_admin_emails_sending_test',
          )}
        </p>
      )}
      {!busy && message && (
        <p role="status" className="text-sm text-text-primary">
          {localize(message)}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={busy}>
          {localize('com_ui_admin_emails_automation_save')}
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy || !configured || !user?.email}
          onClick={sendTest}
        >
          {localize('com_ui_admin_emails_automation_test_button')}
        </Button>
        <Button
          type="button"
          variant="outline"
          aria-expanded={showPreview}
          aria-controls="usage-email-preview"
          onClick={() => setShowPreview(!showPreview)}
        >
          {localize('com_ui_admin_emails_automation_preview')}
        </Button>
      </div>
      {showPreview && (
        <div id="usage-email-preview">
          <EmailPreviewFrame {...preview} className="h-[560px]" />
        </div>
      )}
      <p className="text-sm text-text-secondary">
        {localize('com_ui_admin_emails_automation_activity', {
          month: data.activity.month,
          sent: data.activity.sent,
          failed: data.activity.failed,
          unconfirmed: data.activity.unconfirmed,
          suppressed: data.activity.suppressed ?? 0,
        })}
      </p>
      <p className="text-xs text-text-secondary">
        {localize('com_ui_admin_emails_automation_delivery_note')}
      </p>
    </form>
  );
}

export default function UsageEmailAutomation({ configured }: { configured: boolean }) {
  const localize = useLocalize();
  const query = useGetAdminUsageEmailQuery();
  return (
    <section
      aria-labelledby="usage-email-heading"
      className="space-y-4 rounded-xl border border-border-light bg-surface-primary p-5"
    >
      <h3 id="usage-email-heading" className="text-lg font-semibold text-text-primary">
        {localize('com_ui_admin_emails_automation_title')}
      </h3>
      {query.isError && (
        <p role="alert" className={errorTextClassName}>
          {localize('com_ui_admin_emails_automation_load_error')}
        </p>
      )}
      {query.data ? (
        <AutomationForm data={query.data} configured={configured} />
      ) : (
        <p role="status" className="text-sm text-text-secondary">
          {localize(
            query.isInitialLoading ? 'com_ui_loading' : 'com_ui_admin_emails_automation_load_error',
          )}
        </p>
      )}
    </section>
  );
}
