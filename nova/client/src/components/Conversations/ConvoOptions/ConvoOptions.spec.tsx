import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import type { TConversation } from 'librechat-data-provider';
import ConvoOptions from './ConvoOptions';

jest.mock('@ariakit/react', () => {
  const mockReact = jest.requireActual<typeof import('react')>('react');

  return {
    MenuButton: mockReact.forwardRef<
      HTMLButtonElement,
      React.ButtonHTMLAttributes<HTMLButtonElement>
    >((props, ref) => mockReact.createElement('button', { ...props, ref })),
  };
});

jest.mock('@librechat/client', () => {
  const mockReact = jest.requireActual<typeof import('react')>('react');

  return {
    DropdownPopup: ({
      trigger,
      items,
    }: {
      trigger: React.ReactNode;
      items: Array<{ label: string; onClick?: () => void; show?: boolean }>;
    }) =>
      mockReact.createElement(
        mockReact.Fragment,
        null,
        trigger,
        items
          .filter((item) => item.show !== false)
          .map((item) =>
            mockReact.createElement('button', { key: item.label, onClick: item.onClick }, item.label),
          ),
      ),
    Spinner: ({ className }: { className?: string }) =>
      mockReact.createElement('div', { className, 'data-testid': 'spinner' }),
    useToastContext: () => ({ showToast: jest.fn() }),
  };
});

jest.mock('~/data-provider', () => ({
  useArchiveConvoMutation: () => ({ isLoading: false, mutate: jest.fn() }),
  useConversationTagsQuery: () => ({ data: [] }),
  useDeleteConversationMutation: () => ({ isLoading: false, mutate: jest.fn() }),
  useDuplicateConversationMutation: () => ({ isLoading: false, mutate: jest.fn() }),
  useTagConversationMutation: () => ({ isLoading: false, mutate: jest.fn() }),
}));

jest.mock('~/hooks', () => ({
  useBookmarkSuccess: () => jest.fn(),
  useHasAccess: () => false,
  useLocalize: () => (key: string) => key,
  useNavigateToConvo: () => ({ navigateToConvo: jest.fn() }),
  useNewConvo: () => ({ newConversation: jest.fn() }),
}));

jest.mock('~/components/Bookmarks', () => {
  const mockReact = jest.requireActual<typeof import('react')>('react');

  return {
    BookmarkEditDialog: () => mockReact.createElement('div', { 'data-testid': 'bookmark-dialog' }),
  };
});

jest.mock('~/components/Nav/ExportConversation/ExportModal', () => {
  const mockReact = jest.requireActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: ({
      open,
      conversation,
    }: {
      open: boolean;
      conversation: { title?: string | null } | null;
    }) =>
      open
        ? mockReact.createElement(
            'div',
            { 'data-testid': 'export-conversation-modal' },
            conversation?.title,
          )
        : null,
  };
});

jest.mock('~/hooks/useChatCategoryColors', () => ({
  __esModule: true,
  default: () => ({ getColor: () => '#1f2937' }),
}));

jest.mock('./DeleteButton', () => () => null);

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>{ui}</BrowserRouter>
    </QueryClientProvider>,
  );
}

const conversation = {
  conversationId: 'convo-1',
  title: 'Budget planning',
} as TConversation;

describe('ConvoOptions', () => {
  it('renders from the conversation sidebar without requiring ChatContext', () => {
    renderWithProviders(
      <ConvoOptions
        conversation={conversation}
        conversationId="convo-1"
        title="Budget planning"
        retainView={jest.fn()}
        renameHandler={jest.fn()}
        isPopoverActive={false}
        setIsPopoverActive={jest.fn()}
        isActiveConvo={true}
      />,
    );

    expect(screen.getByLabelText('com_nav_convo_menu_options')).toBeInTheDocument();
  });

  it('opens export options for the selected conversation', () => {
    renderWithProviders(
      <ConvoOptions
        conversation={conversation}
        conversationId="convo-1"
        title="Budget planning"
        retainView={jest.fn()}
        renameHandler={jest.fn()}
        isPopoverActive={true}
        setIsPopoverActive={jest.fn()}
        isActiveConvo={true}
      />,
    );

    expect(screen.queryByRole('button', { name: 'com_ui_share' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_endpoint_export' }));

    expect(screen.getByTestId('export-conversation-modal')).toHaveTextContent('Budget planning');
  });
});
