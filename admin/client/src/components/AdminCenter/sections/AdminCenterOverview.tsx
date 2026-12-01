import { useMemo, useState } from 'react';
import { useRecoilValue } from 'recoil';

import {
  AdminOverviewInsights,
  DateRangeSelector,
  adaptAdminOverviewAnalytics,
  formatCalendarDateKey,
  getDateRange,
} from '../components';
import type { DateRange } from '../components';
import { useGetAdminAnalyticsQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import store from '~/store';

export default function AdminCenterOverview() {
  const localize = useLocalize();
  const locale = useRecoilValue(store.lang) || 'en';
  const [dateRange, setDateRange] = useState<DateRange>(() => getDateRange('last7days'));

  const queryParams = useMemo(
    () => ({
      startDate: formatCalendarDateKey(dateRange.startDate),
      endDate: formatCalendarDateKey(dateRange.endDate),
    }),
    [dateRange.endDate, dateRange.startDate],
  );

  const analyticsQuery = useGetAdminAnalyticsQuery(queryParams);
  const viewModel = useMemo(
    () => adaptAdminOverviewAnalytics(analyticsQuery.data),
    [analyticsQuery.data],
  );
  const hasAnalyticsError = analyticsQuery.isError || Boolean(analyticsQuery.data && !viewModel);
  const retention = viewModel?.retention;
  const generatedAt = viewModel?.freshness.generatedAt;

  return (
    <div className="flex flex-col gap-3 text-sm text-text-primary">
      <div className="flex items-center justify-between gap-4 border-b border-border-light pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <h2 className="shrink-0 text-lg font-semibold tracking-tight text-text-primary">
            {localize('com_ui_admin_overview_usage_title')}
          </h2>
          <span className="h-4 border-l border-border-light" aria-hidden="true" />
          <div className="flex min-w-0 items-center gap-2 text-xs text-text-secondary">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${generatedAt ? 'bg-emerald-500' : 'bg-text-tertiary'}`}
            />
            <span className="truncate">
              {generatedAt
                ? localize('com_ui_admin_overview_updated_at', {
                    0: new Date(generatedAt).toLocaleString(locale, {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: viewModel?.timezone,
                    }),
                  })
                : localize('com_ui_admin_overview_toronto_time')}
            </span>
          </div>
        </div>
        <DateRangeSelector
          value={dateRange.preset}
          customStartDate={dateRange.preset === 'custom' ? dateRange.startDate : undefined}
          customEndDate={dateRange.preset === 'custom' ? dateRange.endDate : undefined}
          onChange={setDateRange}
        />
      </div>

      {hasAnalyticsError && (
        <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-4 text-sm text-red-700 dark:text-red-400">
          <div className="font-medium">{localize('com_ui_admin_overview_load_error_title')}</div>
          <div className="mt-1 text-xs">{localize('com_ui_admin_analytics_error')}</div>
        </div>
      )}

      {!hasAnalyticsError && (
        <AdminOverviewInsights
          viewModel={viewModel}
          isLoading={analyticsQuery.isLoading}
          locale={locale}
          retentionStatus={retention?.lastStatus ?? localize('com_ui_admin_overview_not_available')}
          retentionIsOverdue={retention?.isOverdue ?? false}
          retentionDays={retention?.standardConversationRetentionDays ?? null}
        />
      )}
    </div>
  );
}
