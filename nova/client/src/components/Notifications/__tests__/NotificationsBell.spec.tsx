import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import type { TNotification } from 'librechat-data-provider';
import NotificationsBell from '../NotificationsBell';
import store from '~/store';

const mockNavigate = jest.fn();
const mockMarkAllRead = jest.fn();
const mockMarkRead = jest.fn();
const mockUseNotificationsQuery = jest.fn();
const mockUseNotificationUnreadCountQuery = jest.fn();

type DropdownMenuProps = {
  children: React.ReactNode;
};

type DropdownMenuItemProps = {
  children: React.ReactNode;
  onSelect?: () => void;
  className?: string;
};

jest.mock('react-router-dom', () => ({
  useNavigate: () => mockNavigate,
}));

jest.mock('lucide-react', () => ({
  Bell: (props: React.SVGProps<SVGSVGElement>) => <svg {...props} />,
}));

jest.mock('@librechat/client', () => ({
  DropdownMenu: ({ children }: DropdownMenuProps) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: DropdownMenuProps) => <>{children}</>,
  DropdownMenuContent: ({ children }: DropdownMenuProps) => <div>{children}</div>,
  DropdownMenuItem: ({ children, onSelect, className }: DropdownMenuItemProps) => (
    <button type="button" className={className} onClick={() => onSelect?.()}>
      {children}
    </button>
  ),
  DropdownMenuSeparator: () => <div data-testid="dropdown-separator" />,
  Spinner: () => <div data-testid="spinner" />,
  TooltipAnchor: ({
    render,
    children,
  }: {
    render?: React.ReactNode;
    children?: React.ReactNode;
  }) => <>{render ?? children}</>,
}));

jest.mock('~/data-provider', () => ({
  useNotificationsQuery: (...args: unknown[]) => mockUseNotificationsQuery(...args),
  useNotificationUnreadCountQuery: (...args: unknown[]) =>
    mockUseNotificationUnreadCountQuery(...args),
  useMarkAllNotificationsReadMutation: () => ({
    mutate: mockMarkAllRead,
    isLoading: false,
  }),
  useMarkNotificationReadMutation: () => ({
    mutate: mockMarkRead,
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, string>) => {
    if (key === 'com_ui_notifications_unread_count') {
      return `Notifications (${values?.count ?? '0'} unread)`;
    }

    const labels: Record<string, string> = {
      com_ui_notifications: 'Notifications',
      com_ui_notifications_empty: 'No notifications yet.',
      com_ui_notifications_mark_all_read: 'Mark all as read',
      com_ui_notification_type_general: 'Notification',
      com_ui_notification_type_release_note: 'Release Note',
      com_ui_see_all: 'See all',
    };

    return labels[key] ?? key;
  },
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

jest.mock('../NotificationDetailModal', () => ({
  __esModule: true,
  default: ({ notification, open }: { notification: TNotification | null; open: boolean }) =>
    open ? <div data-testid="notification-modal">{notification?.titleEn}</div> : null,
}));

const createNotification = (overrides: Partial<TNotification> = {}): TNotification => ({
  id: 'notification-1',
  status: 'published',
  type: 'general',
  source: 'admin',
  delivery: 'broadcast',
  version: null,
  titleEn: 'Release 1',
  titleFr: 'Version 1',
  bodyEn: 'English release details',
  bodyFr: 'Details de version en francais',
  recipientUserId: null,
  eventKey: null,
  resourceType: null,
  resourceId: null,
  actorUserId: null,
  actionPath: null,
  publishedAt: '2026-03-27T10:00:00.000Z',
  scheduledFor: null,
  expiresAt: null,
  createdBy: null,
  updatedBy: null,
  createdAt: '2026-03-27T09:00:00.000Z',
  updatedAt: '2026-03-27T10:00:00.000Z',
  isRead: false,
  readAt: null,
  ...overrides,
});

describe('NotificationsBell', () => {
  beforeEach(() => {
    mockNavigate.mockReset();
    mockMarkAllRead.mockReset();
    mockMarkRead.mockReset();
    mockUseNotificationsQuery.mockReset();
    mockUseNotificationUnreadCountQuery.mockReset();

    mockUseNotificationsQuery.mockReturnValue({
      data: {
        notifications: [
          createNotification({
            type: 'release_note',
            version: 'v2.0.0',
          }),
          createNotification({
            id: 'notification-2',
            titleEn: 'Release 2',
            titleFr: 'Version 2',
            isRead: true,
            readAt: '2026-03-27T10:30:00.000Z',
          }),
          createNotification({
            id: 'notification-3',
            titleEn: 'Release 3',
            titleFr: 'Version 3',
          }),
        ],
        nextCursor: null,
      },
      isLoading: false,
    });
    mockUseNotificationUnreadCountQuery.mockReturnValue({
      data: {
        count: 2,
      },
    });
  });

  it('loads the latest three notifications with an unread dot', () => {
    render(
      <RecoilRoot initializeState={({ set }) => set(store.lang, 'en-US')}>
        <NotificationsBell />
      </RecoilRoot>,
    );

    expect(mockUseNotificationsQuery).toHaveBeenCalledWith(
      { limit: 3 },
      expect.objectContaining({ staleTime: 30000 }),
    );
    expect(screen.getByRole('button', { name: 'Notifications (2 unread)' })).toBeInTheDocument();
    expect(screen.getByText('Release 1')).toBeInTheDocument();
    expect(screen.getByText('Release 2')).toBeInTheDocument();
    expect(screen.getByText('Release 3')).toBeInTheDocument();
    expect(screen.getByText('Release Note')).toBeInTheDocument();
    expect(screen.getByText('v2.0.0')).toBeInTheDocument();
    expect(screen.getByText('See all')).toBeInTheDocument();
    expect(screen.getByTestId('notifications-unread-dot')).toBeInTheDocument();
  });

  it('marks all visible notifications as read with one batch action', () => {
    render(
      <RecoilRoot initializeState={({ set }) => set(store.lang, 'en-US')}>
        <NotificationsBell />
      </RecoilRoot>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Mark all as read' }));

    expect(mockMarkAllRead).toHaveBeenCalledTimes(1);
    expect(mockMarkRead).not.toHaveBeenCalled();
  });

  it('marks unread notifications as read, opens the detail modal, and navigates to the archive page', () => {
    render(
      <RecoilRoot initializeState={({ set }) => set(store.lang, 'en-US')}>
        <NotificationsBell />
      </RecoilRoot>,
    );

    fireEvent.click(screen.getByText('Release 1'));

    expect(mockMarkRead).toHaveBeenCalledWith('notification-1');
    expect(screen.getByTestId('notification-modal')).toHaveTextContent('Release 1');

    fireEvent.click(screen.getByText('See all'));

    expect(mockNavigate).toHaveBeenCalledWith('/d/notifications');
  });
});
