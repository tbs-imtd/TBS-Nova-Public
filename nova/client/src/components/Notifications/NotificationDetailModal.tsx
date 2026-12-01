import { useRef } from 'react';
import {
  OGDialog,
  OGDialogContent,
  OGDialogHeader,
  OGDialogTitle,
  useToastContext,
} from '@librechat/client';
import { useRecoilValue } from 'recoil';
import type { TNotification } from 'librechat-data-provider';
import NotificationBody from './NotificationBody';
import { useLocalize } from '~/hooks';
import { useAcknowledgeReleaseMutation } from '~/data-provider';
import store from '~/store';
import {
  formatNotificationDate,
  getLocalizedNotificationTitle,
  getNotificationDisplayDate,
  getNotificationTypeBadgeClassName,
  getNotificationTypeLabelKey,
  getNotificationVersion,
} from './notificationUtils';
import { cn } from '~/utils';

export default function NotificationDetailModal({
  notification,
  open,
  onOpenChange,
  acknowledgeOnClose = true,
}: {
  notification: TNotification | null;
  open: boolean;
  acknowledgeOnClose?: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const localize = useLocalize();
  const acknowledge = useAcknowledgeReleaseMutation();
  const { showToast } = useToastContext();
  const titleRef = useRef<HTMLHeadingElement>(null);
  const lang = useRecoilValue(store.lang);
  const title = notification ? getLocalizedNotificationTitle(notification, lang) : '';
  const typeLabel = notification ? localize(getNotificationTypeLabelKey(notification)) : '';
  const version = notification ? getNotificationVersion(notification) : '';
  const displayDate = notification
    ? formatNotificationDate(getNotificationDisplayDate(notification))
    : '';

  return (
    <OGDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && open && acknowledgeOnClose && notification?.type === 'release_note') {
          acknowledge.mutate(notification.id, {
            onError: () =>
              showToast({
                message: localize('com_ui_notification_acknowledgement_error'),
                status: 'error',
              }),
          });
        }
        onOpenChange(nextOpen);
      }}
    >
      <OGDialogContent
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          titleRef.current?.focus();
        }}
        className="max-h-[90vh] w-[calc(100vw-2rem)] max-w-3xl overflow-y-auto border-border-light bg-surface-primary text-text-primary"
      >
        <OGDialogHeader className="border-b border-border-light pb-3 text-left">
          <OGDialogTitle
            ref={titleRef}
            tabIndex={-1}
            className="text-lg font-semibold text-text-primary"
          >
            {title}
          </OGDialogTitle>
          {notification ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-text-secondary">
              <span
                className={cn(
                  'rounded-full px-2 py-1 text-[11px] font-medium',
                  getNotificationTypeBadgeClassName(notification),
                )}
              >
                {typeLabel}
              </span>
              {version ? <span className="font-medium text-text-secondary">{version}</span> : null}
              {displayDate ? <p className="text-xs text-text-secondary">{displayDate}</p> : null}
            </div>
          ) : null}
        </OGDialogHeader>
        <div className="markdown prose light dark:prose-invert mt-4 max-w-none break-words">
          {notification && <NotificationBody notification={notification} lang={lang} />}
        </div>
      </OGDialogContent>
    </OGDialog>
  );
}
