import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { BrowserRouter } from 'react-router-dom';
import { RecoilRoot } from 'recoil';
import { ClassificationMode, DataClassification } from 'librechat-data-provider';
import Convo from '../Convo';

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    allConversationsSelector: 'allConversationsSelector',
  },
}));

jest.mock('recoil', () => {
  const actual = jest.requireActual('recoil');

  return {
    ...actual,
    useRecoilValue: jest.fn(() => []),
  };
});

jest.mock('@librechat/client', () => {
  const mockReact = jest.requireActual('react');

  return {
    TooltipAnchor: ({ render }) => mockReact.createElement(mockReact.Fragment, null, render),
    useToastContext: () => ({ showToast: jest.fn() }),
    useMediaQuery: () => false,
  };
});

jest.mock('~/hooks', () => ({
  useNavigateToConvo: () => ({ navigateToConvo: jest.fn() }),
  useLocalize: () => (key, params) => {
    const translations = {
      com_ui_classification_label: 'Classification',
      com_ui_classification_unclassified: 'Unclassified',
      com_ui_classification_protected_b: 'Protected B',
      com_ui_conversation_label: `Conversation ${params?.title ?? ''}`,
      com_ui_loading: 'Loading',
      com_ui_untitled: 'Untitled',
      com_ui_generating: 'Generating',
      com_ui_category: 'Category',
    };

    return translations[key] ?? key;
  },
  useShiftKey: () => false,
}));

jest.mock('~/data-provider', () => ({
  useUpdateConversationMutation: () => ({
    mutateAsync: jest.fn(),
  }),
}));

jest.mock('~/hooks/useChatCategoryColors', () => ({
  __esModule: true,
  default: () => ({ getColor: () => '#f59e0b' }),
}));

jest.mock('../ConvoOptions', () => {
  const mockReact = jest.requireActual('react');

  return {
    ConvoOptions: () => mockReact.createElement('div', { 'data-testid': 'convo-options' }),
  };
});

jest.mock('~/components/Endpoints/EndpointIcon', () => {
  const mockReact = jest.requireActual('react');

  return () => mockReact.createElement('div', { 'data-testid': 'endpoint-icon' });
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

describe('Convo classification-first history row', () => {
  it('renders a single left-side unclassified shield and removes provider icon output', () => {
    renderWithProviders(
      <Convo
        conversation={baseConversation}
        retainView={jest.fn()}
        toggleNav={jest.fn()}
        isGenerating={false}
      />,
    );

    expect(screen.getAllByTestId('conversation-classification-icon')).toHaveLength(1);
    expect(screen.getByTestId('conversation-classification-icon')).toHaveAttribute(
      'data-classification',
      'unclassified',
    );
    expect(screen.getByLabelText('Classification: Unclassified')).toBeInTheDocument();
    expect(screen.queryByTestId('endpoint-icon')).not.toBeInTheDocument();
  });

  it('renders a Protected B shield for Protected B conversations', () => {
    renderWithProviders(
      <Convo
        conversation={{
          ...baseConversation,
          classification: DataClassification.protected_b,
          dataClassification: DataClassification.protected_b,
          classificationMode: ClassificationMode.protected_b,
        }}
        retainView={jest.fn()}
        toggleNav={jest.fn()}
        isGenerating={false}
      />,
    );

    const icon = screen.getByTestId('conversation-classification-icon');

    expect(icon).toHaveAttribute('data-classification', 'protected_b');
    expect(icon.className).toContain('bg-[#c4161c]');
    expect(screen.getByLabelText('Classification: Protected B')).toBeInTheDocument();
  });

  it('renders a Protected B shield when only classification mode is Protected B', () => {
    renderWithProviders(
      <Convo
        conversation={{
          ...baseConversation,
          classification: undefined,
          dataClassification: undefined,
          classificationMode: ClassificationMode.protected_b,
        }}
        retainView={jest.fn()}
        toggleNav={jest.fn()}
        isGenerating={false}
      />,
    );

    const icon = screen.getByTestId('conversation-classification-icon');

    expect(icon).toHaveAttribute('data-classification', 'protected_b');
    expect(icon.className).toContain('bg-[#c4161c]');
    expect(screen.getByLabelText('Classification: Protected B')).toBeInTheDocument();
  });

  it('shows the generating spinner instead of the classification icon while generating', () => {
    renderWithProviders(
      <Convo
        conversation={baseConversation}
        retainView={jest.fn()}
        toggleNav={jest.fn()}
        isGenerating={true}
      />,
    );

    expect(screen.getByTestId('conversation-generating-spinner')).toBeInTheDocument();
    expect(screen.getByLabelText('Generating')).toBeInTheDocument();
    expect(screen.queryByTestId('conversation-classification-icon')).not.toBeInTheDocument();
  });

  it('renders a right-edge category indicator without consuming title space', () => {
    renderWithProviders(
      <Convo
        conversation={{ ...baseConversation, tags: ['Research'] }}
        retainView={jest.fn()}
        toggleNav={jest.fn()}
      />,
    );

    expect(screen.getByTestId('conversation-category-indicator')).toHaveStyle({
      backgroundColor: '#f59e0b',
    });
    expect(screen.getByTestId('convo-item')).toHaveAccessibleName(
      'Conversation Budget planning, Category: Research',
    );
    expect(screen.getByText('Budget planning').closest('[title]')).toHaveAttribute(
      'title',
      'Budget planning\nCategory: Research',
    );
    expect(screen.queryByText('Research')).not.toBeInTheDocument();
  });

  it('does not render a category indicator for an uncategorized conversation', () => {
    renderWithProviders(
      <Convo conversation={baseConversation} retainView={jest.fn()} toggleNav={jest.fn()} />,
    );

    expect(screen.queryByTestId('conversation-category-indicator')).not.toBeInTheDocument();
    expect(screen.getByTestId('convo-item')).toHaveAccessibleName('Conversation Budget planning');
  });
});
