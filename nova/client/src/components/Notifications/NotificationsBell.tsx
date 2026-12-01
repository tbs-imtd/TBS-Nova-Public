import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Bell } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Spinner,
  TooltipAnchor,
} from '@librechat/client';
import { useNavigate } from 'react-router-dom';
import { useRecoilValue } from 'recoil';
import type { TNotification } from 'librechat-data-provider';
import {
  useMarkAllNotificationsReadMutation,
  useMarkNotificationReadMutation,
  useNotificationUnreadCountQuery,
  useNotificationsQuery,
} from '~/data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import store from '~/store';
import NotificationDetailModal from './NotificationDetailModal';
import {
  formatNotificationDate,
  getNotificationDisplayDate,
  getLocalizedNotificationTitle,
  getNotificationExcerpt,
  getNotificationTypeBadgeClassName,
  getNotificationTypeLabelKey,
  getNotificationVersion,
} from './notificationUtils';

const headerIconButtonClassName =
  'relative inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border border-border-light bg-surface-secondary p-2 text-text-primary transition-all ease-in-out hover:bg-surface-hover focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy disabled:pointer-events-none disabled:opacity-50 radix-state-open:bg-surface-hover dark:focus-visible:ring-gc-navy-light';

export default function NotificationsBell({ className }: { className?: string }) {
  const localize = useLocalize();
  const navigate = useNavigate();
  const lang = useRecoilValue(store.lang);
  const [menuOpen, setMenuOpen] = useState(false);
  const [selectedNotification, setSelectedNotification] = useState<TNotification | null>(null);
  const notificationsQuery = useNotificationsQuery(
    { limit: 3 },
    {
      staleTime: 30000,
    },
  );
  const unreadCountQuery = useNotificationUnreadCountQuery({
    staleTime: 30000,
  });
  const markReadMutation = useMarkNotificationReadMutation();
  const markAllReadMutation = useMarkAllNotificationsReadMutation();

  const notifications = notificationsQuery.data?.notifications ?? [];
  const unreadCount = Number(unreadCountQuery.data?.count ?? 0);
  const hasUnread = unreadCount > 0;
  let menuContent: ReactNode;

  if (notificationsQuery.isLoading) {
    menuContent = (
      <div className="flex items-center justify-center px-4 py-8">
        <Spinner className="text-text-primary" />
      </div>
    );
  } else if (notifications.length === 0) {
    menuContent = (
      <div className="px-4 py-8 text-center text-sm text-text-secondary">
        {localize('com_ui_notifications_empty')}
      </div>
    );
  } else {
    menuContent = notifications.map((notification) => (
      <DropdownMenuItem
        key={notification.id}
        onSelect={() => openNotification(notification)}
        className="cursor-pointer rounded-lg px-3 py-3"
      >
        <div className="flex w-full items-start gap-3">
          <span
            className={cn(
              'mt-1 h-2.5 w-2.5 rounded-full',
              notification.isRead ? 'bg-transparent' : 'bg-gc-navy dark:bg-gc-navy-light',
            )}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] font-medium',
                  getNotificationTypeBadgeClassName(notification),
                )}
              >
                {localize(getNotificationTypeLabelKey(notification))}
              </span>
              {getNotificationVersion(notification) ? (
                <span className="text-[11px] font-medium text-text-secondary">
                  {getNotificationVersion(notification)}
                </span>
              ) : null}
            </div>
            <div className="flex items-start justify-between gap-2">
              <span
                className={cn(
                  'line-clamp-1 text-sm text-text-primary',
                  !notification.isRead && 'font-semibold',
                )}
              >
                {getLocalizedNotificationTitle(notification, lang)}
              </span>
              <span className="shrink-0 text-[11px] text-text-secondary">
                {formatNotificationDate(getNotificationDisplayDate(notification))}
              </span>
            </div>
            <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-text-secondary">
              {getNotificationExcerpt(notification, lang)}
            </p>
          </div>
        </div>
      </DropdownMenuItem>
    ));
  }

  const buttonLabel = useMemo(() => {
    if (hasUnread) {
      return localize('com_ui_notifications_unread_count', { count: unreadCount });
    }
    return localize('com_ui_notifications');
  }, [hasUnread, localize, unreadCount]);

  const openNotification = (notification: TNotification) => {
    setSelectedNotification(notification);
    setMenuOpen(false);

    if (!notification.isRead) {
      markReadMutation.mutate(notification.id);
    }
  };

  return (
    <>
      <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild={true}>
          <TooltipAnchor
            description={buttonLabel}
            render={
              <button
                type="button"
                aria-label={buttonLabel}
                className={cn(headerIconButtonClassName, className)}
              >
                <Bell className="h-4 w-4 text-text-secondary" aria-hidden="true" />
                {hasUnread ? (
                  <span
                    data-testid="notifications-unread-dot"
                    aria-hidden="true"
                    className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-surface-secondary dark:bg-red-400 dark:ring-surface-secondary"
                  />
                ) : null}
              </button>
            }
          />
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          sideOffset={8}
          className="w-[360px] max-w-[calc(100vw-2rem)] p-0"
        >
          <div className="flex items-center justify-between px-4 py-3">
            <div>
              <div className="text-sm font-semibold text-text-primary">
                {localize('com_ui_notifications')}
              </div>
              {hasUnread ? (
                <div className="mt-0.5 text-xs text-text-secondary">
                  {localize('com_ui_notifications_unread_count', { count: unreadCount })}
                </div>
              ) : null}
            </div>
            {hasUnread ? (
              <button
                type="button"
                onClick={() => markAllReadMutation.mutate()}
                disabled={markAllReadMutation.isLoading}
                className="rounded-md px-2 py-1 text-xs font-semibold text-gc-navy transition hover:bg-surface-hover focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy disabled:cursor-wait disabled:opacity-60 dark:text-gc-navy-light dark:focus-visible:ring-gc-navy-light"
              >
                {localize('com_ui_notifications_mark_all_read')}
              </button>
            ) : null}
          </div>
          <DropdownMenuSeparator className="m-0" />
          <div className="max-h-[360px] overflow-y-auto p-1">{menuContent}</div>
          <DropdownMenuSeparator className="m-0" />
          <div className="p-2">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                navigate('/d/notifications');
              }}
              className="flex w-full items-center justify-center rounded-lg px-3 py-2 text-sm font-medium text-gc-navy transition hover:bg-surface-hover dark:text-gc-navy-light"
            >
              {localize('com_ui_see_all')}
            </button>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
      <NotificationDetailModal
        notification={selectedNotification}
        open={selectedNotification != null}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedNotification(null);
          }
        }}
      />
    </>
  );
}
