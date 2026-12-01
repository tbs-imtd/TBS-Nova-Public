import React from 'react';
import { render, screen } from '@testing-library/react';
import BookmarkMenu from '../BookmarkMenu';

const mockMutate = jest.fn();
const mockUpdateConvoTags = jest.fn();
let mockConversation = {
  conversationId: 'convo-1',
  tags: ['Research'],
};

jest.mock('recoil', () => ({
  useRecoilValue: () => mockConversation,
}));

jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    getQueryData: () => [],
  }),
}));

jest.mock('@ariakit/react', () => {
  const mockReact = jest.requireActual('react');
  return {
    MenuButton: mockReact.forwardRef(
      (
        props: React.ButtonHTMLAttributes<HTMLButtonElement>,
        ref: React.ForwardedRef<HTMLButtonElement>,
      ) => mockReact.createElement('button', { ...props, ref }),
    ),
  };
});

jest.mock('@librechat/client', () => {
  const mockReact = jest.requireActual('react');
  return {
    DropdownPopup: ({ trigger }: { trigger: React.ReactNode }) =>
      mockReact.createElement(mockReact.Fragment, null, trigger),
    TooltipAnchor: ({ description, render }: { description: string; render: React.ReactNode }) =>
      mockReact.createElement(
        'div',
        { 'data-testid': 'category-tooltip', 'data-description': description },
        render,
      ),
    Spinner: () => mockReact.createElement('span', null, 'Loading'),
    useToastContext: () => ({ showToast: jest.fn() }),
  };
});

jest.mock('~/data-provider', () => ({
  useConversationTagsQuery: () => ({ data: [] }),
  useTagConversationMutation: () => ({
    isLoading: false,
    mutate: mockMutate,
  }),
}));

jest.mock('~/Providers/BookmarkContext', () => {
  const mockReact = jest.requireActual('react');
  return {
    BookmarkContext: mockReact.createContext({ bookmarks: [] }),
  };
});

jest.mock('~/components/Bookmarks', () => ({
  BookmarkEditDialog: () => null,
}));

jest.mock('~/hooks/useChatCategoryColors', () => ({
  __esModule: true,
  default: () => ({ getColor: () => '#a855f7' }),
}));

jest.mock('~/hooks', () => ({
  useBookmarkSuccess: () => mockUpdateConvoTags,
  useLocalize: () => (key: string) => {
    const translations = {
      com_ui_bookmarks_add: 'Set chat category',
      com_ui_bookmarks_update_error: 'Unable to update category',
      com_ui_bookmarks_new: 'New category',
      com_ui_category: 'Category',
      com_ui_error: 'Error',
      com_ui_loading: 'Loading',
      com_ui_no_category: 'No category',
    };
    return translations[key] ?? key;
  },
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    conversationByIndex: () => 'conversation-by-index',
  },
}));

describe('BookmarkMenu active-chat category trigger', () => {
  beforeEach(() => {
    mockMutate.mockClear();
    mockUpdateConvoTags.mockClear();
    mockConversation = {
      conversationId: 'convo-1',
      tags: ['Research'],
    };
  });

  it('shows the active category name and color', () => {
    render(<BookmarkMenu />);

    expect(screen.getByRole('button', { name: 'Category: Research' })).toHaveTextContent(
      'Research',
    );
    expect(screen.getByText('Research')).toHaveClass('truncate');
    expect(screen.getByTestId('active-chat-category-color')).toHaveStyle({
      backgroundColor: '#a855f7',
    });
    expect(screen.getByTestId('category-tooltip')).toHaveAttribute(
      'data-description',
      'Category: Research',
    );
  });

  it('stays hidden when the active chat has no category', () => {
    mockConversation = {
      conversationId: 'convo-1',
      tags: [],
    };

    render(<BookmarkMenu />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('stays hidden until a saved conversation is active', () => {
    mockConversation = {
      conversationId: 'new',
      tags: [],
    };

    render(<BookmarkMenu />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
