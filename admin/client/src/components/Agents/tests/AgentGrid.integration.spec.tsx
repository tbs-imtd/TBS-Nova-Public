import React, { useRef, useState } from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import AgentGrid from '../AgentGrid';
import type t from 'librechat-data-provider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

jest.mock('~/data-provider/Agents', () => ({
  useMarketplaceAgentsQuery: jest.fn(),
}));

jest.mock('~/hooks', () => ({
  useAgentCategories: jest.fn(() => ({
    categories: [],
    isLoading: false,
    error: null,
  })),
  useLocalize: () => (key: string, options?: Record<string, string>) => {
    const translations: Record<string, string> = {
      com_agents_top_picks: 'Top Picks',
      com_agents_empty_state_heading: 'No agents available',
      com_agents_search_empty_heading: 'No results found',
      com_agents_grid_announcement: 'Showing {{count}} agents in {{category}}',
      com_agents_page_of: 'Page {{current}} of {{total}}',
      com_agents_pagination_summary: 'Showing {{start}}–{{end}} of {{total}} agents',
      com_agents_pagination_previous: 'Previous page',
      com_agents_pagination_next: 'Next page',
      com_agents_pagination_nav: 'Agent results pagination',
      com_agents_pagination_go_to_page: 'Go to page {{page}}',
      com_agents_pagination_current_page: 'Current page, page {{page}}',
      com_agents_pagination_loaded:
        'Page {{page}} loaded. Showing {{start}}–{{end}} of {{total}} agents.',
    };

    let translation = translations[key] || key;
    if (options) {
      Object.entries(options).forEach(([optionKey, optionValue]) => {
        translation = translation.replace(new RegExp(`{{${optionKey}}}`, 'g'), optionValue);
      });
    }

    return translation;
  },
}));

jest.mock('../ErrorDisplay', () => ({
  __esModule: true,
  default: ({ error, onRetry }: { error: Error; onRetry: () => void }) => (
    <div>
      <div>{error.message}</div>
      {/* eslint-disable-next-line i18next/no-literal-string */}
      <button onClick={onRetry}>Retry</button>
    </div>
  ),
}));

jest.mock('../AgentCard', () => ({
  __esModule: true,
  default: ({ agent, onSelect }: { agent: t.Agent; onSelect?: (agent: t.Agent) => void }) => (
    <button data-testid={`agent-card-${agent.id}`} onClick={() => onSelect?.(agent)}>
      {agent.name}
    </button>
  ),
}));

import { useMarketplaceAgentsQuery } from '~/data-provider/Agents';

const mockUseMarketplaceAgentsQuery = jest.mocked(useMarketplaceAgentsQuery);

const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
};

const createAgent = (id: string): t.Agent =>
  ({
    id,
    name: `Agent ${id}`,
    description: `Description for ${id}`,
    created_at: Date.now(),
    model: 'gpt-4',
    tools: [],
    instructions: '',
    avatar: null,
    provider: 'openai',
    model_parameters: {
      temperature: 0.7,
      top_p: 1,
      frequency_penalty: 0,
      presence_penalty: 0,
      maxContextTokens: 2000,
      max_context_tokens: 2000,
      max_output_tokens: 2000,
    },
  }) as t.Agent;

const createResponse = ({
  page = 1,
  totalItems = 12,
  totalPages = 2,
  ids = ['1', '2'],
}: {
  page?: number;
  totalItems?: number;
  totalPages?: number;
  ids?: string[];
} = {}): t.AgentListResponse => ({
  object: 'list',
  data: ids.map((id) => createAgent(id)),
  first_id: ids[0] ?? '',
  last_id: ids[ids.length - 1] ?? '',
  has_more: page < totalPages,
  after: null,
  pagination: {
    page,
    pageSize: 9,
    totalItems,
    totalPages,
    hasPreviousPage: page > 1,
    hasNextPage: page < totalPages,
  },
});

const createQueryResult = (
  data: t.AgentListResponse,
  options?: {
    isLoading?: boolean;
    isFetching?: boolean;
    error?: Error | null;
  },
) =>
  ({
    data,
    isLoading: options?.isLoading ?? false,
    isFetching: options?.isFetching ?? false,
    error: options?.error ?? null,
    refetch: jest.fn(),
  }) as any;

describe('AgentGrid', () => {
  const onSelectAgent = jest.fn();
  const onPageChange = jest.fn();

  beforeAll(() => {
    window.HTMLElement.prototype.scrollIntoView = jest.fn();
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseMarketplaceAgentsQuery.mockReturnValue(createQueryResult(createResponse()));
  });

  it('queries marketplace agents with page-based params', () => {
    const Wrapper = createWrapper();

    render(
      <Wrapper>
        <AgentGrid
          selectedCategories={['finance']}
          currentPage={2}
          searchQuery="draft"
          onPageChange={onPageChange}
          onSelectAgent={onSelectAgent}
        />
      </Wrapper>,
    );

    expect(mockUseMarketplaceAgentsQuery).toHaveBeenCalledWith({
      requiredPermission: 1,
      category: ['finance'],
      search: 'draft',
      limit: 9,
      page: 2,
      marketplace: 1,
    });
  });

  it('renders agents and pagination summary', () => {
    const Wrapper = createWrapper();

    render(
      <Wrapper>
        <AgentGrid
          selectedCategories={[]}
          currentPage={1}
          searchQuery=""
          onPageChange={onPageChange}
          onSelectAgent={onSelectAgent}
        />
      </Wrapper>,
    );

    expect(screen.getByTestId('agent-card-1')).toBeInTheDocument();
    expect(screen.getByTestId('agent-card-2')).toBeInTheDocument();
    expect(screen.getByText('Showing 1–9 of 12 agents')).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
  });

  it('calls onSelectAgent when a card is clicked', () => {
    const Wrapper = createWrapper();

    render(
      <Wrapper>
        <AgentGrid
          selectedCategories={[]}
          currentPage={1}
          searchQuery=""
          onPageChange={onPageChange}
          onSelectAgent={onSelectAgent}
        />
      </Wrapper>,
    );

    fireEvent.click(screen.getByTestId('agent-card-1'));
    expect(onSelectAgent).toHaveBeenCalledWith(expect.objectContaining({ id: '1' }));
  });

  it('shows loading, empty, and error states', () => {
    const Wrapper = createWrapper();

    mockUseMarketplaceAgentsQuery.mockReturnValueOnce(
      createQueryResult(createResponse(), { isLoading: true }),
    );
    const { rerender } = render(
      <Wrapper>
        <AgentGrid
          selectedCategories={[]}
          currentPage={1}
          searchQuery=""
          onPageChange={onPageChange}
          onSelectAgent={onSelectAgent}
        />
      </Wrapper>,
    );
    expect(document.querySelector('.text-primary')).toBeInTheDocument();

    mockUseMarketplaceAgentsQuery.mockReturnValueOnce(
      createQueryResult(createResponse({ ids: [], totalItems: 0, totalPages: 1 })),
    );
    rerender(
      <Wrapper>
        <AgentGrid
          selectedCategories={[]}
          currentPage={1}
          searchQuery=""
          onPageChange={onPageChange}
          onSelectAgent={onSelectAgent}
        />
      </Wrapper>,
    );
    expect(screen.getByText('No agents available')).toBeInTheDocument();

    mockUseMarketplaceAgentsQuery.mockReturnValueOnce(
      createQueryResult(createResponse(), { error: new Error('Failed to fetch agents') }),
    );
    rerender(
      <Wrapper>
        <AgentGrid
          selectedCategories={[]}
          currentPage={1}
          searchQuery=""
          onPageChange={onPageChange}
          onSelectAgent={onSelectAgent}
        />
      </Wrapper>,
    );
    expect(screen.getByText('Failed to fetch agents')).toBeInTheDocument();
  });

  it('calls onPageChange from previous, next, and page number controls', () => {
    const Wrapper = createWrapper();
    mockUseMarketplaceAgentsQuery.mockReturnValue(
      createQueryResult(
        createResponse({ page: 2, totalItems: 36, totalPages: 4, ids: ['10', '11'] }),
      ),
    );

    render(
      <Wrapper>
        <AgentGrid
          selectedCategories={[]}
          currentPage={2}
          searchQuery=""
          onPageChange={onPageChange}
          onSelectAgent={onSelectAgent}
        />
      </Wrapper>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    fireEvent.click(screen.getByRole('button', { name: 'Go to page 1' }));

    expect(onPageChange).toHaveBeenNthCalledWith(1, 1);
    expect(onPageChange).toHaveBeenNthCalledWith(2, 3);
    expect(onPageChange).toHaveBeenNthCalledWith(3, 1);
  });

  it('moves focus to the active page control after the page changes', async () => {
    mockUseMarketplaceAgentsQuery.mockImplementation((params) =>
      createQueryResult(
        createResponse({
          page: Number(params.page),
          totalItems: 18,
          totalPages: 2,
          ids: Number(params.page) === 1 ? ['1', '2'] : ['10', '11'],
        }),
      ),
    );

    const Wrapper = createWrapper();
    const Harness = () => {
      const [page, setPage] = useState(1);
      const headingRef = useRef<HTMLHeadingElement>(null);

      return (
        <>
          {/* eslint-disable-next-line i18next/no-literal-string */}
          <h2 ref={headingRef} tabIndex={-1}>
            Results
          </h2>
          <AgentGrid
            selectedCategories={[]}
            currentPage={page}
            searchQuery=""
            onPageChange={setPage}
            onSelectAgent={onSelectAgent}
            resultsHeadingRef={headingRef}
          />
        </>
      );
    };

    render(
      <Wrapper>
        <Harness />
      </Wrapper>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));

    await waitFor(() => {
      expect(screen.getByText('Page 2 loaded. Showing 10–18 of 18 agents.')).toBeInTheDocument();
    });

    expect(screen.getByRole('heading', { name: 'Results' })).not.toHaveFocus();
    expect(screen.getByRole('button', { name: 'Current page, page 2' })).toHaveFocus();
  });
});
