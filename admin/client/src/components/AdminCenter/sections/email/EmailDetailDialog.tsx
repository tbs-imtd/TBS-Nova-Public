import { useRef, useState } from 'react';
import {
  Button,
  Spinner,
  OGDialog,
  OGDialogTitle,
  OGDialogFooter,
  OGDialogHeader,
  OGDialogContent,
  OGDialogDescription,
} from '@librechat/client';
import type { TAdminEmailDetail, TAdminEmailSummary } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import {
  formatCount,
  formatDateTime,
  getAudienceLabel,
  getRecordErrorKey,
  focusAfterDialog,
  focusRingClassName,
  errorTextClassName,
} from './utils';
import { isAdminEmailActive, useGetAdminEmailQuery } from '~/data-provider';
import CancelEmailDialog from './CancelEmailDialog';
import EmailPreviewFrame from './EmailPreviewFrame';
import EmailStatusBadge from './EmailStatusBadge';
import { useLocalize } from '~/hooks';

type EmailDetailDialogProps = {
  emailId: string | null;
  onClose: () => void;
};

function DetailRow({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[minmax(0,10rem),minmax(0,1fr)] gap-3 py-2">
      <dt className="text-text-secondary">{term}</dt>
      <dd className="min-w-0 break-words text-text-primary">{children}</dd>
    </div>
  );
}

function EmailDetailBody({ email }: { email: TAdminEmailDetail }) {
  const localize = useLocalize();
  const dash = '—';

  return (
    <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr),minmax(0,1.2fr)]">
      <div className="min-w-0 space-y-5">
        <dl className="divide-y divide-border-light text-sm">
          <DetailRow term={localize('com_ui_admin_emails_column_status')}>
            <EmailStatusBadge status={email.status} />
            {email.cancelRequested && isAdminEmailActive(email.status) && (
              <span className="mt-1 block text-xs text-text-secondary">
                {localize('com_ui_admin_emails_cancel_pending')}
              </span>
            )}
          </DetailRow>
          <DetailRow term={localize('com_ui_admin_emails_column_audience')}>
            {getAudienceLabel(localize, email.audience)}
          </DetailRow>
          <DetailRow term={localize('com_ui_admin_emails_detail_recipients')}>
            {formatCount(email.recipientCount)}
          </DetailRow>
          <DetailRow term={localize('com_ui_admin_emails_detail_sent')}>
            {formatCount(email.sentCount)}
          </DetailRow>
          <DetailRow term={localize('com_ui_admin_emails_detail_failed')}>
            {formatCount(email.failedCount)}
          </DetailRow>
          <DetailRow term={localize('com_ui_admin_emails_column_sent_by')}>
            {email.createdBy?.name || dash}
          </DetailRow>
          <DetailRow term={localize('com_ui_admin_emails_column_created')}>
            {formatDateTime(email.createdAt)}
          </DetailRow>
          <DetailRow term={localize('com_ui_admin_emails_detail_started')}>
            {email.startedAt ? formatDateTime(email.startedAt) : dash}
          </DetailRow>
          <DetailRow term={localize('com_ui_admin_emails_detail_completed')}>
            {email.completedAt ? formatDateTime(email.completedAt) : dash}
          </DetailRow>
          {email.errorCode && (
            <DetailRow term={localize('com_ui_error')}>
              {localize(getRecordErrorKey(email.errorCode))}
              <code className="mt-1 block text-xs text-text-secondary">{email.errorCode}</code>
            </DetailRow>
          )}
        </dl>

        {email.failures.length > 0 && (
          <section aria-labelledby="admin-email-failures-heading" className="space-y-2">
            <h3
              id="admin-email-failures-heading"
              className="text-sm font-semibold text-text-primary"
            >
              {localize('com_ui_admin_emails_failures')}
            </h3>
            {email.failuresTruncated && (
              <p className="text-xs text-text-secondary">
                {localize('com_ui_admin_emails_failures_truncated', {
                  shown: formatCount(email.failures.length),
                  total: formatCount(email.failedCount),
                })}
              </p>
            )}
            <div className="max-h-56 overflow-auto rounded-lg border border-border-light">
              <table className="w-full text-left text-sm">
                <thead className="sticky top-0 bg-surface-secondary text-text-secondary">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">
                      {localize('com_ui_admin_emails_failure_address')}
                    </th>
                    <th scope="col" className="px-3 py-2 font-medium">
                      {localize('com_ui_admin_emails_failure_code')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-light">
                  {email.failures.map((failure, index) => (
                    <tr key={`${failure.userId ?? failure.email ?? 'unknown'}-${index}`}>
                      <td className="break-all px-3 py-2 text-text-primary">
                        {failure.email ?? dash}
                      </td>
                      <td className="px-3 py-2">
                        <code className="text-xs text-text-primary">{failure.code}</code>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>

      <section aria-labelledby="admin-email-detail-message-heading" className="min-w-0 space-y-2">
        <h3
          id="admin-email-detail-message-heading"
          className="text-sm font-semibold text-text-primary"
        >
          {localize('com_ui_admin_emails_detail_message')}
        </h3>
        <EmailPreviewFrame
          subject={email.subject}
          body={email.body}
          debounceMs={0}
          className="h-96"
        />
      </section>
    </div>
  );
}

export default function EmailDetailDialog({ emailId, onClose }: EmailDetailDialogProps) {
  const localize = useLocalize();
  const detailQuery = useGetAdminEmailQuery(emailId);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const [cancelTarget, setCancelTarget] = useState<TAdminEmailSummary | null>(null);
  const email = detailQuery.data?.email.id === emailId ? detailQuery.data?.email : undefined;
  const canCancel = email != null && isAdminEmailActive(email.status) && !email.cancelRequested;

  return (
    <OGDialog
      open={emailId != null}
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <OGDialogContent
        showCloseButton={false}
        className="w-11/12 max-w-5xl border-none bg-background text-foreground"
      >
        <OGDialogHeader>
          <OGDialogTitle>{localize('com_ui_admin_emails_detail_title')}</OGDialogTitle>
          <OGDialogDescription className="break-words">
            {email?.subject ??
              localize(
                detailQuery.isInitialLoading
                  ? 'com_ui_loading'
                  : 'com_ui_admin_emails_detail_error',
              )}
          </OGDialogDescription>
        </OGDialogHeader>

        {detailQuery.isInitialLoading && (
          <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-text-secondary">
            <Spinner className="size-5 motion-reduce:hidden" />
            {localize('com_ui_loading')}
          </div>
        )}
        {(detailQuery.isError || (!detailQuery.isFetching && email == null)) && (
          <p role="alert" className={errorTextClassName}>
            {localize('com_ui_admin_emails_detail_error')}
          </p>
        )}
        {email != null && <EmailDetailBody email={email} />}

        <OGDialogFooter className="gap-2 sm:space-x-0">
          {canCancel && (
            <Button
              ref={cancelButtonRef}
              variant="destructive"
              onClick={() => setCancelTarget(email)}
              className={focusRingClassName}
            >
              {localize('com_ui_admin_emails_cancel_send')}
            </Button>
          )}
          <Button
            ref={closeButtonRef}
            variant="outline"
            onClick={onClose}
            className={focusRingClassName}
          >
            {localize('com_ui_close')}
          </Button>
        </OGDialogFooter>

        <CancelEmailDialog
          email={cancelTarget}
          onClose={(cancelled) => {
            setCancelTarget(null);
            // A successful cancel removes the Cancel button once the record refreshes.
            focusAfterDialog(cancelled ? closeButtonRef.current : cancelButtonRef.current);
          }}
        />
      </OGDialogContent>
    </OGDialog>
  );
}
