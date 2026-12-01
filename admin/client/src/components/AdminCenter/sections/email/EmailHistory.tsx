import { useRef, useState } from 'react';
import { Button } from '@librechat/client';
import type { TAdminEmailSummary } from 'librechat-data-provider';
import { useGetAdminEmailsQuery, isAdminEmailActive } from '~/data-provider';
import {
  formatCount,
  formatDateTime,
  getAudienceLabel,
  focusAfterDialog,
  focusRingClassName,
  errorTextClassName,
} from './utils';
import EmailDetailDialog from './EmailDetailDialog';
import CancelEmailDialog from './CancelEmailDialog';
import EmailStatusBadge from './EmailStatusBadge';
import { useLocalize } from '~/hooks';

export default function EmailHistory() {
  const localize = useLocalize();
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined]);
  const query = useGetAdminEmailsQuery({ cursor: cursors[cursors.length - 1] });
  const [emailId, setEmailId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<TAdminEmailSummary | null>(null);
  const returnFocusRef = useRef<HTMLButtonElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const rows = query.data?.emails ?? [];
  const headers = [
    'subject',
    'audience',
    'status',
    'progress',
    'sent_by',
    'created',
    'actions',
  ] as const;
  const headerKeys = {
    subject: 'com_ui_admin_emails_column_subject',
    audience: 'com_ui_admin_emails_column_audience',
    status: 'com_ui_admin_emails_column_status',
    progress: 'com_ui_admin_emails_column_progress',
    sent_by: 'com_ui_admin_emails_column_sent_by',
    created: 'com_ui_admin_emails_column_created',
    actions: 'com_ui_admin_emails_column_actions',
  } as const;
  const restoreFocus = () => focusAfterDialog(returnFocusRef.current, headingRef.current);
  return (
    <section aria-labelledby="admin-email-history-heading" className="min-w-0 space-y-4">
      <h3
        ref={headingRef}
        tabIndex={-1}
        id="admin-email-history-heading"
        className="text-lg font-semibold text-text-primary"
      >
        {localize('com_ui_admin_emails_history')}
      </h3>
      {query.isInitialLoading && (
        <p role="status" className="text-sm text-text-secondary">
          {localize('com_ui_loading')}
        </p>
      )}
      {(query.isError || (query.data == null && !query.isFetching)) && (
        <p role="alert" className={errorTextClassName}>
          {localize('com_ui_admin_emails_history_error')}
        </p>
      )}
      {query.isSuccess && rows.length === 0 && (
        <p className="text-sm text-text-secondary">
          {localize('com_ui_admin_emails_history_empty')}
        </p>
      )}
      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-border-light">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{localize('com_ui_admin_emails_history')}</caption>
            <thead className="bg-surface-secondary text-text-primary">
              <tr>
                {headers.map((header) => (
                  <th key={header} scope="col" className="px-4 py-3 font-semibold">
                    {localize(headerKeys[header])}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {rows.map((email) => (
                <tr key={email.id} className="text-text-primary">
                  <th
                    scope="row"
                    className="min-w-40 max-w-64 break-words px-4 py-3 text-left font-medium"
                  >
                    {email.subject}
                  </th>
                  <td className="px-4 py-3">{getAudienceLabel(localize, email.audience)}</td>
                  <td className="px-4 py-3">
                    <EmailStatusBadge status={email.status} />
                    {email.cancelRequested && isAdminEmailActive(email.status) && (
                      <span className="block text-xs">
                        {localize('com_ui_admin_emails_cancel_pending')}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    {localize('com_ui_admin_emails_progress', {
                      sent: formatCount(email.sentCount),
                      failed: formatCount(email.failedCount),
                      total: formatCount(email.recipientCount),
                    })}
                  </td>
                  <td className="px-4 py-3">{email.createdBy?.name || '—'}</td>
                  <td className="px-4 py-3">
                    <time dateTime={email.createdAt}>{formatDateTime(email.createdAt)}</time>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        aria-label={localize('com_ui_admin_emails_view_label', {
                          subject: email.subject,
                        })}
                        onClick={(event) => {
                          returnFocusRef.current = event.currentTarget;
                          setEmailId(email.id);
                        }}
                        className={focusRingClassName}
                      >
                        {localize('com_ui_admin_emails_view')}
                      </Button>
                      {isAdminEmailActive(email.status) && !email.cancelRequested && (
                        <Button
                          variant="outline"
                          aria-label={localize('com_ui_admin_emails_cancel_label', {
                            subject: email.subject,
                          })}
                          onClick={(event) => {
                            returnFocusRef.current = event.currentTarget;
                            setCancelTarget(email);
                          }}
                          className={focusRingClassName}
                        >
                          {localize('com_ui_admin_emails_cancel_send')}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <nav
        aria-label={localize('com_ui_admin_emails_pagination')}
        className="flex justify-end gap-3"
      >
        <Button
          variant="outline"
          disabled={cursors.length < 2 || query.isFetching}
          onClick={() => setCursors((current) => current.slice(0, -1))}
          className={focusRingClassName}
        >
          {localize('com_ui_prev')}
        </Button>
        <Button
          variant="outline"
          disabled={!query.data?.nextCursor || query.isFetching || query.isError}
          onClick={() => {
            if (query.data?.nextCursor)
              setCursors((current) => [...current, query.data?.nextCursor ?? undefined]);
          }}
          className={focusRingClassName}
        >
          {localize('com_ui_next')}
        </Button>
      </nav>
      <EmailDetailDialog
        emailId={emailId}
        onClose={() => {
          setEmailId(null);
          restoreFocus();
        }}
      />
      <CancelEmailDialog
        email={cancelTarget}
        onClose={() => {
          setCancelTarget(null);
          restoreFocus();
        }}
      />
    </section>
  );
}
