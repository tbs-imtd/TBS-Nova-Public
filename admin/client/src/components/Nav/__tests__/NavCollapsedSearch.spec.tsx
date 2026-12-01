import React from 'react';
import userEvent from '@testing-library/user-event';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { RecoilRoot } from 'recoil';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Nav from '../Nav';
import store from '~/store';

const mockUseNavigate = jest.fn();
let mockSidebarCollapsedValue = true;
let mockIsSmallScreen = false;
let mockIsCompactHeight = false;

jest.mock('@librechat/client', () => {
  const actual = jest.requireActual('@librechat/client');
  return {
    ...actual,
    useMediaQuery: jest.fn((query: string) =>
      query.includes('max-width') ? mockIsSmallScreen : mockIsCompactHeight,
    ),
    Skeleton: ({ className }: { className?: string }) => (
      <div data-testid="skeleton" className={className} />
    ),
    TooltipAnchor: ({
      render,
      children,
    }: {
      render?: React.ReactNode;
      children?: React.ReactNode;
    }) => render ?? children ?? null,
  };
});

jest.mock('react-router-dom', () => {
  const actual = jest.requireActual('react-router-dom');
  return {
    ...actual,
    useNavigate: () => mockUseNavigate,
  };
});

jest.mock('~/components/Conversations', () => ({
  Conversations: ({ isCompactHeight = false }: { isCompactHeight?: boolean }) => (
    <div data-compact-height={String(isCompactHeight)} data-testid="conversations" />
  ),
}));

jest.mock('../AccountSettings', () => ({
  __esModule: true,
  default: ({ isCompactHeight = false }: { isCompactHeight?: boolean }) => (
    <div data-compact-height={String(isCompactHeight)} data-testid="account-settings" />
  ),
}));

jest.mock('../Favorites/FavoritesList', () => ({
  __esModule: true,
  default: ({ isCompactHeight = false }: { isCompactHeight?: boolean }) => (
    <div data-compact-height={String(isCompactHeight)} data-testid="favorites-list" />
  ),
}));

jest.mock('~/data-provider', () => ({
  useConversationsInfiniteQuery: () => ({
    data: { pages: [{ conversations: [], nextCursor: null }] },
    fetchNextPage: jest.fn(),
    isFetchingNextPage: false,
    isLoading: false,
    isFetching: false,
    refetch: jest.fn(),
  }),
  useTitleGeneration: jest.fn(),
}));

jest.mock('~/hooks/Messages/useAvatar', () => ({
  __esModule: true,
  default: () => '',
}));

jest.mock('~/hooks', () => {
  const mockSetIsCollapsed = jest.fn();
  const mockSetNewUser = jest.fn();
  const mockSetChatsExpanded = jest.fn();
  const mockUseLocalStorage = jest.fn((key: string, defaultValue: any) => {
    if (key === 'sidebarCollapsed') {
      return [mockSidebarCollapsedValue, mockSetIsCollapsed];
    }
    if (key === 'newUser') {
      return [false, mockSetNewUser];
    }
    if (key === 'chatsExpanded') {
      return [true, mockSetChatsExpanded];
    }
    return [defaultValue, jest.fn()];
  });

  return {
    useLocalize: () => (key: string) => (key === 'com_nav_search_placeholder' ? 'Search' : key),
    useHasAccess: () => false,
    useAuthContext: () => ({
      isAuthenticated: true,
      user: { name: 'Test User', username: 'test', email: 'test@example.com' },
    }),
    useLocalStorage: mockUseLocalStorage,
    useNavScrolling: () => ({ containerRef: { current: null }, moveToTop: jest.fn() }),
    useNewConvo: () => ({ newConversation: jest.fn() }),
    useLogoPaths: () => ({ logoNavy: '/logo-navy.png', logoWhite: '/logo-white.png' }),
    __mockSetIsCollapsed: mockSetIsCollapsed,
  };
});

const { __mockSetIsCollapsed } = jest.requireMock('~/hooks') as {
  __mockSetIsCollapsed: jest.Mock;
};

const renderNav = (route = '/') => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <RecoilRoot
        initializeState={({ set }) =>
          set(store.search, {
            enabled: true,
            query: '',
            debouncedQuery: '',
            isSearching: false,
            isTyping: false,
          })
        }
      >
        <MemoryRouter initialEntries={[route]}>
          <Nav navVisible={true} setNavVisible={jest.fn()} />
        </MemoryRouter>
      </RecoilRoot>
    </QueryClientProvider>,
  );
};

describe('Nav collapsed search behavior', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockSidebarCollapsedValue = true;
    mockIsSmallScreen = false;
    mockIsCompactHeight = false;
    __mockSetIsCollapsed.mockClear();
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('expands the sidebar and focuses search input from collapsed mode', async () => {
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
    const focusSpy = jest.spyOn(HTMLElement.prototype, 'focus');
    const searchInput = document.createElement('input');
    searchInput.setAttribute('aria-label', 'Search');
    document.body.appendChild(searchInput);

    renderNav();

    await user.click(screen.getByTestId('collapsed-search-button'));

    expect(__mockSetIsCollapsed).toHaveBeenCalledWith(false);

    act(() => {
      jest.advanceTimersByTime(350);
    });

    expect(focusSpy).toHaveBeenCalled();
    expect(focusSpy.mock.instances).toContain(searchInput);
    document.body.removeChild(searchInput);
    focusSpy.mockRestore();
  });

  it('keeps sidebar search collapsed by default on non-chat routes', () => {
    mockSidebarCollapsedValue = false;

    renderNav('/agents');

    expect(screen.getByTestId('sidebar-search-toggle')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Search')).not.toBeInTheDocument();
  });

  it('keeps sidebar search collapsed by default on chat routes', () => {
    mockSidebarCollapsedValue = false;

    renderNav('/c/new');

    expect(screen.getByTestId('sidebar-search-toggle')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Search')).not.toBeInTheDocument();
  });

  it('lets the user dismiss the expanded search input', async () => {
    mockSidebarCollapsedValue = false;
    const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });

    renderNav('/agents');

    await user.click(screen.getByTestId('sidebar-search-toggle'));

    expect(screen.getByPlaceholderText('Search')).toBeInTheDocument();

    await user.click(screen.getByTestId('sidebar-search-toggle'));

    expect(screen.queryByPlaceholderText('Search')).not.toBeInTheDocument();
  });

  it('applies compact height mode to expanded desktop sidebar only', () => {
    mockSidebarCollapsedValue = false;
    mockIsCompactHeight = true;

    renderNav('/c/new');

    expect(document.getElementById('chat-history-nav')).toHaveClass('nav-compact-height');
    expect(screen.getByTestId('conversations')).toHaveAttribute('data-compact-height', 'true');
    expect(screen.getByTestId('favorites-list')).toHaveAttribute('data-compact-height', 'true');
    expect(screen.getByTestId('account-settings')).toHaveAttribute('data-compact-height', 'true');
  });

  it('does not apply compact height mode to the collapsed desktop sidebar', () => {
    mockSidebarCollapsedValue = true;
    mockIsCompactHeight = true;

    renderNav('/c/new');

    expect(document.getElementById('chat-history-nav')).not.toHaveClass('nav-compact-height');
    expect(screen.queryByTestId('account-settings')).not.toBeInTheDocument();
  });
});
