import React from 'react';
import { render, screen } from '@testing-library/react';
import KnowledgeBasePanel from '../Panel';

const mockUseKnowledgeBasePersistence = jest.fn();
let mockConversation: { dataClassification?: 'unclassified' | 'protected_b' } | null = null;
const mockLocalize = jest.fn((key: string) => {
  const translations: Record<string, string> = {
    com_sidepanel_knowledgebases_explainer_primary:
      'Select knowledge bases to help Nova answer using approved source material.',
    com_sidepanel_knowledgebases_scope:
      'Selected knowledge bases stay active for future messages—including in other conversations or agents where they are available—until you clear them.',
  };

  return translations[key] ?? key;
});

jest.mock('~/hooks/Nav/useKnowledgeBasePersistence', () => ({
  __esModule: true,
  default: () => mockUseKnowledgeBasePersistence(),
}));

jest.mock('~/Providers', () => ({
  useChatContext: () => ({
    conversation: mockConversation,
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => mockLocalize,
}));

jest.mock('../RecursiveFiltering', () => ({
  __esModule: true,
  default: ({ data }: { data: { name: string } }) => <li>{data.name}</li>,
}));

describe('KnowledgeBasePanel', () => {
  beforeEach(() => {
    mockConversation = null;
    mockUseKnowledgeBasePersistence.mockReturnValue({
      knowledgeBases: [
        {
          id: 'kb-1',
          name: 'Finance Manual',
          checked: false,
          indeterminate: false,
        },
      ],
      handleCheck: jest.fn(),
    });
  });

  it('returns null when no knowledge bases are available', () => {
    mockUseKnowledgeBasePersistence.mockReturnValue({
      knowledgeBases: [],
      handleCheck: jest.fn(),
    });

    const { container } = render(<KnowledgeBasePanel />);

    expect(container.firstChild).toBeNull();
  });

  it('renders a labelled group with the explainer and knowledge base list', () => {
    render(<KnowledgeBasePanel />);

    const group = screen.getByRole('group', {
      name: 'Select knowledge bases to help Nova answer using approved source material.',
    });
    expect(group).toBeInTheDocument();
    expect(group.children[1]).toHaveTextContent(
      'Selected knowledge bases stay active for future messages—including in other conversations or agents where they are available—until you clear them.',
    );
    expect(group.children[2].tagName).toBe('UL');
    expect(screen.getByText('Finance Manual')).toBeInTheDocument();
  });
});
