import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import type { TNotification } from 'librechat-data-provider';
import NotificationsView from '../NotificationsView';
import store from '~/store';

const mockFetchNextPage = jest.fn();
const mockMarkRead = jest.fn();
const mockUseNotificationsInfiniteQuery = jest.fn();

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  children: React.ReactNode;
};

jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: ButtonProps) => <button {...props}>{children}</button>,
  Spinner: () => <div data-testid="spinner" />,
}));

jest.mock('~/components/ui', () => ({
  DashboardHeader: ({ title }: { title: string }) => <div>{title}</div>,
}));

jest.mock('~/data-provider', () => ({
  useNotificationsInfiniteQuery: (...args: unknown[]) => mockUseNotificationsInfiniteQuery(...args),
  useMarkNotificationReadMutation: () => ({
    mutate: mockMarkRead,
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => {
    const labels: Record<string, string> = {
      com_ui_notifications: 'Notifications',
      com_ui_notifications_filter_all: 'All',
      com_ui_notifications_filter_release_notes: 'Release Notes',
      com_ui_notifications_filter_notifications: 'Notifications Only',
      com_ui_notifications_latest: 'Latest updates',
      com_ui_notifications_page_description:
        'Review recent product updates, release notes, and important announcements.',
      com_ui_notifications_empty: 'No notifications yet.',
      com_ui_notification_type_general: 'Notification',
      com_ui_notification_type_release_note: 'Release Note',
      com_ui_load_more: 'Load more',
    };

    return labels[key] ?? key;
  },
}));

jest.mock('../NotificationDetailModal', () => ({
  __esModule: true,
  default: ({ notification, open }: { notification: TNotification | null; open: boolean }) =>
    open ? <div data-testid="notification-modal">{notification?.titleEn}</div> : null,
}));

const createNotification = (overrides: Partial<TNotification> = {}): TNotification => ({
  id: 'notification-1',
  status: 'published',
  type: 'release_note',
  source: 'admin',
  delivery: 'broadcast',
  version: 'v1.5.0',
  titleEn: 'Release notes',
  titleFr: 'Notes de version',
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

describe('NotificationsView', () => {
  beforeEach(() => {
    mockFetchNextPage.mockReset();
    mockMarkRead.mockReset();
    mockUseNotificationsInfiniteQuery.mockReset();
    mockUseNotificationsInfiniteQuery.mockReturnValue({
      data: {
        pages: [
          {
            notifications: [
              createNotification(),
              createNotification({
                id: 'notification-2',
                type: 'general',
                version: null,
                titleEn: 'Older update',
                titleFr: 'Mise a jour plus ancienne',
                isRead: true,
                readAt: '2026-03-27T10:05:00.000Z',
              }),
            ],
            nextCursor: 'cursor-2',
          },
        ],
      },
      isLoading: false,
      hasNextPage: true,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchNextPage,
    });
  });

  it('opens a notification, marks unread items as read, and loads more results', () => {
    render(
      <RecoilRoot initializeState={({ set }) => set(store.lang, 'en-US')}>
        <NotificationsView />
      </RecoilRoot>,
    );

    expect(screen.getByText('Latest updates')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Release Notes' })).toBeInTheDocument();
    expect(screen.getByText('Release Note')).toBeInTheDocument();
    expect(screen.getByText('v1.5.0')).toBeInTheDocument();

    fireEvent.click(screen.getByText('Release notes'));

    expect(mockMarkRead).toHaveBeenCalledWith('notification-1');
    expect(screen.getByTestId('notification-modal')).toHaveTextContent('Release notes');

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));

    expect(mockFetchNextPage).toHaveBeenCalled();
  });

  it('requests release-note filtered results when the filter tab changes', () => {
    render(
      <RecoilRoot initializeState={({ set }) => set(store.lang, 'en-US')}>
        <NotificationsView />
      </RecoilRoot>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Release Notes' }));

    expect(mockUseNotificationsInfiniteQuery).toHaveBeenLastCalledWith(
      { limit: 20, type: 'release_note' },
      expect.objectContaining({ staleTime: 30000 }),
    );
  });
});
