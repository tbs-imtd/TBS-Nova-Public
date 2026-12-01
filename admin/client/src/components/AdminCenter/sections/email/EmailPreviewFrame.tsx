import { useEffect, useMemo, useState } from 'react';
import { Spinner } from '@librechat/client';
import type { TAdminEmailDraftContent } from 'librechat-data-provider';
import { useAdminEmailPreviewQuery } from '~/data-provider';
import { errorTextClassName } from './utils';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

export const PREVIEW_DEBOUNCE_MS = 400;

type EmailPreviewFrameProps = {
  subject: string;
  body: string;
  /** Delay before the server renders edits; stored messages render immediately. */
  debounceMs?: number;
  className?: string;
};

/**
 * Shows the server-rendered branded email. The document is isolated in a fully sandboxed
 * iframe (`sandbox=""`: no scripts, no same-origin access, no navigation or forms).
 */
export default function EmailPreviewFrame({
  subject,
  body,
  debounceMs = PREVIEW_DEBOUNCE_MS,
  className,
}: EmailPreviewFrameProps) {
  const localize = useLocalize();
  const content = useMemo<TAdminEmailDraftContent>(() => ({ subject, body }), [subject, body]);
  const [debouncedContent, setDebouncedContent] = useState(content);

  useEffect(() => {
    if (debounceMs === 0) {
      setDebouncedContent(content);
      return;
    }
    const timeout = setTimeout(() => setDebouncedContent(content), debounceMs);
    return () => clearTimeout(timeout);
  }, [content, debounceMs]);

  const isEmpty = debouncedContent.subject.trim() === '' && debouncedContent.body.trim() === '';
  const previewQuery = useAdminEmailPreviewQuery(isEmpty ? null : debouncedContent);
  const html = previewQuery.data?.html;
  const hasError = previewQuery.isError || (html == null && !previewQuery.isFetching);

  if (isEmpty) {
    return (
      <div
        className={cn(
          'flex items-center justify-center rounded-lg border border-dashed border-border-medium bg-surface-secondary px-6 text-center text-sm text-text-secondary',
          className,
        )}
      >
        {localize('com_ui_admin_emails_preview_empty')}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {hasError ? (
        <p role="alert" className={errorTextClassName}>
          {localize('com_ui_admin_emails_preview_error')}
        </p>
      ) : (
        <p role="status" className="flex min-h-5 items-center gap-2 text-xs text-text-secondary">
          {previewQuery.isFetching && (
            <>
              <Spinner className="size-3.5 motion-reduce:hidden" />
              {localize('com_ui_admin_emails_preview_updating')}
            </>
          )}
        </p>
      )}
      {html != null ? (
        <iframe
          sandbox=""
          srcDoc={html}
          title={localize('com_ui_admin_emails_preview_frame_title')}
          referrerPolicy="no-referrer"
          className={cn('w-full rounded-lg border border-border-light bg-[#212121]', className)}
        />
      ) : (
        !hasError && (
          <div
            role="status"
            className={cn(
              'flex items-center justify-center gap-2 rounded-lg border border-border-light bg-surface-secondary text-sm text-text-secondary',
              className,
            )}
          >
            <Spinner className="size-4 motion-reduce:hidden" />
            {localize('com_ui_admin_emails_preview_rendering')}
          </div>
        )
      )}
    </div>
  );
}
