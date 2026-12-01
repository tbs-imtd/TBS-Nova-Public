import { useCallback, useMemo, useState } from 'react';
import debounce from 'lodash/debounce';
import type {
  AgentGovernanceStatus,
  AgentVisibility,
  TAdminAgentQueryParams,
} from 'librechat-data-provider';
import { parseOfficialFilter } from './utils';

type SortDirection = 'asc' | 'desc';
export type AgentSortField = NonNullable<TAdminAgentQueryParams['sortBy']>;

export default function useAgentTableState() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [visibilityFilter, setVisibilityFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [officialFilter, setOfficialFilter] = useState<string>('');
  const [providerFilter, setProviderFilter] = useState<string>('');
  const [modelFilter, setModelFilter] = useState<string>('');
  const [sortField, setSortField] = useState<AgentSortField>('updatedAt');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectAllMatching, setSelectAllMatching] = useState(false);
  const [expandedAgentId, setExpandedAgentId] = useState<string>('');

  const debouncedSetSearch = useMemo(
    () =>
      debounce((value: string) => {
        setDebouncedSearch(value);
        setPage(1);
      }, 300),
    [],
  );

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setSelectAllMatching(false);
  }, []);

  const handleSearchChange = useCallback(
    (value: string) => {
      setSearch(value);
      debouncedSetSearch(value);
      setSelectAllMatching(false);
    },
    [debouncedSetSearch],
  );

  const handleSort = useCallback((field: AgentSortField, direction: SortDirection) => {
    setSortField(field);
    setSortDirection(direction);
    setPage(1);
  }, []);

  const handlePageChange = useCallback((nextPage: number) => {
    setPage(nextPage);
  }, []);

  const handlePageSizeChange = useCallback((nextSize: number) => {
    setPageSize(nextSize);
    setPage(1);
  }, []);

  const toggleSelect = useCallback((id: string) => {
    setSelectAllMatching(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const toggleSelectAll = useCallback((agentIds: string[]) => {
    setSelectAllMatching(false);
    setSelectedIds((prev) => {
      const allSelected = agentIds.every((id) => prev.has(id));
      if (allSelected) {
        return new Set();
      }
      return new Set(agentIds);
    });
  }, []);

  const enableSelectAllMatching = useCallback(() => {
    setSelectAllMatching(true);
  }, []);

  const handleStatusFilter = useCallback((value: string) => {
    setStatusFilter(value);
    setPage(1);
    setSelectedIds(new Set());
    setSelectAllMatching(false);
  }, []);

  const handleVisibilityFilter = useCallback((value: string) => {
    setVisibilityFilter(value);
    setPage(1);
    setSelectedIds(new Set());
    setSelectAllMatching(false);
  }, []);

  const handleCategoryFilter = useCallback((value: string) => {
    setCategoryFilter(value);
    setPage(1);
    setSelectedIds(new Set());
    setSelectAllMatching(false);
  }, []);

  const handleOfficialFilter = useCallback((value: string) => {
    setOfficialFilter(value);
    setPage(1);
    setSelectedIds(new Set());
    setSelectAllMatching(false);
  }, []);

  const handleProviderFilter = useCallback((value: string) => {
    setProviderFilter(value);
    setPage(1);
    setSelectedIds(new Set());
    setSelectAllMatching(false);
  }, []);

  const handleModelFilter = useCallback((value: string) => {
    setModelFilter(value);
    setPage(1);
    setSelectedIds(new Set());
    setSelectAllMatching(false);
  }, []);

  const queryParams = useMemo(
    () => ({
      search: debouncedSearch.trim() || undefined,
      status: (statusFilter || undefined) as AgentGovernanceStatus | undefined,
      visibility: (visibilityFilter || undefined) as AgentVisibility | undefined,
      category: categoryFilter || undefined,
      official: parseOfficialFilter(officialFilter),
      provider: providerFilter.trim() || undefined,
      model: modelFilter.trim() || undefined,
      sortBy: sortField,
      order: sortDirection,
      page,
      limit: pageSize,
    }),
    [
      debouncedSearch,
      statusFilter,
      visibilityFilter,
      categoryFilter,
      officialFilter,
      providerFilter,
      modelFilter,
      sortField,
      sortDirection,
      page,
      pageSize,
    ],
  );

  return {
    search,
    handleSearchChange,
    statusFilter,
    setStatusFilter: handleStatusFilter,
    visibilityFilter,
    setVisibilityFilter: handleVisibilityFilter,
    categoryFilter,
    setCategoryFilter: handleCategoryFilter,
    officialFilter,
    setOfficialFilter: handleOfficialFilter,
    providerFilter,
    setProviderFilter: handleProviderFilter,
    modelFilter,
    setModelFilter: handleModelFilter,
    sortField,
    sortDirection,
    handleSort,
    page,
    pageSize,
    handlePageChange,
    handlePageSizeChange,
    selectedIds,
    toggleSelect,
    toggleSelectAll,
    clearSelection,
    selectAllMatching,
    enableSelectAllMatching,
    expandedAgentId,
    setExpandedAgentId,
    queryParams,
  };
}
