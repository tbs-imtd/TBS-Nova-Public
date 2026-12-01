import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter } from 'react-router-dom';
import { RecoilRoot } from 'recoil';
import { ClassificationMode, DataClassification, EModelEndpoint } from 'librechat-data-provider';
import Conversations from '../Conversations';

const mockNavigateToConvo = jest.fn();

jest.mock('lodash/throttle', () => (fn) => fn);

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    allConversationsSelector: 'allConversationsSelector',
    search: 'search',
  },
}));

jest.mock('recoil', () => {
  const actual = jest.requireActual('recoil');

  return {
    ...actual,
    useRecoilValue: jest.fn((key) => {
      if (key === 'allConversationsSelector') {
        return [];
      }

      if (key === 'search') {
        return { query: '' };
      }

      return undefined;
    }),
  };
});

jest.mock('@librechat/client', () => {
  const mockReact = jest.requireActual('react');

  return {
    Spinner: ({ className }) =>
      mockReact.createElement('div', { className, 'data-testid': 'spinner' }),
    TooltipAnchor: ({ render }) => mockReact.createElement(mockReact.Fragment, null, render),
    useToastContext: () => ({ showToast: jest.fn() }),
    useMediaQuery: () => false,
  };
});

jest.mock('~/hooks', () => ({
  useFavorites: () => ({ favorites: [], isLoading: false }),
  useHasAccess: () => false,
  useLocalize: () => (key, params) => {
    const translations = {
      com_ui_chats: 'Chats',
      com_ui_chat_history: 'Chat history',
      com_a11y_chats_date_section: `Chats from ${params?.date ?? ''}`,
      com_ui_date_today: 'Today',
      com_ui_loading: 'Loading',
      com_ui_classification_label: 'Classification',
      com_ui_classification_unclassified: 'Unclassified',
      com_ui_classification_protected_b: 'Protected B',
      com_ui_conversation_label: `Conversation ${params?.title ?? ''}`,
      com_ui_untitled: 'Untitled',
      com_ui_generating: 'Generating',
      com_ui_category: 'Category',
    };

    return translations[key] ?? key;
  },
  useNavigateToConvo: () => ({ navigateToConvo: mockNavigateToConvo }),
  useShiftKey: () => false,
}));

jest.mock('~/data-provider', () => ({
  useActiveJobs: () => ({ data: { activeJobIds: [] } }),
  useUpdateConversationMutation: () => ({
    mutateAsync: jest.fn(),
  }),
}));

jest.mock('~/hooks/useChatCategoryColors', () => ({
  __esModule: true,
  default: () => ({ getColor: () => '#14b8a6' }),
}));

jest.mock('~/components/Nav/Favorites/FavoritesList', () => () => null);

jest.mock('../ConvoOptions', () => {
  const mockReact = jest.requireActual('react');

  return {
    ConvoOptions: () => mockReact.createElement('div', { 'data-testid': 'convo-options' }),
  };
});

jest.mock('react-virtualized', () => {
  const mockReact = jest.requireActual('react');

  class CellMeasurerCache {
    clearAll() {}

    getHeight() {
      return 36;
    }
  }

  const CellMeasurer = ({ children }) => children({ registerChild: () => undefined });

  const AutoSizer = ({ children }) => children({ width: 320, height: 640 });

  const List = mockReact.forwardRef(({ rowCount, rowRenderer, onRowsRendered }, ref) => {
    mockReact.useImperativeHandle(ref, () => ({
      recomputeRowHeights: jest.fn(),
    }));

    mockReact.useEffect(() => {
      onRowsRendered?.({ stopIndex: rowCount - 1 });
    }, [onRowsRendered, rowCount]);

    return mockReact.createElement(
      'div',
      { 'data-testid': 'virtualized-list' },
      Array.from({ length: rowCount }, (_, index) =>
        rowRenderer({
          index,
          key: `row-${index}`,
          parent: {},
          style: {},
        }),
      ),
    );
  });

  return {
    AutoSizer,
    CellMeasurer,
    CellMeasurerCache,
    List,
  };
});

const baseConversation = {
  conversationId: 'convo-1',
  endpoint: null,
  title: 'Budget planning',
  createdAt: '2026-04-15T12:00:00.000Z',
  updatedAt: '2026-04-15T12:00:00.000Z',
  classification: DataClassification.unclassified,
  dataClassification: DataClassification.unclassified,
  classificationMode: ClassificationMode.unclassified,
  tags: [],
};

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <RecoilRoot>
        <BrowserRouter>{ui}</BrowserRouter>
      </RecoilRoot>
    </QueryClientProvider>,
  );
}

describe('Conversations memoized rows', () => {
  beforeEach(() => {
    mockNavigateToConvo.mockClear();
  });

  it('rerenders the classification icon when a conversation classification changes', () => {
    const { rerender } = renderWithProviders(
      <Conversations
        conversations={[baseConversation]}
        moveToTop={jest.fn()}
        toggleNav={jest.fn()}
        containerRef={React.createRef()}
        loadMoreConversations={jest.fn()}
        isLoading={false}
        isSearchLoading={false}
        isChatsExpanded={true}
        setIsChatsExpanded={jest.fn()}
      />,
    );

    expect(screen.getByTestId('conversation-classification-icon')).toHaveAttribute(
      'data-classification',
      'unclassified',
    );

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <RecoilRoot>
          <BrowserRouter>
            <Conversations
              conversations={[
                {
                  ...baseConversation,
                  classification: DataClassification.protected_b,
                  dataClassification: DataClassification.protected_b,
                  classificationMode: ClassificationMode.protected_b,
                },
              ]}
              moveToTop={jest.fn()}
              toggleNav={jest.fn()}
              containerRef={React.createRef()}
              loadMoreConversations={jest.fn()}
              isLoading={false}
              isSearchLoading={false}
              isChatsExpanded={true}
              setIsChatsExpanded={jest.fn()}
            />
          </BrowserRouter>
        </RecoilRoot>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId('conversation-classification-icon')).toHaveAttribute(
      'data-classification',
      'protected_b',
    );
  });

  it('navigates with the updated conversation target after navigation fields change', async () => {
    const user = userEvent.setup();
    const { rerender } = renderWithProviders(
      <Conversations
        conversations={[
          {
            ...baseConversation,
            endpoint: EModelEndpoint.agents,
            agent_id: 'agent-1',
            model: '',
            spec: null,
          },
        ]}
        moveToTop={jest.fn()}
        toggleNav={jest.fn()}
        containerRef={React.createRef()}
        loadMoreConversations={jest.fn()}
        isLoading={false}
        isSearchLoading={false}
        isChatsExpanded={true}
        setIsChatsExpanded={jest.fn()}
      />,
    );

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <RecoilRoot>
          <BrowserRouter>
            <Conversations
              conversations={[
                {
                  ...baseConversation,
                  endpoint: EModelEndpoint.agents,
                  agent_id: 'agent-2',
                  model: '',
                  spec: null,
                },
              ]}
              moveToTop={jest.fn()}
              toggleNav={jest.fn()}
              containerRef={React.createRef()}
              loadMoreConversations={jest.fn()}
              isLoading={false}
              isSearchLoading={false}
              isChatsExpanded={true}
              setIsChatsExpanded={jest.fn()}
            />
          </BrowserRouter>
        </RecoilRoot>
      </QueryClientProvider>,
    );

    await user.click(screen.getByTestId('convo-item'));

    expect(mockNavigateToConvo).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: 'convo-1',
        endpoint: EModelEndpoint.agents,
        agent_id: 'agent-2',
      }),
      expect.any(Object),
    );
  });

  it('rerenders the category indicator when the conversation category changes', () => {
    const queryClient = new QueryClient();
    const { rerender } = render(
      <QueryClientProvider client={queryClient}>
        <RecoilRoot>
          <BrowserRouter>
            <Conversations
              conversations={[baseConversation]}
              moveToTop={jest.fn()}
              toggleNav={jest.fn()}
              containerRef={React.createRef()}
              loadMoreConversations={jest.fn()}
              isLoading={false}
              isSearchLoading={false}
              isChatsExpanded={true}
              setIsChatsExpanded={jest.fn()}
            />
          </BrowserRouter>
        </RecoilRoot>
      </QueryClientProvider>,
    );

    expect(screen.queryByTestId('conversation-category-indicator')).not.toBeInTheDocument();

    rerender(
      <QueryClientProvider client={queryClient}>
        <RecoilRoot>
          <BrowserRouter>
            <Conversations
              conversations={[{ ...baseConversation, tags: ['Research'] }]}
              moveToTop={jest.fn()}
              toggleNav={jest.fn()}
              containerRef={React.createRef()}
              loadMoreConversations={jest.fn()}
              isLoading={false}
              isSearchLoading={false}
              isChatsExpanded={true}
              setIsChatsExpanded={jest.fn()}
            />
          </BrowserRouter>
        </RecoilRoot>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId('conversation-category-indicator')).toHaveStyle({
      backgroundColor: '#14b8a6',
    });
  });
});
