import { render, screen } from '@testing-library/react';
import ClassificationTicker from '../ClassificationTicker';

let mockConversation:
  | {
      classificationMode?: 'auto' | 'unclassified' | 'protected_b';
      dataClassification?: 'unclassified' | 'protected_b';
    }
  | null = null;

jest.mock('~/Providers', () => ({
  useChatContext: jest.fn(() => ({
    conversation: mockConversation,
  })),
}));

jest.mock('~/hooks', () => ({
  useLocalize: jest.fn(() => (key: string) => {
    const translations: Record<string, string> = {
      com_nova_classification_label: 'Unclassified-only reminder',
      com_ui_classification_unclassified: 'Unclassified',
      com_ui_classification_protected_b: 'Protected B',
    };

    return translations[key] ?? key;
  }),
}));

describe('ClassificationTicker', () => {
  beforeEach(() => {
    mockConversation = null;
  });

  it('renders the unclassified badge by default', () => {
    render(<ClassificationTicker />);

    expect(screen.getByLabelText('Unclassified-only reminder')).toBeInTheDocument();
    expect(screen.getByText('Unclassified')).toBeInTheDocument();
  });

  it('renders the protected_b badge when the conversation is protected', () => {
    mockConversation = {
      dataClassification: 'protected_b',
    };

    render(<ClassificationTicker />);

    expect(screen.getByText('Protected B')).toBeInTheDocument();
  });

  it('renders the protected_b badge when Protected B mode is selected before commit', () => {
    mockConversation = {
      classificationMode: 'protected_b',
      dataClassification: 'unclassified',
    };

    render(<ClassificationTicker />);

    expect(screen.getByText('Protected B')).toBeInTheDocument();
  });

  it('does not render a live region', () => {
    const { container } = render(<ClassificationTicker />);

    expect(container.querySelector('[role="status"]')).not.toBeInTheDocument();
    expect(container.querySelector('[aria-live]')).not.toBeInTheDocument();
  });
});
