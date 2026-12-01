import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import type { TNotification } from 'librechat-data-provider';
import ReleaseNotesView from '../ReleaseNotesView';
import store from '~/store';

const mockFetchNextPage = jest.fn();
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

jest.mock('~/components/Chat/Messages/Content/MarkdownLite', () => ({
  __esModule: true,
  default: ({ content }: { content: string }) => <div data-testid="markdown">{content}</div>,
}));

jest.mock('~/data-provider', () => ({
  useNotificationsInfiniteQuery: (...args: unknown[]) => mockUseNotificationsInfiniteQuery(...args),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => {
    const labels: Record<string, string> = {
      com_ui_release_notes_title: 'Release notes',
      com_ui_release_notes_description:
        'Stay up to date with the latest improvements, fixes, and announcements from Nova.',
      com_ui_release_notes_empty: 'No release notes have been published yet.',
      com_ui_load_more: 'Load more',
    };

    return labels[key] ?? key;
  },
}));

const createReleaseNote = (overrides: Partial<TNotification> = {}): TNotification => ({
  id: 'release-1',
  status: 'published',
  type: 'release_note',
  source: 'admin',
  delivery: 'broadcast',
  version: 'v2.4.0',
  titleEn: 'Release 2.4.0',
  titleFr: 'Version 2.4.0',
  bodyEn: 'Whats new in this release',
  bodyFr: 'Nouveautes de cette version',
  recipientUserId: null,
  eventKey: null,
  resourceType: null,
  resourceId: null,
  actorUserId: null,
  actionPath: null,
  publishedAt: '2026-03-15T10:00:00.000Z',
  scheduledFor: null,
  expiresAt: null,
  createdBy: null,
  updatedBy: null,
  createdAt: '2026-03-15T09:00:00.000Z',
  updatedAt: '2026-03-15T10:00:00.000Z',
  isRead: false,
  readAt: null,
  ...overrides,
});

const renderWithLang = (lang: string) =>
  render(
    <RecoilRoot initializeState={({ set }) => set(store.lang, lang)}>
      <ReleaseNotesView />
    </RecoilRoot>,
  );

describe('ReleaseNotesView', () => {
  beforeEach(() => {
    mockFetchNextPage.mockReset();
    mockUseNotificationsInfiniteQuery.mockReset();
  });

  it('passes the release_note filter to the infinite query', () => {
    mockUseNotificationsInfiniteQuery.mockReturnValue({
      data: { pages: [{ notifications: [], nextCursor: null }] },
      isLoading: false,
      isFetching: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchNextPage,
    });

    renderWithLang('en-US');

    expect(mockUseNotificationsInfiniteQuery).toHaveBeenCalledWith(
      { type: 'release_note', limit: 20 },
      expect.objectContaining({ staleTime: 30000 }),
    );
  });

  it('renders title, version, and English markdown body for each release', () => {
    mockUseNotificationsInfiniteQuery.mockReturnValue({
      data: {
        pages: [
          {
            notifications: [
              createReleaseNote(),
              createReleaseNote({
                id: 'release-2',
                version: 'v2.3.1',
                titleEn: 'Release 2.3.1',
                titleFr: 'Version 2.3.1',
                bodyEn: 'Patch notes for 2.3.1',
                bodyFr: 'Notes de correctif pour 2.3.1',
                publishedAt: '2026-02-28T09:00:00.000Z',
              }),
            ],
            nextCursor: null,
          },
        ],
      },
      isLoading: false,
      isFetching: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchNextPage,
    });

    renderWithLang('en-US');

    expect(screen.getByText('Release 2.4.0')).toBeInTheDocument();
    expect(screen.getByText('Release 2.3.1')).toBeInTheDocument();
    expect(screen.getByText('v2.4.0')).toBeInTheDocument();
    expect(screen.getByText('v2.3.1')).toBeInTheDocument();
    expect(screen.getByText('Whats new in this release')).toBeInTheDocument();
    expect(screen.getByText('Patch notes for 2.3.1')).toBeInTheDocument();
  });

  it('uses the French body when the locale is fr-FR', () => {
    mockUseNotificationsInfiniteQuery.mockReturnValue({
      data: { pages: [{ notifications: [createReleaseNote()], nextCursor: null }] },
      isLoading: false,
      isFetching: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchNextPage,
    });

    renderWithLang('fr-FR');

    expect(screen.getByText('Version 2.4.0')).toBeInTheDocument();
    expect(screen.getByText('Nouveautes de cette version')).toBeInTheDocument();
  });

  it('skips entries that have no version', () => {
    mockUseNotificationsInfiniteQuery.mockReturnValue({
      data: {
        pages: [
          {
            notifications: [createReleaseNote({ id: 'release-2', version: null })],
            nextCursor: null,
          },
        ],
      },
      isLoading: false,
      isFetching: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchNextPage,
    });

    renderWithLang('en-US');

    expect(screen.queryByText('Release 2.4.0')).not.toBeInTheDocument();
    expect(screen.getByText('No release notes have been published yet.')).toBeInTheDocument();
  });

  it('renders empty state when no notifications match', () => {
    mockUseNotificationsInfiniteQuery.mockReturnValue({
      data: { pages: [{ notifications: [], nextCursor: null }] },
      isLoading: false,
      isFetching: false,
      hasNextPage: false,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchNextPage,
    });

    renderWithLang('en-US');

    expect(screen.getByText('No release notes have been published yet.')).toBeInTheDocument();
  });

  it('triggers fetchNextPage when Load more is clicked', () => {
    mockUseNotificationsInfiniteQuery.mockReturnValue({
      data: { pages: [{ notifications: [createReleaseNote()], nextCursor: 'cursor-2' }] },
      isLoading: false,
      isFetching: false,
      hasNextPage: true,
      isFetchingNextPage: false,
      fetchNextPage: mockFetchNextPage,
    });

    renderWithLang('en-US');

    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(mockFetchNextPage).toHaveBeenCalled();
  });
});
