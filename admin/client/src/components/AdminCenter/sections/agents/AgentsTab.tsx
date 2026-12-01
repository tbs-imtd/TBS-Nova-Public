import { useCallback, useEffect, useMemo, useState } from 'react';
import { OGDialog, OGDialogTemplate, useToastContext } from '@librechat/client';
import type { TAdminAgentGovernanceUpdateRequest } from 'librechat-data-provider';
import {
  useAdminBulkMigrateAgentModelsMutation,
  useAdminUpdateAgentGovernanceMutation,
  useGetAdminAgentCategoriesQuery,
  useGetAdminAgentModelUsageQuery,
  useGetAdminAgentsQuery,
  useGetAdminModelPolicyCatalogueQuery,
} from '~/data-provider';
import BulkActionBar from '~/components/AdminCenter/components/BulkActionBar';
import TablePagination from '~/components/AdminCenter/components/TablePagination';
import { useLocalize } from '~/hooks';
import useAgentTableState from './useAgentTableState';
import AgentStatusSummary from './AgentStatusSummary';
import AgentFilterToolbar from './AgentFilterToolbar';
import AgentTable from './AgentTable';
import { providerLabel } from './utils';

import type { FilterOption } from '~/components/AdminCenter/components/TableFilters';
import type { BulkAction } from '~/components/AdminCenter/components/BulkActionBar';

export default function AgentsTab() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const [bulkConfirmAction, setBulkConfirmAction] = useState<{
    labelKey: string;
    payload: TAdminAgentGovernanceUpdateRequest;
  } | null>(null);
  const [isModelMigrationOpen, setIsModelMigrationOpen] = useState(false);
  const [destinationProvider, setDestinationProvider] = useState('');
  const [destinationModel, setDestinationModel] = useState('');

  const state = useAgentTableState();
  const categoriesQuery = useGetAdminAgentCategoriesQuery();
  const modelUsageQuery = useGetAdminAgentModelUsageQuery();
  const modelCatalogueQuery = useGetAdminModelPolicyCatalogueQuery();
  const updateGovernanceMutation = useAdminUpdateAgentGovernanceMutation();
  const migrateModelsMutation = useAdminBulkMigrateAgentModelsMutation();

  const listQuery = useGetAdminAgentsQuery(state.queryParams);
  const summaryQuery = useGetAdminAgentsQuery(
    {
      search: state.queryParams.search,
      visibility: state.queryParams.visibility,
      category: state.queryParams.category,
      official: state.queryParams.official,
      provider: state.queryParams.provider,
      model: state.queryParams.model,
      sortBy: 'updatedAt',
      order: 'desc',
      page: 1,
      limit: 1,
    },
    { staleTime: 30_000 },
  );

  const agents = useMemo(() => listQuery.data?.agents ?? [], [listQuery.data?.agents]);
  const totalItems = listQuery.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalItems / state.pageSize));
  const summaryCounts = useMemo(
    () => ({
      total: summaryQuery.data?.total ?? 0,
      draft: summaryQuery.data?.statusCounts?.draft ?? 0,
      published: summaryQuery.data?.statusCounts?.published ?? 0,
      in_review: summaryQuery.data?.statusCounts?.in_review ?? 0,
      disabled: summaryQuery.data?.statusCounts?.disabled ?? 0,
      archived: summaryQuery.data?.statusCounts?.archived ?? 0,
      deleted: summaryQuery.data?.statusCounts?.deleted ?? 0,
    }),
    [summaryQuery.data?.statusCounts, summaryQuery.data?.total],
  );

  const {
    setStatusFilter,
    setVisibilityFilter,
    setCategoryFilter,
    setOfficialFilter,
    setProviderFilter,
    setModelFilter,
    selectedIds,
    clearSelection,
    selectAllMatching,
    enableSelectAllMatching,
    providerFilter,
    modelFilter,
  } = state;

  /** Provider/model pairs agents actually use, so retired models stay selectable as a source. */
  const usedModelsByProvider = useMemo(() => {
    const grouped = new Map<string, FilterOption[]>();

    for (const entry of modelUsageQuery.data?.models ?? []) {
      const option = {
        value: entry.model,
        label: localize('com_ui_admin_agents_model_option', {
          model: entry.model,
          count: entry.count,
        }),
      };
      const existing = grouped.get(entry.provider);
      if (existing) {
        existing.push(option);
        continue;
      }
      grouped.set(entry.provider, [option]);
    }

    return grouped;
  }, [localize, modelUsageQuery.data?.models]);

  const providerFilterOptions = useMemo<FilterOption[]>(
    () =>
      Array.from(usedModelsByProvider.keys()).map((provider) => ({
        value: provider,
        label: providerLabel(provider),
      })),
    [usedModelsByProvider],
  );
  const modelFilterOptions = useMemo<FilterOption[]>(
    () => usedModelsByProvider.get(providerFilter.trim()) ?? [],
    [providerFilter, usedModelsByProvider],
  );

  const destinationModelsByProvider = useMemo(() => {
    const grouped = new Map<string, string[]>();

    for (const entry of modelCatalogueQuery.data?.catalogue.models ?? []) {
      if (entry.availability !== 'available') {
        continue;
      }

      const existing = grouped.get(entry.endpoint);
      if (existing) {
        existing.push(entry.model);
        continue;
      }
      grouped.set(entry.endpoint, [entry.model]);
    }

    return grouped;
  }, [modelCatalogueQuery.data?.catalogue.models]);
  const destinationProviders = useMemo(
    () =>
      Array.from(destinationModelsByProvider.keys()).sort((left, right) =>
        left.localeCompare(right),
      ),
    [destinationModelsByProvider],
  );
  const destinationOptionsResolved = modelCatalogueQuery.isFetched;
  const isLoadingDestinationOptions = modelCatalogueQuery.isLoading;
  const hasDestinationModels = destinationProviders.length > 0;
  const destinationModels = useMemo(
    () => (destinationProvider ? (destinationModelsByProvider.get(destinationProvider) ?? []) : []),
    [destinationModelsByProvider, destinationProvider],
  );

  const hasExactModelFilter = providerFilter.trim() !== '' && modelFilter.trim() !== '';
  const pageFullySelected = agents.length > 0 && agents.every((agent) => selectedIds.has(agent.id));
  const allMatchingSelected =
    selectAllMatching || (pageFullySelected && totalItems > 0 && totalItems <= agents.length);
  const canOfferSelectAllMatching =
    hasExactModelFilter && pageFullySelected && totalItems > agents.length && !selectAllMatching;
  const selectedCount = selectAllMatching ? totalItems : selectedIds.size;
  const canMigrateModel = selectedCount > 0;
  const migrateAllMatching = hasExactModelFilter && (selectAllMatching || allMatchingSelected);

  useEffect(() => {
    if (!isModelMigrationOpen) {
      return;
    }

    if (!destinationProvider && destinationProviders.length > 0) {
      setDestinationProvider(destinationProviders[0]);
    }
  }, [destinationProvider, destinationProviders, isModelMigrationOpen]);

  useEffect(() => {
    if (!destinationProvider) {
      setDestinationModel('');
      return;
    }

    const models = destinationModelsByProvider.get(destinationProvider) ?? [];
    if (!models.includes(destinationModel)) {
      setDestinationModel(models[0] ?? '');
    }
  }, [destinationModel, destinationModelsByProvider, destinationProvider]);

  const handleFilterChange = useCallback(
    (key: string, value: string) => {
      const handlers: Record<string, (v: string) => void> = {
        status: setStatusFilter,
        visibility: setVisibilityFilter,
        category: setCategoryFilter,
        official: setOfficialFilter,
        provider: (nextProvider: string) => {
          setProviderFilter(nextProvider);
          setModelFilter('');
        },
        model: setModelFilter,
      };
      handlers[key]?.(value);
    },
    [
      setStatusFilter,
      setVisibilityFilter,
      setCategoryFilter,
      setOfficialFilter,
      setProviderFilter,
      setModelFilter,
    ],
  );

  const handleStatusCardClick = useCallback(
    (statusValue: string) => {
      setStatusFilter(statusValue);
    },
    [setStatusFilter],
  );

  const executeBulkAction = useCallback(
    async (payload: TAdminAgentGovernanceUpdateRequest) => {
      const ids = Array.from(selectedIds);
      const results = await Promise.allSettled(
        ids.map((agentId) => updateGovernanceMutation.mutateAsync({ agentId, payload })),
      );

      const succeeded = results.filter((r) => r.status === 'fulfilled').length;
      const failed = results.filter((r) => r.status === 'rejected').length;

      if (failed === 0) {
        showToast({
          message: localize('com_ui_admin_agents_bulk_success', { count: succeeded }),
        });
      } else {
        showToast({
          message: localize('com_ui_admin_agents_bulk_partial', {
            succeeded,
            failed,
          }),
          status: 'warning',
        });
      }

      clearSelection();
      setBulkConfirmAction(null);
    },
    [selectedIds, clearSelection, updateGovernanceMutation, showToast, localize],
  );

  const executeModelMigration = useCallback(async () => {
    if (!canMigrateModel || !destinationProvider || !destinationModel) {
      return;
    }

    try {
      const result = await migrateModelsMutation.mutateAsync({
        destinationProvider,
        destinationModel,
        ...(migrateAllMatching
          ? {
              sourceProvider: providerFilter.trim(),
              sourceModel: modelFilter.trim(),
            }
          : { agentIds: Array.from(selectedIds) }),
      });

      if (result.failed === 0) {
        showToast({
          message: localize('com_ui_admin_agents_bulk_model_success', {
            count: result.succeeded,
            model: `${destinationProvider}/${destinationModel}`,
          }),
        });
        clearSelection();
      } else {
        showToast({
          message: localize('com_ui_admin_agents_bulk_model_partial', {
            succeeded: result.succeeded,
            failed: result.failed,
          }),
          status: 'warning',
        });
      }

      if (result.notificationErrors.length > 0) {
        showToast({
          message: localize('com_ui_admin_agents_bulk_model_notify_partial', {
            notified: result.ownersNotified,
            failed: result.notificationErrors.length,
          }),
          status: 'warning',
        });
      }

      setIsModelMigrationOpen(false);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : localize('com_ui_admin_agents_bulk_model_error');
      showToast({
        message,
        status: 'error',
      });
    }
  }, [
    canMigrateModel,
    clearSelection,
    destinationModel,
    destinationProvider,
    localize,
    migrateAllMatching,
    migrateModelsMutation,
    modelFilter,
    providerFilter,
    selectedIds,
    showToast,
  ]);

  const bulkActions: BulkAction[] = useMemo(() => {
    const actions: BulkAction[] = selectAllMatching
      ? []
      : [
          {
            key: 'publish',
            labelKey: 'com_ui_admin_agents_publish',
            variant: 'submit' as const,
            onClick: () =>
              setBulkConfirmAction({
                labelKey: 'com_ui_admin_agents_publish_marketplace',
                payload: {
                  status: 'published',
                  visibility: 'marketplace',
                  disabledReason: null,
                },
              }),
          },
          {
            key: 'disable',
            labelKey: 'com_ui_admin_agents_disable',
            variant: 'destructive' as const,
            onClick: () =>
              setBulkConfirmAction({
                labelKey: 'com_ui_admin_agents_disable',
                payload: { status: 'disabled' },
              }),
          },
          {
            key: 'archive',
            labelKey: 'com_ui_admin_agents_archive',
            variant: 'secondary' as const,
            onClick: () =>
              setBulkConfirmAction({
                labelKey: 'com_ui_admin_agents_archive',
                payload: { status: 'archived' },
              }),
          },
        ];

    if (canMigrateModel) {
      actions.unshift({
        key: 'migrate-model',
        labelKey: 'com_ui_admin_agents_bulk_change_model',
        variant: 'submit' as const,
        isLoading: migrateModelsMutation.isLoading,
        onClick: () => setIsModelMigrationOpen(true),
      });
    }

    return actions;
  }, [canMigrateModel, migrateModelsMutation.isLoading, selectAllMatching]);

  const filters = useMemo(
    () => ({
      status: state.statusFilter,
      visibility: state.visibilityFilter,
      category: state.categoryFilter,
      official: state.officialFilter,
      provider: providerFilter,
      model: modelFilter,
    }),
    [
      state.statusFilter,
      state.visibilityFilter,
      state.categoryFilter,
      state.officialFilter,
      providerFilter,
      modelFilter,
    ],
  );

  return (
    <div className="space-y-4">
      <AgentStatusSummary
        counts={summaryCounts}
        activeStatus={state.statusFilter}
        onStatusClick={handleStatusCardClick}
        isLoading={summaryQuery.isLoading}
      />

      <AgentFilterToolbar
        search={state.search}
        onSearchChange={state.handleSearchChange}
        filters={filters}
        onFilterChange={handleFilterChange}
        categories={categoriesQuery.data ?? []}
        providerOptions={providerFilterOptions}
        modelOptions={modelFilterOptions}
        isLoading={listQuery.isLoading}
      />

      <div className="flex items-center justify-between text-xs text-text-secondary">
        <span>{localize('com_ui_admin_agents_total', { count: totalItems })}</span>
      </div>

      {canOfferSelectAllMatching && (
        <div className="rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm text-text-secondary">
          {localize('com_ui_admin_agents_select_page_hint', { count: agents.length })}{' '}
          <button
            type="button"
            onClick={enableSelectAllMatching}
            className="font-medium text-gc-navy underline-offset-2 hover:underline"
          >
            {localize('com_ui_admin_agents_select_all_matching', { count: totalItems })}
          </button>
        </div>
      )}

      {selectAllMatching && (
        <div className="rounded-lg border border-gc-navy/30 bg-gc-navy/5 px-3 py-2 text-sm text-text-primary">
          {localize('com_ui_admin_agents_all_matching_selected', { count: totalItems })}
        </div>
      )}

      <AgentTable
        agents={agents}
        isLoading={listQuery.isLoading}
        sortField={state.sortField}
        sortDirection={state.sortDirection}
        onSort={state.handleSort}
        selectedIds={
          selectAllMatching ? new Set(agents.map((agent) => agent.id)) : state.selectedIds
        }
        onToggleSelect={state.toggleSelect}
        onToggleSelectAll={state.toggleSelectAll}
        expandedAgentId={state.expandedAgentId}
        onExpand={state.setExpandedAgentId}
      />

      <TablePagination
        page={state.page}
        totalPages={totalPages}
        totalItems={totalItems}
        pageSize={state.pageSize}
        onPageChange={state.handlePageChange}
        onPageSizeChange={state.handlePageSizeChange}
        isLoading={listQuery.isLoading}
      />

      <BulkActionBar
        selectedCount={selectedCount}
        actions={bulkActions}
        onClear={state.clearSelection}
      />

      <OGDialog
        open={bulkConfirmAction !== null}
        onOpenChange={(open) => {
          if (!open) {
            setBulkConfirmAction(null);
          }
        }}
      >
        <OGDialogTemplate
          title={localize('com_ui_admin_agents_bulk_confirm_title')}
          description={localize('com_ui_admin_agents_bulk_confirm_message', {
            count: state.selectedIds.size,
            action: bulkConfirmAction
              ? localize(bulkConfirmAction.labelKey as Parameters<typeof localize>[0])
              : '',
          })}
          main={
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setBulkConfirmAction(null)}
                className="rounded-lg px-4 py-2 text-sm text-text-secondary hover:bg-surface-hover"
              >
                {localize('com_ui_cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (bulkConfirmAction) {
                    executeBulkAction(bulkConfirmAction.payload);
                  }
                }}
                className="rounded-lg bg-gc-navy px-4 py-2 text-sm font-medium text-white hover:bg-gc-navy-light"
              >
                {localize('com_ui_confirm')}
              </button>
            </div>
          }
        />
      </OGDialog>

      <OGDialog
        open={isModelMigrationOpen}
        onOpenChange={(open) => {
          if (!open) {
            setIsModelMigrationOpen(false);
          }
        }}
      >
        <OGDialogTemplate
          title={localize('com_ui_admin_agents_bulk_change_model_title')}
          description={localize('com_ui_admin_agents_bulk_change_model_message', {
            count: selectedCount,
          })}
          main={
            <div className="space-y-4">
              <p className="text-sm text-text-secondary">
                {localize('com_ui_admin_agents_bulk_change_model_help')}
              </p>
              {isLoadingDestinationOptions && (
                <p className="text-sm text-text-secondary">{localize('com_ui_loading')}</p>
              )}
              {destinationOptionsResolved && !hasDestinationModels && (
                <div
                  role="alert"
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-700/40 dark:bg-amber-950/30 dark:text-amber-100"
                >
                  {localize('com_ui_admin_agents_destination_none')}
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-xs text-text-secondary">
                  {localize('com_ui_admin_agents_destination_provider')}
                  <select
                    value={destinationProvider}
                    onChange={(event) => setDestinationProvider(event.target.value)}
                    className="rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary"
                    disabled={isLoadingDestinationOptions || !hasDestinationModels}
                  >
                    {destinationProviders.map((provider) => (
                      <option key={provider} value={provider}>
                        {providerLabel(provider)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs text-text-secondary">
                  {localize('com_ui_admin_agents_destination_model')}
                  <select
                    value={destinationModel}
                    onChange={(event) => setDestinationModel(event.target.value)}
                    className="rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary"
                    disabled={isLoadingDestinationOptions || destinationModels.length === 0}
                  >
                    {destinationModels.map((model) => (
                      <option key={model} value={model}>
                        {model}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModelMigrationOpen(false)}
                  className="rounded-lg px-4 py-2 text-sm text-text-secondary hover:bg-surface-hover"
                >
                  {localize('com_ui_cancel')}
                </button>
                <button
                  type="button"
                  onClick={executeModelMigration}
                  disabled={
                    isLoadingDestinationOptions ||
                    !hasDestinationModels ||
                    !destinationProvider ||
                    !destinationModel ||
                    migrateModelsMutation.isLoading ||
                    (destinationProvider === providerFilter.trim() &&
                      destinationModel === modelFilter.trim())
                  }
                  className="rounded-lg bg-gc-navy px-4 py-2 text-sm font-medium text-white hover:bg-gc-navy-light disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {localize('com_ui_confirm')}
                </button>
              </div>
            </div>
          }
        />
      </OGDialog>
    </div>
  );
}
