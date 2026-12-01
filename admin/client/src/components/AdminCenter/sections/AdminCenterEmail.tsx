import { useMemo, useRef, useState } from 'react';
import { AlertCircle, Clock3, Mail, Send } from 'lucide-react';
import {
  Button,
  Input,
  Textarea,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  OGDialog,
  OGDialogTemplate,
  useToastContext,
} from '@librechat/client';
import {
  adminEmailContentSchema,
  ADMIN_EMAIL_BODY_MAX_LENGTH,
  ADMIN_EMAIL_SUBJECT_MAX_LENGTH,
} from 'librechat-data-provider';
import type { FormEvent } from 'react';
import type { TranslationKeys } from '~/hooks';
import type { TAdminEmailSendRequest } from 'librechat-data-provider';
import type { AudienceFieldsetHandle, RecipientCountState } from './email/AudienceFieldset';
import {
  buildAudience,
  getRecipientCountParams,
  INITIAL_AUDIENCE_DRAFT,
  errorTextClassName,
  focusRingClassName,
  fieldClassName,
  formatCount,
  getAdminEmailErrorKey,
  focusAfterDialog,
} from './email/utils';
import {
  useGetAdminEmailConfigQuery,
  useGetAdminEmailRecipientCountQuery,
  useSendAdminEmailMutation,
  useSendAdminTestEmailMutation,
} from '~/data-provider';
import AudienceFieldset from './email/AudienceFieldset';
import EmailPreviewFrame from './email/EmailPreviewFrame';
import EmailHistory from './email/EmailHistory';
import UsageEmailAutomation from './email/UsageEmailAutomation';
import { useAuthContext, useLocalize } from '~/hooks';
import { NotificationSeverity } from '~/common';
import { cn } from '~/utils';

const tabClassName =
  'h-full min-w-0 whitespace-normal rounded-t-md border-b-2 border-transparent px-3 py-2 text-sm font-medium text-text-secondary transition-colors hover:text-text-primary data-[state=active]:border-gc-navy data-[state=active]:bg-transparent data-[state=active]:text-text-primary data-[state=active]:shadow-none dark:data-[state=active]:border-gc-navy-light';

export default function AdminCenterEmail() {
  const localize = useLocalize();
  const { user } = useAuthContext();
  const { showToast } = useToastContext();
  const config = useGetAdminEmailConfigQuery();
  const send = useSendAdminEmailMutation();
  const test = useSendAdminTestEmailMutation();
  const [activeTab, setActiveTab] = useState('custom');
  const [draft, setDraft] = useState(INITIAL_AUDIENCE_DRAFT);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<{
    audience?: TranslationKeys;
    subject?: TranslationKeys;
    body?: TranslationKeys;
  }>({});
  const [errorKey, setErrorKey] = useState<TranslationKeys | null>(null);
  const [confirmation, setConfirmation] = useState<{
    request: TAdminEmailSendRequest;
    count: number;
  } | null>(null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const audienceRef = useRef<AudienceFieldsetHandle>(null);
  const sendButtonRef = useRef<HTMLButtonElement>(null);
  const submitLock = useRef(false);
  const confirmationUsed = useRef(false);
  const params = useMemo(() => getRecipientCountParams(draft), [draft]);
  const countQuery = useGetAdminEmailRecipientCountQuery(params);
  const configured = config.data?.configured === true && !config.isError;
  const busy = send.isLoading || test.isLoading;
  let recipientCount: RecipientCountState = { status: 'incomplete' };
  if (draft.type === 'users' && draft.users.length > 0) {
    recipientCount = { status: 'ready', count: draft.users.length };
  } else if (draft.type !== 'users' && params != null) {
    if (countQuery.isError) recipientCount = { status: 'error' };
    else if (countQuery.data) recipientCount = { status: 'ready', count: countQuery.data.count };
    else recipientCount = { status: countQuery.isFetching ? 'loading' : 'error' };
  }
  let configMessage: TranslationKeys = 'com_ui_admin_emails_error_unavailable';
  if (config.isInitialLoading) configMessage = 'com_ui_loading';
  else if (!config.isError && config.data?.configured === false)
    configMessage = 'com_ui_admin_emails_error_not_configured';

  const validate = (withAudience: boolean) => {
    const content = adminEmailContentSchema.safeParse({ subject, body });
    const next: typeof errors = {};
    if (withAudience && !buildAudience(draft)) {
      next.audience = 'com_ui_admin_emails_error_no_recipients';
    } else if (withAudience && recipientCount.status === 'error') {
      next.audience = 'com_ui_admin_emails_recipients_count_error';
    } else if (withAudience && recipientCount.status === 'loading') {
      next.audience = 'com_ui_admin_emails_recipients_counting';
    } else if (withAudience && recipientCount.status === 'ready' && recipientCount.count === 0) {
      next.audience = 'com_ui_admin_emails_error_no_recipients';
    }
    if (!content.success) {
      for (const issue of content.error.issues) {
        if (issue.path[0] === 'subject') next.subject = 'com_ui_admin_emails_subject_invalid';
        if (issue.path[0] === 'body') next.body = 'com_ui_admin_emails_body_invalid';
      }
    }
    setErrors(next);
    setErrorKey(null);
    if (next.audience) audienceRef.current?.focus();
    else if (next.subject) subjectRef.current?.focus();
    else if (next.body) bodyRef.current?.focus();
    return content.success && Object.keys(next).length === 0 ? content.data : null;
  };
  const prepareSend = (event: FormEvent) => {
    event.preventDefault();
    const content = validate(true);
    const audience = buildAudience(draft);
    if (content && audience && recipientCount.status === 'ready' && configured && !busy) {
      confirmationUsed.current = false;
      setConfirmation({ request: { content, audience }, count: recipientCount.count });
    }
  };
  const closeConfirmation = () => {
    if (submitLock.current) return;
    setConfirmation(null);
    focusAfterDialog(sendButtonRef.current);
  };
  const confirmSend = () => {
    if (!confirmation || submitLock.current || confirmationUsed.current) return;
    confirmationUsed.current = true;
    submitLock.current = true;
    send.mutate(confirmation.request, {
      onSuccess: () => {
        setSubject('');
        setBody('');
        setErrors({});
        setConfirmation(null);
        showToast({
          message: localize('com_ui_admin_emails_send_success'),
          severity: NotificationSeverity.SUCCESS,
        });
        focusAfterDialog(subjectRef.current);
      },
      onError: (error) => {
        confirmationUsed.current = false;
        setErrorKey(getAdminEmailErrorKey(error, 'com_ui_admin_emails_error_unavailable'));
      },
      onSettled: () => {
        submitLock.current = false;
      },
    });
  };
  const sendTest = () => {
    const content = validate(false);
    if (!content || busy || !configured || !user?.email || submitLock.current) return;
    submitLock.current = true;
    test.mutate(
      { content },
      {
        onSuccess: () =>
          showToast({
            message: localize('com_ui_admin_emails_test_success', { email: user.email }),
            severity: NotificationSeverity.SUCCESS,
          }),
        onError: (error) =>
          setErrorKey(getAdminEmailErrorKey(error, 'com_ui_admin_emails_error_test_failed')),
        onSettled: () => {
          submitLock.current = false;
        },
      },
    );
  };

  return (
    <section aria-labelledby="admin-email-heading" className="min-w-0 space-y-6">
      <div className="space-y-2">
        <h2 id="admin-email-heading" className="text-2xl font-semibold text-text-primary">
          {localize('com_ui_admin_email')}
        </h2>
        <p className="max-w-3xl text-sm text-text-secondary">
          {localize('com_ui_admin_emails_description')}
        </p>
      </div>
      {(!configured || config.isLoading) && (
        <p
          role="status"
          className="flex gap-2 rounded-lg border border-border-heavy bg-surface-secondary p-4 text-sm text-text-primary"
        >
          <AlertCircle className="size-5 shrink-0" aria-hidden="true" />
          {localize(configMessage)}
        </p>
      )}
      <Tabs value={activeTab} onValueChange={setActiveTab}>
        <TabsList
          aria-label={localize('com_ui_admin_emails_tabs')}
          className="grid w-full grid-cols-2 gap-1 border-b border-border-light bg-transparent p-0 pb-px sm:flex sm:justify-start"
        >
          <TabsTrigger value="custom" className={cn(tabClassName, focusRingClassName)}>
            <Mail className="mr-2 size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">
              {localize('com_ui_admin_emails_tab_custom')}
            </span>
          </TabsTrigger>
          <TabsTrigger value="automated" className={cn(tabClassName, focusRingClassName)}>
            <Clock3 className="mr-2 size-4 shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">
              {localize('com_ui_admin_emails_tab_automated')}
            </span>
          </TabsTrigger>
        </TabsList>
        <TabsContent
          value="custom"
          forceMount
          hidden={activeTab !== 'custom'}
          className="space-y-6 p-0 pt-5"
        >
          <div className="grid min-w-0 gap-6 xl:grid-cols-2">
            <form
              onSubmit={prepareSend}
              noValidate
              className="min-w-0 space-y-5 rounded-xl border border-border-light bg-surface-primary p-5"
            >
              <h3 className="text-lg font-semibold text-text-primary">
                {localize('com_ui_admin_emails_compose')}
              </h3>
              <AudienceFieldset
                ref={audienceRef}
                draft={draft}
                onChange={(value) => {
                  setDraft(value);
                  setErrors((current) => ({ ...current, audience: undefined }));
                }}
                recipientCount={recipientCount}
                errorKey={errors.audience}
              />
              <div className="space-y-2">
                <label
                  htmlFor="admin-email-subject"
                  className="block text-sm font-medium text-text-primary"
                >
                  {localize('com_ui_admin_emails_subject')}
                </label>
                <Input
                  ref={subjectRef}
                  id="admin-email-subject"
                  value={subject}
                  onChange={(event) => {
                    setSubject(event.target.value);
                    setErrors((current) => ({ ...current, subject: undefined }));
                  }}
                  maxLength={ADMIN_EMAIL_SUBJECT_MAX_LENGTH}
                  aria-invalid={Boolean(errors.subject) || undefined}
                  aria-describedby="admin-email-subject-help admin-email-subject-error"
                  className={cn(fieldClassName, 'h-11', focusRingClassName)}
                />
                <p id="admin-email-subject-help" className="text-xs text-text-secondary">
                  {localize('com_ui_admin_emails_character_count', {
                    count: subject.length,
                    max: formatCount(ADMIN_EMAIL_SUBJECT_MAX_LENGTH),
                  })}
                </p>
                <p id="admin-email-subject-error" className={errorTextClassName}>
                  {errors.subject ? localize(errors.subject) : ''}
                </p>
              </div>
              <div className="space-y-2">
                <label
                  htmlFor="admin-email-body"
                  className="block text-sm font-medium text-text-primary"
                >
                  {localize('com_ui_admin_emails_body')}
                </label>
                <Textarea
                  ref={bodyRef}
                  id="admin-email-body"
                  value={body}
                  onChange={(event) => {
                    setBody(event.target.value);
                    setErrors((current) => ({ ...current, body: undefined }));
                  }}
                  maxLength={ADMIN_EMAIL_BODY_MAX_LENGTH}
                  rows={12}
                  aria-invalid={Boolean(errors.body) || undefined}
                  aria-describedby="admin-email-body-help admin-email-body-count admin-email-body-error"
                  className={cn(fieldClassName, 'min-h-64 py-3', focusRingClassName)}
                />
                <p id="admin-email-body-help" className="text-xs text-text-secondary">
                  {localize('com_ui_admin_emails_body_help')}
                </p>
                <p id="admin-email-body-count" className="text-xs text-text-secondary">
                  {localize('com_ui_admin_emails_character_count', {
                    count: body.length,
                    max: formatCount(ADMIN_EMAIL_BODY_MAX_LENGTH),
                  })}
                </p>
                <p id="admin-email-body-error" className={errorTextClassName}>
                  {errors.body ? localize(errors.body) : ''}
                </p>
              </div>
              {!confirmation && errorKey && (
                <p role="alert" className={errorTextClassName}>
                  {localize(errorKey)}
                </p>
              )}
              {!user?.email && (
                <p className="text-sm text-text-secondary">
                  {localize('com_ui_admin_emails_error_test_no_address')}
                </p>
              )}
              <div className="flex flex-wrap justify-end gap-3">
                <Button
                  type="button"
                  variant="outline"
                  onClick={sendTest}
                  disabled={!configured || busy || !user?.email}
                  className={focusRingClassName}
                >
                  {localize(
                    test.isLoading
                      ? 'com_ui_admin_emails_sending_test'
                      : 'com_ui_admin_emails_send_test',
                  )}
                </Button>
                <Button
                  ref={sendButtonRef}
                  type="submit"
                  disabled={!configured || busy}
                  className={focusRingClassName}
                >
                  <Send className="mr-2 size-4" aria-hidden="true" />
                  {localize('com_ui_admin_emails_send')}
                </Button>
              </div>
            </form>
            <section aria-labelledby="admin-email-preview-heading" className="min-w-0 space-y-3">
              <h3
                id="admin-email-preview-heading"
                className="text-lg font-semibold text-text-primary"
              >
                {localize('com_ui_admin_emails_preview')}
              </h3>
              <EmailPreviewFrame
                subject={subject}
                body={body}
                className="h-80 max-h-[80vh] min-h-64 xl:h-[40rem]"
              />
            </section>
          </div>
          <EmailHistory />
        </TabsContent>
        <TabsContent
          value="automated"
          forceMount
          hidden={activeTab !== 'automated'}
          className="p-0 pt-5"
        >
          <UsageEmailAutomation configured={configured} />
        </TabsContent>
      </Tabs>
      <OGDialog
        open={confirmation != null}
        onOpenChange={(open) => {
          if (!open) closeConfirmation();
        }}
      >
        <OGDialogTemplate
          title={localize('com_ui_admin_emails_confirm_title')}
          showCloseButton={false}
          showCancelButton={false}
          className="max-w-lg"
          main={
            <div className="space-y-3 text-sm text-text-primary">
              <p>
                {localize(
                  confirmation?.request.audience.type === 'all'
                    ? 'com_ui_admin_emails_confirm_all'
                    : 'com_ui_admin_emails_confirm_body',
                  { count: confirmation?.count ?? 0 },
                )}
              </p>
              <p className="break-words font-semibold">{confirmation?.request.content.subject}</p>
              <p>{localize('com_ui_admin_emails_confirm_count_notice')}</p>
              {errorKey && (
                <p role="alert" className={errorTextClassName}>
                  {localize(errorKey)}
                </p>
              )}
            </div>
          }
          buttons={
            <>
              <Button
                variant="outline"
                onClick={closeConfirmation}
                disabled={send.isLoading}
                className={focusRingClassName}
              >
                {localize('com_ui_cancel')}
              </Button>
              <Button
                onClick={confirmSend}
                disabled={send.isLoading}
                aria-busy={send.isLoading}
                className={focusRingClassName}
              >
                {localize(
                  send.isLoading
                    ? 'com_ui_admin_emails_queueing'
                    : 'com_ui_admin_emails_confirm_send',
                )}
              </Button>
            </>
          }
        />
      </OGDialog>
    </section>
  );
}
