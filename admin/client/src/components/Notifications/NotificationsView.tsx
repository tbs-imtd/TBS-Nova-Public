import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Button, Spinner } from '@librechat/client';
import { useRecoilValue } from 'recoil';
import type { TNotification } from 'librechat-data-provider';
import { DashboardHeader } from '~/components/ui';
import { useMarkNotificationReadMutation, useNotificationsInfiniteQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import store from '~/store';
import NotificationDetailModal from './NotificationDetailModal';
import {
  formatNotificationDate,
  getLocalizedNotificationTitle,
  getNotificationDisplayDate,
  getNotificationExcerpt,
  getNotificationTypeBadgeClassName,
  getNotificationTypeLabelKey,
  getNotificationVersion,
} from './notificationUtils';
import { cn } from '~/utils';

type NotificationFilter = 'all' | TNotification['type'];

export default function NotificationsView() {
  const localize = useLocalize();
  const lang = useRecoilValue(store.lang);
  const [typeFilter, setTypeFilter] = useState<NotificationFilter>('all');
  const [selectedNotification, setSelectedNotification] = useState<TNotification | null>(null);
  const queryParams = useMemo(
    () => ({
      limit: 20,
      ...(typeFilter === 'all' ? {} : { type: typeFilter }),
    }),
    [typeFilter],
  );
  const notificationsQuery = useNotificationsInfiniteQuery(queryParams, {
    staleTime: 30000,
  });
  const markReadMutation = useMarkNotificationReadMutation();

  const notifications = useMemo(
    () => notificationsQuery.data?.pages.flatMap((page) => page.notifications) ?? [],
    [notificationsQuery.data],
  );
  const filterOptions = useMemo(
    () => [
      { value: 'all' as const, label: localize('com_ui_notifications_filter_all') },
      {
        value: 'release_note' as const,
        label: localize('com_ui_notifications_filter_release_notes'),
      },
      { value: 'general' as const, label: localize('com_ui_notifications_filter_notifications') },
    ],
    [localize],
  );
  let content: ReactNode;

  if (notificationsQuery.isLoading) {
    content = (
      <div className="flex h-full items-center justify-center">
        <Spinner className="text-text-primary" />
      </div>
    );
  } else if (notifications.length === 0) {
    content = (
      <div className="bg-surface-secondary/40 rounded-xl border border-dashed border-border-light px-6 py-10 text-center text-sm text-text-secondary">
        {localize('com_ui_notifications_empty')}
      </div>
    );
  } else {
    content = (
      <div className="flex flex-col gap-3">
        {notifications.map((notification) => (
          <button
            key={notification.id}
            type="button"
            onClick={() => openNotification(notification)}
            className="bg-surface-secondary/30 flex w-full items-start gap-3 rounded-xl border border-border-light px-4 py-4 text-left transition hover:border-border-medium hover:bg-surface-hover"
          >
            <span
              className={`mt-1 h-2.5 w-2.5 rounded-full ${
                notification.isRead ? 'bg-transparent' : 'bg-gc-navy dark:bg-gc-navy-light'
              }`}
              aria-hidden="true"
            />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    'rounded-full px-2 py-1 text-[11px] font-medium',
                    getNotificationTypeBadgeClassName(notification),
                  )}
                >
                  {localize(getNotificationTypeLabelKey(notification))}
                </span>
                {getNotificationVersion(notification) ? (
                  <span className="text-xs font-medium text-text-secondary">
                    {getNotificationVersion(notification)}
                  </span>
                ) : null}
                <span className="text-xs text-text-secondary sm:ml-auto">
                  {formatNotificationDate(getNotificationDisplayDate(notification))}
                </span>
              </div>
              <div className="mt-2 flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                <h3
                  className={`text-sm text-text-primary ${
                    notification.isRead ? 'font-medium' : 'font-semibold'
                  }`}
                >
                  {getLocalizedNotificationTitle(notification, lang)}
                </h3>
              </div>
              <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-text-secondary">
                {getNotificationExcerpt(notification, lang)}
              </p>
            </div>
          </button>
        ))}
      </div>
    );
  }

  const openNotification = (notification: TNotification) => {
    setSelectedNotification(notification);

    if (!notification.isRead) {
      markReadMutation.mutate(notification.id);
    }
  };

  return (
    <div className="flex h-screen w-full flex-col bg-surface-primary p-0 lg:p-2">
      <DashboardHeader title={localize('com_ui_notifications')} />

      <div className="flex w-full flex-1 flex-col overflow-hidden px-4 pb-4 pt-3">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-border-light bg-surface-primary">
          <div className="border-b border-border-light px-4 py-4">
            <h2 className="text-base font-semibold text-text-primary">
              {localize('com_ui_notifications_latest')}
            </h2>
            <p className="mt-1 text-sm text-text-secondary">
              {localize('com_ui_notifications_page_description')}
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {filterOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setTypeFilter(option.value)}
                  aria-pressed={typeFilter === option.value}
                  className={cn(
                    'rounded-full border px-3 py-1.5 text-sm font-medium transition-colors focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
                    typeFilter === option.value
                      ? 'border-gc-navy bg-gc-navy text-white dark:border-gc-navy-light dark:bg-gc-navy-light dark:text-gc-navy'
                      : 'border-border-light bg-surface-secondary text-text-secondary hover:bg-surface-hover hover:text-text-primary',
                  )}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4">{content}</div>

          {notificationsQuery.hasNextPage ? (
            <div className="border-t border-border-light px-4 py-3">
              <Button
                variant="outline"
                className="w-full"
                onClick={() => notificationsQuery.fetchNextPage()}
                disabled={notificationsQuery.isFetchingNextPage}
              >
                {notificationsQuery.isFetchingNextPage ? (
                  <Spinner className="text-text-primary" />
                ) : (
                  localize('com_ui_load_more')
                )}
              </Button>
            </div>
          ) : null}
        </div>
      </div>

      <NotificationDetailModal
        notification={selectedNotification}
        open={selectedNotification != null}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedNotification(null);
          }
        }}
      />
    </div>
  );
}
