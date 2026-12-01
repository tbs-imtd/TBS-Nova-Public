import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { TNotification } from 'librechat-data-provider';
import AdminCenterNotifications from '../AdminCenterNotifications';

const loadingLabel = 'Loading';
const mockShowToast = jest.fn();
const mockCreateNotification = jest.fn();
const mockUpdateNotification = jest.fn();
const mockPublishNotification = jest.fn();
const mockArchiveNotification = jest.fn();
const mockUseGetAdminNotificationsQuery = jest.fn();
const mockUseNotificationCapabilitiesQuery = jest.fn();
const mockRetryCapabilities = jest.fn();

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  children: React.ReactNode;
  variant?: string;
};

type InputProps = React.InputHTMLAttributes<HTMLInputElement>;
type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>;
type LabelProps = React.LabelHTMLAttributes<HTMLLabelElement> & {
  children: React.ReactNode;
};

jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: ButtonProps) => <button {...props}>{children}</button>,
  Input: (props: InputProps) => <input {...props} />,
  Label: ({ children, ...props }: LabelProps) => <label {...props}>{children}</label>,
  Spinner: () => <span>{loadingLabel}</span>,
  Textarea: (props: TextareaProps) => <textarea {...props} />,
  useToastContext: () => ({
    showToast: mockShowToast,
  }),
}));

jest.mock('~/data-provider', () => ({
  useNotificationCapabilitiesQuery: () => mockUseNotificationCapabilitiesQuery(),
  useDeleteNotificationMediaMutation: () => ({ mutateAsync: jest.fn() }),
  useGetAdminNotificationsQuery: (...args: unknown[]) => mockUseGetAdminNotificationsQuery(...args),
  useAdminCreateNotificationMutation: () => ({
    mutateAsync: mockCreateNotification,
    isLoading: false,
  }),
  useAdminUpdateNotificationMutation: () => ({
    mutateAsync: mockUpdateNotification,
    isLoading: false,
  }),
  useAdminPublishNotificationMutation: () => ({
    mutateAsync: mockPublishNotification,
    isLoading: false,
  }),
  useAdminArchiveNotificationMutation: () => ({
    mutateAsync: mockArchiveNotification,
    isLoading: false,
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => {
    const labels: Record<string, string> = {
      com_ui_notification_media_title: 'Release media',
      com_ui_notification_media_checking: 'Checking release media tools…',
      com_ui_notification_media_unavailable:
        'Release media tools are unavailable. Check that Nova is running and up to date, then try again.',
      com_ui_retry: 'Retry',
      com_ui_admin_notifications: 'Notifications',
      com_ui_admin_notifications_description:
        'Create and manage in-app notifications shown to all signed-in users.',
      com_ui_admin_notifications_create_title: 'Create notification',
      com_ui_admin_notifications_edit_title: 'Edit notification',
      com_ui_admin_notifications_markdown_supported: 'Markdown supported for notification content.',
      com_ui_admin_notifications_type: 'Type',
      com_ui_admin_notifications_type_filter: 'Filter by type',
      com_ui_admin_notifications_type_all: 'All types',
      com_ui_admin_notifications_version: 'Version',
      com_ui_admin_notifications_version_placeholder: 'e.g. v1.6.0',
      com_ui_admin_notifications_version_help:
        'Add a version such as v1.6.0. Required before publishing.',
      com_ui_admin_notifications_version_required:
        'Add a version before publishing this release note.',
      com_ui_admin_notifications_title_en: 'Title (English)',
      com_ui_admin_notifications_title_fr: 'Title (French)',
      com_ui_admin_notifications_body_en: 'Description (English)',
      com_ui_admin_notifications_body_fr: 'Description (French)',
      com_ui_admin_notifications_expires_at: 'Expires at',
      com_ui_admin_notifications_scheduled_for: 'Scheduled for',
      com_ui_admin_notifications_scheduled_help:
        'Optional. If set, the notification stays hidden from users until this date and time.',
      com_ui_save_draft: 'Save draft',
      com_ui_publish_now: 'Publish now',
      com_ui_clear: 'Clear',
      com_ui_archive: 'Archive',
      com_ui_search: 'Search',
      com_ui_admin_notifications_search_placeholder: 'Search titles and descriptions',
      com_ui_admin_notifications_status_filter: 'Status',
      com_ui_admin_notifications_status_all: 'All statuses',
      com_ui_notification_type_general: 'Notification',
      com_ui_notification_type_release_note: 'Release Note',
      com_ui_notification_status_draft: 'Draft',
      com_ui_notification_status_published: 'Published',
      com_ui_notification_status_archived: 'Archived',
      com_ui_admin_notifications_saved: 'Notification draft saved.',
      com_ui_admin_notifications_save_error: 'Failed to save notification draft.',
      com_ui_admin_notifications_published_success: 'Notification published.',
      com_ui_admin_notifications_publish_error: 'Failed to publish notification.',
      com_ui_admin_notifications_archive_confirm: 'Archive this notification?',
      com_ui_admin_notifications_archived_success: 'Notification archived.',
      com_ui_admin_notifications_archive_error: 'Failed to archive notification.',
      com_ui_admin_notifications_empty: 'No notifications match the current filters.',
      com_ui_admin_notifications_untitled: 'Untitled',
      com_ui_admin_notifications_published_at: 'Published',
      com_ui_admin_notifications_not_published: 'Not published',
      com_ui_admin_notifications_no_expiry: 'No expiry',
    };

    return labels[key] ?? key;
  },
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
}));

const createNotification = (overrides: Partial<TNotification> = {}): TNotification => ({
  id: 'notification-1',
  status: 'draft',
  type: 'release_note',
  source: 'admin',
  delivery: 'broadcast',
  version: 'v1.0.0',
  titleEn: 'Release draft',
  titleFr: 'Brouillon de version',
  bodyEn: 'English release details',
  bodyFr: 'Details de version en francais',
  recipientUserId: null,
  eventKey: null,
  resourceType: null,
  resourceId: null,
  actorUserId: null,
  actionPath: null,
  publishedAt: null,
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

describe('AdminCenterNotifications', () => {
  beforeEach(() => {
    mockUseNotificationCapabilitiesQuery.mockReset();
    mockRetryCapabilities.mockReset();
    mockUseNotificationCapabilitiesQuery.mockReturnValue({
      isSuccess: false,
      isLoading: false,
      isError: false,
      isFetching: false,
      refetch: mockRetryCapabilities,
    });
    mockShowToast.mockReset();
    mockCreateNotification.mockReset();
    mockUpdateNotification.mockReset();
    mockPublishNotification.mockReset();
    mockArchiveNotification.mockReset();
    mockUseGetAdminNotificationsQuery.mockReset();
    mockUseGetAdminNotificationsQuery.mockReturnValue({
      data: {
        notifications: [],
        nextCursor: null,
      },
      isLoading: false,
    });
    jest.spyOn(window, 'confirm').mockReturnValue(true);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('explains unavailable release media tools and lets the author retry the compatibility check', () => {
    mockUseNotificationCapabilitiesQuery.mockReturnValue({
      isSuccess: false,
      isLoading: false,
      isError: true,
      isFetching: false,
      refetch: mockRetryCapabilities,
    });
    render(<AdminCenterNotifications />);
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'release_note' } });
    expect(screen.getByRole('heading', { name: 'Release media' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Release media tools are unavailable. Check that Nova is running and up to date, then try again.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(mockRetryCapabilities).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('announces the compatibility check while release media support is loading', () => {
    mockUseNotificationCapabilitiesQuery.mockReturnValue({
      isSuccess: false,
      isLoading: true,
      isError: false,
      isFetching: true,
      refetch: mockRetryCapabilities,
    });
    render(<AdminCenterNotifications />);
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'release_note' } });
    expect(screen.getByRole('status')).toHaveTextContent('Checking release media tools…');
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });

  it('creates a release-note draft from the admin form', async () => {
    const createdNotification = createNotification({
      titleEn: 'Release 1',
      titleFr: 'Version 1',
      bodyEn: 'English body',
      bodyFr: 'French body',
      version: 'v2.0.0',
    });

    mockCreateNotification.mockResolvedValue(createdNotification);

    render(<AdminCenterNotifications />);

    fireEvent.change(screen.getByLabelText('Type'), {
      target: { value: 'release_note' },
    });
    expect(screen.getByLabelText('Version')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Version'), {
      target: { value: 'v2.0.0' },
    });
    fireEvent.change(screen.getByLabelText('Title (English)'), {
      target: { value: 'Release 1' },
    });
    fireEvent.change(screen.getByLabelText('Title (French)'), {
      target: { value: 'Version 1' },
    });
    fireEvent.change(screen.getByLabelText('Description (English)'), {
      target: { value: 'English body' },
    });
    fireEvent.change(screen.getByLabelText('Description (French)'), {
      target: { value: 'French body' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => {
      expect(mockCreateNotification).toHaveBeenCalledWith({
        autoShow: false,
        media: [],
        type: 'release_note',
        version: 'v2.0.0',
        titleEn: 'Release 1',
        titleFr: 'Version 1',
        bodyEn: 'English body',
        bodyFr: 'French body',
        scheduledFor: null,
        expiresAt: null,
      });
    });

    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Notification draft saved.' }),
    );
  });

  it('clears the version when switching a release note back to a general notification', async () => {
    const existingNotification = createNotification();

    mockUseGetAdminNotificationsQuery.mockReturnValue({
      data: {
        notifications: [existingNotification],
        nextCursor: null,
      },
      isLoading: false,
    });
    mockUpdateNotification.mockResolvedValue(existingNotification);

    render(<AdminCenterNotifications />);

    fireEvent.click(screen.getByText('Release draft'));
    expect(screen.getByDisplayValue('v1.0.0')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Type'), {
      target: { value: 'general' },
    });
    expect(screen.queryByLabelText('Version')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => {
      expect(mockUpdateNotification).toHaveBeenCalledWith({
        id: 'notification-1',
        autoShow: false,
        media: [],
        type: 'general',
        version: null,
        titleEn: 'Release draft',
        titleFr: 'Brouillon de version',
        bodyEn: 'English release details',
        bodyFr: 'Details de version en francais',
        scheduledFor: null,
        expiresAt: null,
      });
    });
  });

  it('updates and publishes an existing release note', async () => {
    const existingNotification = createNotification();

    mockUseGetAdminNotificationsQuery.mockReturnValue({
      data: {
        notifications: [existingNotification],
        nextCursor: null,
      },
      isLoading: false,
    });
    mockUpdateNotification.mockResolvedValue(existingNotification);
    mockPublishNotification.mockResolvedValue({
      notification: createNotification({
        status: 'published',
        publishedAt: '2026-03-27T10:30:00.000Z',
      }),
    });

    render(<AdminCenterNotifications />);

    fireEvent.click(screen.getByText('Release draft'));
    fireEvent.click(screen.getByRole('button', { name: 'Publish now' }));

    await waitFor(() => {
      expect(mockUpdateNotification).toHaveBeenCalledWith({
        id: 'notification-1',
        autoShow: false,
        media: [],
        type: 'release_note',
        version: 'v1.0.0',
        titleEn: 'Release draft',
        titleFr: 'Brouillon de version',
        bodyEn: 'English release details',
        bodyFr: 'Details de version en francais',
        scheduledFor: null,
        expiresAt: null,
      });
    });

    expect(mockPublishNotification).toHaveBeenCalledWith('notification-1');
    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Notification published.' }),
    );
  });

  it('passes the scheduledFor value through to the create mutation', async () => {
    const createdNotification = createNotification({
      titleEn: 'Future broadcast',
      titleFr: 'Diffusion future',
      bodyEn: 'En body',
      bodyFr: 'Corps fr',
      type: 'general',
      version: null,
    });

    mockCreateNotification.mockResolvedValue(createdNotification);

    render(<AdminCenterNotifications />);

    fireEvent.change(screen.getByLabelText('Title (English)'), {
      target: { value: 'Future broadcast' },
    });
    fireEvent.change(screen.getByLabelText('Title (French)'), {
      target: { value: 'Diffusion future' },
    });
    fireEvent.change(screen.getByLabelText('Description (English)'), {
      target: { value: 'En body' },
    });
    fireEvent.change(screen.getByLabelText('Description (French)'), {
      target: { value: 'Corps fr' },
    });
    fireEvent.change(screen.getByLabelText('Scheduled for'), {
      target: { value: '2099-01-01T12:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save draft' }));

    await waitFor(() => {
      expect(mockCreateNotification).toHaveBeenCalledTimes(1);
    });

    const payload = mockCreateNotification.mock.calls[0][0];
    expect(payload.scheduledFor).not.toBeNull();
    expect(new Date(payload.scheduledFor as string).toISOString()).toBe(
      new Date('2099-01-01T12:00').toISOString(),
    );
    expect(payload.expiresAt).toBeNull();
  });

  it('archives the selected notification', async () => {
    const existingNotification = createNotification();

    mockUseGetAdminNotificationsQuery.mockReturnValue({
      data: {
        notifications: [existingNotification],
        nextCursor: null,
      },
      isLoading: false,
    });
    mockArchiveNotification.mockResolvedValue({
      notification: createNotification({
        status: 'archived',
      }),
    });

    render(<AdminCenterNotifications />);

    fireEvent.click(screen.getByText('Release draft'));
    fireEvent.click(screen.getByRole('button', { name: 'Archive' }));

    await waitFor(() => {
      expect(mockArchiveNotification).toHaveBeenCalledWith('notification-1');
    });

    expect(mockShowToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Notification archived.' }),
    );
  });
});
