import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen, fireEvent } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CategoryTabs from '../CategoryTabs';
import AgentGrid from '../AgentGrid';
import AgentCard from '../AgentCard';
import SearchBar from '../SearchBar';
import ErrorDisplay from '../ErrorDisplay';
import * as t from 'librechat-data-provider';

// Mock matchMedia
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: jest.fn().mockImplementation(() => ({
    matches: false,
    media: '',
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  })),
});

// Mock Recoil
jest.mock('recoil', () => ({
  useRecoilValue: jest.fn(() => 'en'),
  RecoilRoot: ({ children }: any) => children,
  atom: jest.fn(() => ({})),
  atomFamily: jest.fn(() => ({})),
  selector: jest.fn(() => ({})),
  selectorFamily: jest.fn(() => ({})),
  useRecoilState: jest.fn(() => ['en', jest.fn()]),
  useSetRecoilState: jest.fn(() => jest.fn()),
}));

// Mock react-i18next
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { changeLanguage: jest.fn() },
  }),
}));

// Create the localize function once to be reused
const mockLocalize = jest.fn((key: string, options?: any) => {
  const translations: Record<string, string> = {
    com_agents_search_instructions: 'Type to search agents by name or description',
    com_agents_search_aria: 'Search agents',
    com_agents_search_placeholder: 'Search agents...',
    com_agents_clear_search: 'Clear search',
    com_agents_agent_card_label: `${options?.name} agent. ${options?.description}`,
    com_agents_grid_announcement: `Showing ${options?.count} agents in ${options?.category} category`,
    com_agents_page_of: `Page ${options?.current} of ${options?.total}`,
    com_agents_pagination_current_page: `Current page, page ${options?.page}`,
    com_agents_pagination_go_to_page: `Go to page ${options?.page}`,
    com_agents_pagination_loaded: `Page ${options?.page} loaded. Showing ${options?.start}–${options?.end} of ${options?.total} agents.`,
    com_agents_pagination_nav: 'Agent results pagination',
    com_agents_pagination_next: 'Next page',
    com_agents_pagination_previous: 'Previous page',
    com_agents_pagination_summary: `Showing ${options?.start}–${options?.end} of ${options?.total} agents`,
    com_agents_load_more_label: `Load more agents from ${options?.category} category`,
    com_agents_error_retry: 'Try Again',
    com_agents_loading: 'Loading...',
    com_agents_empty_state_heading: 'No agents found',
    com_agents_search_empty_heading: 'No search results',
    com_agents_created_by: 'by',
    com_agents_top_picks: 'Top Picks',
    com_agents_all_category: 'All',
    // ErrorDisplay translations
    com_agents_error_suggestion_generic: 'Try refreshing the page or check your network connection',
    com_agents_error_network_title: 'Network Error',
    com_agents_error_network_message: 'Unable to connect to the server',
    com_agents_error_network_suggestion: 'Check your internet connection and try again',
    com_agents_error_not_found_title: 'Not Found',
    com_agents_error_not_found_suggestion: 'The requested resource could not be found',
    com_agents_error_invalid_request: 'Invalid Request',
    com_agents_error_bad_request_message: 'The request was invalid',
    com_agents_error_bad_request_suggestion: 'Please check your input and try again',
    com_agents_error_server_title: 'Server Error',
    com_agents_error_server_message: 'An internal server error occurred',
    com_agents_error_server_suggestion: 'Please try again later',
    com_agents_error_title: 'Error',
    com_agents_error_generic: 'An unexpected error occurred',
    com_agents_error_icon_label: 'Error',
    com_agents_error_retry_action_label: `Retry action. ${options?.message ?? ''}`,
    com_agents_error_suggestion_label: `Suggestion: ${options?.suggestion ?? ''}`,
    com_agents_error_search_title: 'Search Error',
    com_agents_error_category_title: 'Category Error',
    com_agents_search_no_results: `No results found for "${options?.query}"`,
    com_agents_category_empty: `No agents found in ${options?.category} category`,
    com_agents_error_not_found_message: 'The requested resource could not be found',
    com_agents_filters_button: 'Filters',
    com_agents_filters_button_selected: `Filters, ${options?.count} selected`,
    com_agents_filters_title: 'Filter agents',
    com_agents_filters_description:
      'Select one or more categories to narrow the marketplace results.',
    com_agents_filters_all_categories: 'All categories',
    com_agents_filters_selected_count: 'selected',
    com_agents_filter_remove_label: `Remove ${options?.category} filter`,
    com_ui_clear_all: 'Clear all',
    com_ui_cancel: 'Cancel',
    com_ui_apply: 'Apply',
  };
  return translations[key] || key;
});

// Mock useLocalize specifically
jest.mock('~/hooks/useLocalize', () => ({
  __esModule: true,
  default: () => mockLocalize,
}));

// Mock hooks
jest.mock('~/hooks', () => ({
  useLocalize: () => mockLocalize,
  useDebounce: jest.fn(),
  useAgentCategories: jest.fn(),
  useDefaultConvo: jest.fn(() => jest.fn(() => ({}))),
  useFavorites: jest.fn(() => ({
    isFavoriteAgent: jest.fn(() => false),
    toggleFavoriteAgent: jest.fn(),
  })),
}));

// Mock Providers
jest.mock('~/Providers', () => ({
  useChatContext: jest.fn(() => ({
    conversation: null,
    newConversation: jest.fn(),
  })),
}));

// Mock @librechat/client toast context
jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: jest.fn(() => ({
    showToast: jest.fn(),
  })),
}));

jest.mock('~/data-provider/Agents', () => ({
  useMarketplaceAgentsQuery: jest.fn(),
}));

// Mock utility functions
jest.mock('~/utils', () => ({
  ...jest.requireActual('~/utils'),
  renderAgentAvatar: jest.fn(() => <div data-testid="agent-avatar" />),
  getContactDisplayName: jest.fn((agent) => agent.authorName),
  getAgentAvatarUrl: jest.fn(() => null),
  getCategoryColor: jest.fn(() => '#1d4ed8'),
  cn: (...classes: Array<string | undefined | null | false>) => classes.filter(Boolean).join(' '),
}));

// Mock SmartLoader
jest.mock('../SmartLoader', () => ({
  SmartLoader: ({ children, isLoading }: any) => (isLoading ? <div>Loading...</div> : children),
  useHasData: jest.fn(() => true),
}));

// Mock AgentDetailContent to avoid testing dialog internals
jest.mock('../AgentDetailContent', () => ({
  __esModule: true,
  // eslint-disable-next-line i18next/no-literal-string
  default: () => <div data-testid="agent-detail-content">Agent Detail Content</div>,
}));

// Import the actual modules to get the mocked functions
import { useMarketplaceAgentsQuery } from '~/data-provider/Agents';
import { useAgentCategories, useDebounce } from '~/hooks';

// Get typed mock functions
const mockUseMarketplaceAgentsQuery = jest.mocked(useMarketplaceAgentsQuery);
const mockUseAgentCategories = jest.mocked(useAgentCategories);
const mockUseDebounce = jest.mocked(useDebounce);

// Create wrapper with QueryClient
const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
};

describe('Accessibility Improvements', () => {
  beforeEach(() => {
    mockUseMarketplaceAgentsQuery.mockClear();
    mockUseAgentCategories.mockClear();
    mockUseDebounce.mockClear();

    // Default mock implementations
    mockUseDebounce.mockImplementation((value) => value);
    mockUseAgentCategories.mockReturnValue({
      categories: [
        { value: 'official', label: 'Top Picks' },
        { value: 'all', label: 'All' },
        { value: 'productivity', label: 'Productivity' },
      ],
      emptyCategory: { value: 'all', label: 'All' },
      isLoading: false,
      error: null,
    });
  });

  describe('CategoryTabs Accessibility', () => {
    const categories = [
      { value: 'official', label: 'Top Picks', count: 5 },
      { value: 'all', label: 'All', count: 20 },
      { value: 'productivity', label: 'Productivity', count: 8 },
    ];

    it('implements a filter trigger with menu affordance', () => {
      render(
        <CategoryTabs
          categories={categories}
          activeTab={['official']}
          isLoading={false}
          onChange={jest.fn()}
        />,
      );

      const trigger = screen.getByRole('button', { name: 'Filters, 1 selected' });
      expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
      expect(screen.getByRole('button', { name: 'Remove Top Picks filter' })).toBeInTheDocument();
    });

    it('opens the filter dropdown and commits the selection when apply is pressed', async () => {
      const ControlledTabs = () => {
        const [selection, setSelection] = React.useState<string[]>([]);
        const handleChange = (nextSelection: string[]) => {
          setSelection(nextSelection);
        };

        return (
          <CategoryTabs
            categories={categories}
            activeTab={selection}
            isLoading={false}
            onChange={handleChange}
          />
        );
      };

      render(<ControlledTabs />);

      const user = userEvent.setup();

      await user.click(screen.getByRole('button', { name: 'Filters' }));
      expect(screen.getByRole('menuitemcheckbox', { name: /top picks/i })).toBeInTheDocument();

      await user.click(screen.getByRole('menuitemcheckbox', { name: /top picks/i }));
      await user.click(screen.getByRole('menuitemcheckbox', { name: /productivity/i }));
      expect(screen.getByText('2 selected')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled();

      await user.click(screen.getByRole('button', { name: 'Apply' }));

      expect(screen.getAllByText('2')).toHaveLength(1);
      expect(screen.getByRole('button', { name: 'Filters, 2 selected' })).toBeInTheDocument();
    });

    it('renders only the trigger button when no filters are active', () => {
      const onChange = jest.fn();
      render(
        <CategoryTabs
          categories={categories}
          activeTab={[]}
          isLoading={false}
          onChange={onChange}
        />,
      );

      expect(screen.getByRole('button', { name: 'Filters' })).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Remove/ })).not.toBeInTheDocument();
    });
  });

  describe('SearchBar Accessibility', () => {
    it('provides proper search role and labels', () => {
      render(<SearchBar value="" onSearch={jest.fn()} />);

      // Check search landmark
      const searchRegion = screen.getByRole('search');
      expect(searchRegion).toBeInTheDocument();

      // Check input accessibility
      const searchInput = screen.getByRole('textbox');
      expect(searchInput).toHaveAttribute('id', 'agent-search');
      expect(searchInput).toHaveAttribute('aria-label', 'Search agents');
      expect(searchInput).toHaveAttribute(
        'aria-describedby',
        'search-instructions search-results-count',
      );

      // Check hidden label exists
      const hiddenLabel = screen.getByLabelText('Search agents');
      expect(hiddenLabel).toBeInTheDocument();
    });

    it('provides accessible clear button', () => {
      render(<SearchBar value="test" onSearch={jest.fn()} />);

      const clearButton = screen.getByRole('button', { name: 'Clear search' });
      expect(clearButton).toBeInTheDocument();
      expect(clearButton).toHaveAttribute('aria-label', 'Clear search');
      expect(clearButton).toHaveAttribute('title', 'Clear search');
    });

    it('hides decorative icons from screen readers', () => {
      render(<SearchBar value="" onSearch={jest.fn()} />);

      // Search icon should be hidden
      const iconContainer = document.querySelector('[aria-hidden="true"]');
      expect(iconContainer).toBeInTheDocument();
    });
  });

  describe('AgentCard Accessibility', () => {
    const mockAgent = {
      id: 'test-agent',
      name: 'Test Agent',
      description: 'A test agent for testing',
      authorName: 'Test Author',
      created_at: 1704067200000,
      avatar: null,
      instructions: 'Test instructions',
      provider: 'openai' as const,
      model: 'gpt-4',
      model_parameters: {
        temperature: 0.7,
        maxContextTokens: 4096,
        max_context_tokens: 4096,
        max_output_tokens: 1024,
        top_p: 1,
        frequency_penalty: 0,
        presence_penalty: 0,
      },
    };

    it('provides comprehensive ARIA labels', () => {
      const Wrapper = createWrapper();
      render(
        <Wrapper>
          <AgentCard agent={mockAgent as t.Agent} onSelect={jest.fn()} />
        </Wrapper>,
      );

      const card = screen.getByRole('button');
      expect(card).toHaveAttribute('aria-label', 'Test Agent agent. A test agent for testing');
      expect(card).toHaveAttribute('aria-describedby', 'agent-test-agent-description');
      expect(card).toHaveAttribute('role', 'button');
    });

    it('supports keyboard interaction', () => {
      const Wrapper = createWrapper();
      render(
        <Wrapper>
          <AgentCard agent={mockAgent as t.Agent} onSelect={jest.fn()} />
        </Wrapper>,
      );

      const card = screen.getByRole('button');

      // Card should be keyboard accessible - actual dialog behavior is handled by Radix
      expect(card).toHaveAttribute('tabIndex', '0');
      expect(() => fireEvent.keyDown(card, { key: 'Enter' })).not.toThrow();
      expect(() => fireEvent.keyDown(card, { key: ' ' })).not.toThrow();
    });
  });

  describe('AgentGrid Accessibility', () => {
    beforeEach(() => {
      mockUseMarketplaceAgentsQuery.mockReturnValue({
        data: {
          object: 'list',
          data: [
            { id: '1', name: 'Agent 1', description: 'First agent' },
            { id: '2', name: 'Agent 2', description: 'Second agent' },
          ],
          first_id: '1',
          last_id: '2',
          has_more: true,
          after: null,
          pagination: {
            page: 1,
            pageSize: 9,
            totalItems: 12,
            totalPages: 2,
            hasPreviousPage: false,
            hasNextPage: true,
          },
        },
        isLoading: false,
        error: null,
      } as any);
    });

    it('implements proper region structure', () => {
      const Wrapper = createWrapper();
      render(
        <Wrapper>
          <AgentGrid
            selectedCategories={[]}
            currentPage={1}
            searchQuery=""
            onPageChange={jest.fn()}
            onSelectAgent={jest.fn()}
          />
        </Wrapper>,
      );

      const region = screen.getByRole('region', { name: 'Showing 2 agents in All category' });
      expect(region).not.toHaveAttribute('aria-busy');
    });

    it('provides grid structure with proper roles', () => {
      const Wrapper = createWrapper();
      render(
        <Wrapper>
          <AgentGrid
            selectedCategories={[]}
            currentPage={1}
            searchQuery=""
            onPageChange={jest.fn()}
            onSelectAgent={jest.fn()}
          />
        </Wrapper>,
      );

      // Check grid role
      const grid = screen.getByRole('grid');
      expect(grid).toBeInTheDocument();
      expect(grid).toHaveAttribute('aria-label', 'Showing 2 agents in All category');

      // Check gridcells
      const gridcells = screen.getAllByRole('gridcell');
      expect(gridcells).toHaveLength(2);
    });

    it('announces grid updates to screen readers while fetching', () => {
      mockUseMarketplaceAgentsQuery.mockReturnValue({
        data: {
          object: 'list',
          data: [{ id: '1', name: 'Agent 1' }],
          first_id: '1',
          last_id: '1',
          has_more: true,
          after: null,
          pagination: {
            page: 1,
            pageSize: 1,
            totalItems: 10,
            totalPages: 2,
            hasPreviousPage: false,
            hasNextPage: true,
          },
        },
        isFetching: true,
        isLoading: false,
        error: null,
      } as any);

      const Wrapper = createWrapper();
      render(
        <Wrapper>
          <AgentGrid
            selectedCategories={[]}
            currentPage={1}
            searchQuery=""
            onPageChange={jest.fn()}
            onSelectAgent={jest.fn()}
          />
        </Wrapper>,
      );

      const region = screen.getByRole('region', { name: 'Showing 1 agents in All category' });
      expect(region).toHaveAttribute('aria-busy', 'true');
      expect(screen.getByText('Page 1 loaded. Showing 1–1 of 10 agents.')).toHaveClass('sr-only');
    });

    it('provides accessible empty states', () => {
      mockUseMarketplaceAgentsQuery.mockReturnValue({
        data: {
          object: 'list',
          data: [],
          first_id: '',
          last_id: '',
          has_more: false,
          after: null,
          pagination: {
            page: 1,
            pageSize: 9,
            totalItems: 0,
            totalPages: 1,
            hasPreviousPage: false,
            hasNextPage: false,
          },
        },
        isLoading: false,
        isFetching: false,
        error: null,
      } as any);

      const Wrapper = createWrapper();
      render(
        <Wrapper>
          <AgentGrid
            selectedCategories={[]}
            currentPage={1}
            searchQuery=""
            onPageChange={jest.fn()}
            onSelectAgent={jest.fn()}
          />
        </Wrapper>,
      );

      // Check empty state accessibility
      const emptyState = screen.getByRole('status');
      expect(emptyState).toHaveAttribute('aria-live', 'polite');
      expect(emptyState).toHaveAttribute('aria-label', 'No agents found');
    });
  });

  describe('ErrorDisplay Accessibility', () => {
    const mockError = {
      response: {
        data: {
          userMessage: 'Unable to load agents. Please try refreshing the page.',
          suggestion: 'Try refreshing the page or check your network connection',
        },
      },
    };

    it('implements proper alert role and ARIA attributes', () => {
      render(<ErrorDisplay error={mockError} onRetry={jest.fn()} />);

      // Check alert role
      const alert = screen.getByRole('alert');
      expect(alert).toHaveAttribute('aria-live', 'assertive');
      expect(alert).toHaveAttribute('aria-atomic', 'true');

      // Check heading structure
      const heading = screen.getByRole('heading', { level: 3 });
      expect(heading).toHaveAttribute('id', 'error-title');
    });

    it('provides accessible retry button', () => {
      const onRetry = jest.fn();
      render(<ErrorDisplay error={mockError} onRetry={onRetry} />);

      const retryButton = screen.getByRole('button', { name: /retry action/i });
      expect(retryButton).toHaveAttribute('aria-describedby', 'error-message error-suggestion');

      fireEvent.click(retryButton);
      expect(onRetry).toHaveBeenCalledTimes(1);
    });

    it('structures error content with proper semantics', () => {
      render(<ErrorDisplay error={mockError} />);

      // Check error message structure
      expect(screen.getByText(/unable to load agents/i)).toHaveAttribute('id', 'error-message');

      // Check suggestion note
      const suggestion = screen.getByRole('note');
      expect(suggestion).toHaveAttribute('aria-label', expect.stringContaining('Suggestion:'));
    });
  });

  describe('Focus Management', () => {
    it('maintains proper focus ring styles', () => {
      const { container } = render(<SearchBar value="" onSearch={jest.fn()} />);

      // Check for focus styles in CSS classes
      const searchInput = container.querySelector('input');
      expect(searchInput?.className).toContain('focus:');
    });

    it('provides visible focus indicators on interactive elements', () => {
      render(
        <CategoryTabs
          categories={[{ value: 'test', label: 'Test', count: 1 }]}
          activeTab={['test']}
          isLoading={false}
          onChange={jest.fn()}
        />,
      );

      const trigger = screen.getByRole('button', { name: 'Filters, 1 selected' });
      expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
      expect(screen.getByRole('button', { name: 'Remove Test filter' })).toBeInTheDocument();
    });
  });

  describe('Screen Reader Announcements', () => {
    it('includes live regions for dynamic content', () => {
      const Wrapper = createWrapper();
      render(
        <Wrapper>
          <AgentGrid
            selectedCategories={[]}
            currentPage={1}
            searchQuery=""
            onPageChange={jest.fn()}
            onSelectAgent={jest.fn()}
          />
        </Wrapper>,
      );

      // Check for live region
      const liveRegion = document.querySelector('[aria-live="polite"]');
      expect(liveRegion).toBeInTheDocument();
    });

    it('provides screen reader only content', () => {
      render(<SearchBar value="" onSearch={jest.fn()} />);

      // Check for screen reader only instructions
      const srOnlyElement = document.querySelector('.sr-only');
      expect(srOnlyElement).toBeInTheDocument();
    });
  });
});
