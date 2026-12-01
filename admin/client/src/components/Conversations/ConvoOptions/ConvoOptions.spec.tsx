import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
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
    DropdownPopup: ({ trigger }: { trigger: React.ReactNode }) =>
      mockReact.createElement(mockReact.Fragment, null, trigger),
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
  useGetStartupConfig: () => ({ data: { sharedLinksEnabled: false } }),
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

jest.mock('~/hooks/useChatCategoryColors', () => ({
  __esModule: true,
  default: () => ({ getColor: () => '#1f2937' }),
}));

jest.mock('./DeleteButton', () => () => null);
jest.mock('./ShareButton', () => () => null);

function renderWithProviders(ui: React.ReactElement) {
  const queryClient = new QueryClient();

  return render(
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>{ui}</BrowserRouter>
    </QueryClientProvider>,
  );
}

describe('ConvoOptions', () => {
  it('renders from the conversation sidebar without requiring ChatContext', () => {
    renderWithProviders(
      <ConvoOptions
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
});
