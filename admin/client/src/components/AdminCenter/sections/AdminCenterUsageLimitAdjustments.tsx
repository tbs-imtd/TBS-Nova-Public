import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, Spinner, useToastContext } from '@librechat/client';
import { MAX_USAGE_RESETS_PER_MONTH } from 'librechat-data-provider';
import type {
  TUsageLimitAdjustmentAction,
  TUsageLimitAdjustmentOutcome,
  TUsageLimitAdjustmentSummary,
} from 'librechat-data-provider';
import {
  useGetAdminUsageLimitAdjustmentQuery,
  useGetAdminUsageLimitAdjustmentConfigQuery,
  useGetAdminUsageLimitAdjustmentsQuery,
  useAdminUpdateUsageLimitAdjustmentConfigMutation,
} from '~/data-provider';
import { useLocalize } from '~/hooks';

type OutcomeFilter = 'all' | TUsageLimitAdjustmentOutcome;
type ActionFilter = 'all' | TUsageLimitAdjustmentAction;

const formatDate = (value: string) =>
  new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));

const formatNumber = (value: number | null) =>
  value === null ? '—' : new Intl.NumberFormat().format(value);

function MonthlyResetLimitConfig() {
  const localize = useLocalize();
  const { showToast } = useToastContext();
  const configQuery = useGetAdminUsageLimitAdjustmentConfigQuery();
  const updateMutation = useAdminUpdateUsageLimitAdjustmentConfigMutation();
  const [draftValue, setDraftValue] = useState('');

  useEffect(() => {
    if (configQuery.data) {
      setDraftValue(String(configQuery.data.maxUsageResetsPerMonth));
    }
  }, [configQuery.data]);

  const parsedValue = Number(draftValue);
  const isValid =
    Number.isInteger(parsedValue) && parsedValue >= 1 && parsedValue <= MAX_USAGE_RESETS_PER_MONTH;
  const isDirty =
    configQuery.data != null &&
    String(configQuery.data.maxUsageResetsPerMonth) !== draftValue.trim();

  const handleSave = () => {
    if (!isValid) {
      return;
    }

    updateMutation.mutate(
      { maxUsageResetsPerMonth: parsedValue },
      {
        onSuccess: () => {
          showToast({
            status: 'success',
            message: localize('com_ui_admin_usage_requests_config_saved'),
          });
        },
        onError: () => {
          showToast({
            status: 'error',
            message: localize('com_ui_admin_usage_requests_config_save_error'),
          });
        },
      },
    );
  };

  return (
    <section className="bg-surface-secondary/40 rounded-xl border border-border-light p-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_14rem] lg:items-end">
        <div className="max-w-3xl">
          <h3 className="text-sm font-semibold text-text-primary">
            {localize('com_ui_admin_usage_requests_config_title')}
          </h3>
          <p id="monthly-reset-limit-description" className="mt-1 text-sm text-text-secondary">
            {localize('com_ui_admin_usage_requests_config_description')}
          </p>
        </div>
        <div>
          <label
            htmlFor="monthly-reset-limit"
            className="mb-1 block text-sm font-medium text-text-primary"
          >
            {localize('com_ui_admin_usage_requests_config_label')}
          </label>
          <div className="flex gap-2">
            <Input
              id="monthly-reset-limit"
              type="number"
              min="1"
              max={String(MAX_USAGE_RESETS_PER_MONTH)}
              step="1"
              value={draftValue}
              onChange={(event) => setDraftValue(event.target.value)}
              disabled={configQuery.isLoading || updateMutation.isLoading}
              aria-describedby="monthly-reset-limit-description monthly-reset-limit-help"
              aria-invalid={draftValue.length > 0 && !isValid}
            />
            <Button
              type="button"
              variant="submit"
              onClick={handleSave}
              disabled={configQuery.isLoading || updateMutation.isLoading || !isDirty || !isValid}
            >
              {updateMutation.isLoading ? <Spinner className="h-4 w-4" /> : localize('com_ui_save')}
            </Button>
          </div>
          <p id="monthly-reset-limit-help" className="mt-1 text-xs text-text-secondary">
            {localize('com_ui_admin_usage_requests_config_help', {
              max: MAX_USAGE_RESETS_PER_MONTH,
            })}
          </p>
        </div>
      </div>
      {configQuery.isError && (
        <p className="mt-3 text-sm text-red-700" role="alert">
          {localize('com_ui_admin_usage_requests_config_load_error')}
        </p>
      )}
      {configQuery.data?.updatedAt && (
        <p className="mt-3 text-xs text-text-secondary">
          {localize('com_ui_admin_usage_requests_config_updated', {
            date: formatDate(configQuery.data.updatedAt),
          })}
        </p>
      )}
    </section>
  );
}

export default function AdminCenterUsageLimitAdjustments() {
  const localize = useLocalize();
  const detailHeadingRef = useRef<HTMLHeadingElement>(null);
  const [outcome, setOutcome] = useState<OutcomeFilter>('all');
  const [action, setAction] = useState<ActionFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [cursors, setCursors] = useState<Array<string | undefined>>([undefined]);
  const queryParams = useMemo(
    () => ({
      limit: 25,
      cursor: cursors[pageIndex],
      outcome: outcome === 'all' ? undefined : outcome,
      action: action === 'all' ? undefined : action,
    }),
    [action, cursors, outcome, pageIndex],
  );
  const listQuery = useGetAdminUsageLimitAdjustmentsQuery(queryParams);
  const detailQuery = useGetAdminUsageLimitAdjustmentQuery(selectedId);
  const requests = listQuery.data?.requests ?? [];
  const selectedRequest = detailQuery.data?.request;

  useEffect(() => {
    if (selectedRequest?.id === selectedId) {
      detailHeadingRef.current?.focus();
    }
  }, [selectedId, selectedRequest]);

  const resetPagination = () => {
    setPageIndex(0);
    setCursors([undefined]);
    setSelectedId(null);
  };

  const selectOutcome = (value: OutcomeFilter) => {
    setOutcome(value);
    resetPagination();
  };

  const selectAction = (value: ActionFilter) => {
    setAction(value);
    resetPagination();
  };

  const nextPage = () => {
    const nextCursor = listQuery.data?.nextCursor;
    if (!nextCursor) {
      return;
    }
    setCursors((current) => [...current.slice(0, pageIndex + 1), nextCursor]);
    setPageIndex((current) => current + 1);
    setSelectedId(null);
  };

  const previousPage = () => {
    setPageIndex((current) => Math.max(0, current - 1));
    setSelectedId(null);
  };

  const getUserLabel = (request: TUsageLimitAdjustmentSummary) =>
    request.user.name || request.user.email || request.user.id;

  const getActionLabel = (request: TUsageLimitAdjustmentSummary) => {
    if (request.resetUsage && request.upgradeToPro) {
      return localize('com_ui_admin_usage_requests_action_both');
    }
    return request.resetUsage
      ? localize('com_ui_admin_usage_requests_action_reset')
      : localize('com_ui_admin_usage_requests_action_upgrade');
  };

  return (
    <div className="space-y-5">
      <header>
        <h2 className="text-xl font-semibold text-text-primary">
          {localize('com_ui_admin_usage_requests')}
        </h2>
        <p className="mt-1 text-sm text-text-secondary">
          {localize('com_ui_admin_usage_requests_description')}
        </p>
      </header>

      <MonthlyResetLimitConfig />

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1 text-sm font-medium text-text-primary">
          <span>{localize('com_ui_admin_usage_requests_filter_outcome')}</span>
          <select
            value={outcome}
            onChange={(event) => selectOutcome(event.target.value as OutcomeFilter)}
            className="w-full rounded-lg border border-border-medium bg-surface-primary px-3 py-2"
          >
            <option value="all">{localize('com_ui_admin_usage_requests_filter_all')}</option>
            <option value="processing">
              {localize('com_ui_admin_usage_requests_outcome_processing')}
            </option>
            <option value="applied">
              {localize('com_ui_admin_usage_requests_outcome_applied')}
            </option>
            <option value="failed">{localize('com_ui_admin_usage_requests_outcome_failed')}</option>
          </select>
        </label>
        <label className="space-y-1 text-sm font-medium text-text-primary">
          <span>{localize('com_ui_admin_usage_requests_filter_action')}</span>
          <select
            value={action}
            onChange={(event) => selectAction(event.target.value as ActionFilter)}
            className="w-full rounded-lg border border-border-medium bg-surface-primary px-3 py-2"
          >
            <option value="all">{localize('com_ui_admin_usage_requests_filter_all')}</option>
            <option value="reset_usage">
              {localize('com_ui_admin_usage_requests_action_reset')}
            </option>
            <option value="upgrade_to_pro">
              {localize('com_ui_admin_usage_requests_action_upgrade')}
            </option>
          </select>
        </label>
      </div>

      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(20rem,2fr)]">
        <section
          aria-label={localize('com_ui_admin_usage_requests_list')}
          className="min-w-0 overflow-hidden rounded-xl border border-border-light"
        >
          {listQuery.isLoading && (
            <div className="flex min-h-48 items-center justify-center">
              <Spinner />
              <span className="sr-only">{localize('com_ui_loading')}</span>
            </div>
          )}
          {!listQuery.isLoading && listQuery.isError && (
            <p className="p-5 text-sm text-red-700" role="alert">
              {localize('com_ui_admin_usage_requests_load_error')}
            </p>
          )}
          {!listQuery.isLoading && !listQuery.isError && requests.length === 0 && (
            <p className="p-5 text-sm text-text-secondary">
              {localize('com_ui_admin_usage_requests_empty')}
            </p>
          )}
          {!listQuery.isLoading && !listQuery.isError && requests.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="bg-surface-secondary text-text-secondary">
                  <tr>
                    <th className="px-4 py-3 font-medium" scope="col">
                      {localize('com_ui_admin_usage_requests_requestor')}
                    </th>
                    <th className="px-4 py-3 font-medium" scope="col">
                      {localize('com_ui_admin_usage_requests_action')}
                    </th>
                    <th className="px-4 py-3 font-medium" scope="col">
                      {localize('com_ui_admin_usage_requests_outcome')}
                    </th>
                    <th className="px-4 py-3 font-medium" scope="col">
                      {localize('com_ui_admin_usage_requests_submitted')}
                    </th>
                    <th className="px-4 py-3 font-medium" scope="col">
                      <span className="sr-only">
                        {localize('com_ui_admin_usage_requests_view')}
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-light">
                  {requests.map((request) => (
                    <tr key={request.id} className="text-text-primary">
                      <td className="px-4 py-3">
                        <span className="block font-medium">{getUserLabel(request)}</span>
                        {request.user.email && request.user.name ? (
                          <span className="block text-xs text-text-secondary">
                            {request.user.email}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">{getActionLabel(request)}</td>
                      <td className="px-4 py-3">
                        {localize(`com_ui_admin_usage_requests_outcome_${request.outcome}`)}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        {formatDate(request.createdAt)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedId(request.id)}
                          className="rounded-lg border border-border-medium px-3 py-1.5 font-medium hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
                          aria-label={localize('com_ui_admin_usage_requests_view_for', {
                            user: getUserLabel(request),
                          })}
                        >
                          {localize('com_ui_admin_usage_requests_view')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <nav
            aria-label={localize('com_ui_admin_usage_requests_pagination')}
            className="flex items-center justify-between border-t border-border-light px-4 py-3"
          >
            <button
              type="button"
              onClick={previousPage}
              disabled={pageIndex === 0 || listQuery.isFetching}
              className="rounded-lg border border-border-medium px-3 py-1.5 text-sm disabled:opacity-50"
            >
              {localize('com_ui_prev')}
            </button>
            <span className="text-sm text-text-secondary">
              {localize('com_ui_admin_usage_requests_page', { page: pageIndex + 1 })}
            </span>
            <button
              type="button"
              onClick={nextPage}
              disabled={!listQuery.data?.nextCursor || listQuery.isFetching}
              className="rounded-lg border border-border-medium px-3 py-1.5 text-sm disabled:opacity-50"
            >
              {localize('com_ui_next')}
            </button>
          </nav>
        </section>

        <section
          aria-live="polite"
          className="rounded-xl border border-border-light bg-surface-secondary p-5"
        >
          {!selectedId && (
            <p className="text-sm text-text-secondary">
              {localize('com_ui_admin_usage_requests_select')}
            </p>
          )}
          {selectedId && detailQuery.isLoading && (
            <div className="flex min-h-32 items-center justify-center">
              <Spinner />
              <span className="sr-only">{localize('com_ui_loading')}</span>
            </div>
          )}
          {selectedId && !detailQuery.isLoading && (detailQuery.isError || !selectedRequest) && (
            <p className="text-sm text-red-700" role="alert">
              {localize('com_ui_admin_usage_requests_detail_error')}
            </p>
          )}
          {selectedId && !detailQuery.isLoading && !detailQuery.isError && selectedRequest && (
            <div className="space-y-5">
              <div>
                <h3
                  ref={detailHeadingRef}
                  tabIndex={-1}
                  className="text-lg font-semibold text-text-primary focus:outline-none"
                >
                  {localize('com_ui_admin_usage_requests_detail')}
                </h3>
                <p className="mt-1 text-sm text-text-secondary">{getUserLabel(selectedRequest)}</p>
              </div>

              <div>
                <h4 className="text-sm font-semibold text-text-primary">
                  {localize('com_ui_admin_usage_requests_justification')}
                </h4>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm text-text-primary">
                  {selectedRequest.justification}
                </p>
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
                <dt className="text-text-secondary">
                  {localize('com_ui_admin_usage_requests_action')}
                </dt>
                <dd className="text-text-primary">{getActionLabel(selectedRequest)}</dd>
                <dt className="text-text-secondary">
                  {localize('com_ui_admin_usage_requests_outcome')}
                </dt>
                <dd className="text-text-primary">
                  {localize(`com_ui_admin_usage_requests_outcome_${selectedRequest.outcome}`)}
                </dd>
                <dt className="text-text-secondary">
                  {localize('com_ui_admin_usage_requests_submitted')}
                </dt>
                <dd className="text-text-primary">{formatDate(selectedRequest.createdAt)}</dd>
                <dt className="text-text-secondary">
                  {localize('com_ui_admin_usage_requests_previous_account')}
                </dt>
                <dd className="text-text-primary">{selectedRequest.previousAccountType}</dd>
                <dt className="text-text-secondary">
                  {localize('com_ui_admin_usage_requests_new_account')}
                </dt>
                <dd className="text-text-primary">{selectedRequest.newAccountType ?? '—'}</dd>
                <dt className="text-text-secondary">
                  {localize('com_ui_admin_usage_requests_previous_usage')}
                </dt>
                <dd className="text-text-primary">{formatNumber(selectedRequest.previousUsage)}</dd>
                <dt className="text-text-secondary">
                  {localize('com_ui_admin_usage_requests_new_usage')}
                </dt>
                <dd className="text-text-primary">{formatNumber(selectedRequest.newUsage)}</dd>
                <dt className="text-text-secondary">
                  {localize('com_ui_admin_usage_requests_previous_quota')}
                </dt>
                <dd className="text-text-primary">{formatNumber(selectedRequest.previousQuota)}</dd>
                <dt className="text-text-secondary">
                  {localize('com_ui_admin_usage_requests_new_quota')}
                </dt>
                <dd className="text-text-primary">{formatNumber(selectedRequest.newQuota)}</dd>
                {selectedRequest.failureCode ? (
                  <>
                    <dt className="text-text-secondary">
                      {localize('com_ui_admin_usage_requests_failure_code')}
                    </dt>
                    <dd className="break-all text-text-primary">{selectedRequest.failureCode}</dd>
                  </>
                ) : null}
              </dl>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
