import React, { useCallback, useMemo } from 'react';
import { Spinner } from '@librechat/client';
import { PermissionBits } from 'librechat-data-provider';
import type t from 'librechat-data-provider';
import { useMarketplaceAgentsQuery } from '~/data-provider/Agents';
import { useAgentCategories, useLocalize } from '~/hooks';
import ErrorDisplay from './ErrorDisplay';
import AgentCard from './AgentCard';
import MarketplacePagination from './MarketplacePagination';

const PAGE_SIZE = 9;

interface AgentGridProps {
  selectedCategories: string[];
  currentPage: number;
  searchQuery: string;
  onPageChange: (page: number) => void;
  onSelectAgent: (agent: t.Agent) => void;
  onAgentOpenChange?: (open: boolean, agent: t.Agent) => void;
  scrollElementRef?: React.RefObject<HTMLElement>;
  resultsHeadingRef?: React.RefObject<HTMLHeadingElement>;
}

const AgentGrid: React.FC<AgentGridProps> = ({
  selectedCategories,
  currentPage,
  searchQuery,
  onPageChange,
  onSelectAgent,
  onAgentOpenChange,
  scrollElementRef: _scrollElementRef,
  resultsHeadingRef: _resultsHeadingRef,
}) => {
  const localize = useLocalize();
  const { categories: categoriesData } = useAgentCategories();

  const queryParams = useMemo(() => {
    const params: {
      requiredPermission: number;
      category?: string[];
      search?: string;
      limit: number;
      page: number;
      marketplace?: 0 | 1;
    } = {
      requiredPermission: PermissionBits.VIEW,
      limit: PAGE_SIZE,
      page: currentPage,
      marketplace: 1,
    };

    if (searchQuery) {
      params.search = searchQuery;
      if (selectedCategories.length > 0) {
        params.category = selectedCategories;
      }
      return params;
    }

    if (selectedCategories.length > 0) {
      params.category = selectedCategories;
    }

    return params;
  }, [currentPage, searchQuery, selectedCategories]);

  const { data, isLoading, error, isFetching, refetch } = useMarketplaceAgentsQuery(queryParams);

  const currentAgents = data?.data ?? [];
  const pagination = data?.pagination;

  const getCategoryDisplayName = useCallback(
    (categoryValue: string) => {
      const categoryData = categoriesData.find((tab) => tab.value === categoryValue);
      if (categoryData) {
        return categoryData.label;
      }
      if (categoryValue === 'official') {
        return localize('com_agents_top_picks');
      }
      if (categoryValue === 'all') {
        return localize('com_agents_all_category');
      }
      return categoryValue.charAt(0).toUpperCase() + categoryValue.slice(1);
    },
    [categoriesData, localize],
  );

  const categorySummary = useMemo(() => {
    if (selectedCategories.length === 0) {
      return localize('com_agents_all_category');
    }

    return selectedCategories.map((value) => getCategoryDisplayName(value)).join(', ');
  }, [getCategoryDisplayName, localize, selectedCategories]);

  const range = useMemo(() => {
    if (!pagination || pagination.totalItems === 0) {
      return { start: 0, end: 0 };
    }

    return {
      start: (pagination.page - 1) * pagination.pageSize + 1,
      end: Math.min(pagination.page * pagination.pageSize, pagination.totalItems),
    };
  }, [pagination]);

  const liveAnnouncement = pagination
    ? localize('com_agents_pagination_loaded', {
        page: pagination.page,
        start: range.start.toLocaleString(),
        end: range.end.toLocaleString(),
        total: pagination.totalItems.toLocaleString(),
      })
    : localize('com_agents_grid_announcement', {
        count: currentAgents.length,
        category: categorySummary,
      });

  const handlePageChange = (page: number) => {
    if (!pagination) {
      return;
    }

    const nextPage = Math.max(1, Math.min(page, pagination.totalPages));
    if (nextPage === currentPage) {
      return;
    }

    onPageChange(nextPage);
  };

  if (error) {
    return (
      <ErrorDisplay
        error={error || 'Unknown error occurred'}
        onRetry={() => refetch()}
        context={{ searchQuery, category: categorySummary }}
      />
    );
  }

  if (isLoading) {
    return (
      <div className="flex justify-center py-12">
        <Spinner className="h-8 w-8 text-primary" />
      </div>
    );
  }

  if (currentAgents.length === 0) {
    return (
      <div
        className="py-12 text-center text-text-secondary"
        role="status"
        aria-live="polite"
        aria-label={
          searchQuery
            ? localize('com_agents_search_empty_heading')
            : localize('com_agents_empty_state_heading')
        }
      >
        <h3 className="mb-2 text-lg font-medium">{localize('com_agents_empty_state_heading')}</h3>
      </div>
    );
  }

  return (
    <div
      className="space-y-6"
      role="region"
      aria-label={localize('com_agents_grid_announcement', {
        count: currentAgents.length,
        category: categorySummary,
      })}
      aria-busy={isFetching}
    >
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>
      <div
        className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3"
        role="grid"
        aria-label={localize('com_agents_grid_announcement', {
          count: currentAgents.length,
          category: categorySummary,
        })}
      >
        {currentAgents.map((agent: t.Agent, index: number) => (
          <div key={`${agent.id}-${index}`} role="gridcell" className="flex">
            <AgentCard
              agent={agent}
              onSelect={onSelectAgent}
              onOpenChange={onAgentOpenChange}
              className="flex-1"
            />
          </div>
        ))}
      </div>
      {pagination && (
        <MarketplacePagination
          page={pagination.page}
          pageSize={pagination.pageSize}
          totalItems={pagination.totalItems}
          totalPages={pagination.totalPages}
          hasPreviousPage={pagination.hasPreviousPage}
          hasNextPage={pagination.hasNextPage}
          isLoading={isFetching}
          onPageChange={handlePageChange}
        />
      )}
    </div>
  );
};

export default AgentGrid;
