import { useMemo } from 'react';
import { Activity, AlertTriangle, ArrowRight, CheckCircle2, Database, Info } from 'lucide-react';
import {
  Area,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button } from '@librechat/client';
import type { FinOpsPolicySettings, TAdminFinOpsOverview } from 'librechat-data-provider';
import { useGetAdminUsersQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import {
  FINOPS_COLORS,
  buildForecast,
  formatCAD,
  formatCompactCAD,
  formatDate,
  formatTokens,
} from './finOpsUtils';

type Props = {
  data?: TAdminFinOpsOverview;
  isLoading: boolean;
  isCurrentMonth: boolean;
  policySettings?: FinOpsPolicySettings;
  onOpenInvestigate: () => void;
  onOpenManage: () => void;
};

function OverviewSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true">
      <div className="h-[330px] animate-pulse rounded-xl bg-surface-secondary" />
      <div className="grid grid-cols-3 gap-3">
        <div className="h-56 animate-pulse rounded-xl bg-surface-secondary" />
        <div className="h-56 animate-pulse rounded-xl bg-surface-secondary" />
        <div className="h-56 animate-pulse rounded-xl bg-surface-secondary" />
      </div>
    </div>
  );
}

const getEnvelopeBarClass = (utilization: number): string => {
  if (utilization > 100) {
    return 'bg-red-600';
  }
  return utilization >= 80 ? 'bg-amber-500' : 'bg-blue-600';
};

const formatDuration = (durationMs: number): string => {
  if (durationMs < 1000) {
    return `${durationMs.toFixed(0)} ms`;
  }
  return `${(durationMs / 1000).toFixed(2)} s`;
};

export default function FinOpsOverviewTab({
  data,
  isLoading,
  isCurrentMonth,
  policySettings,
  onOpenInvestigate,
  onOpenManage,
}: Props) {
  const localize = useLocalize();
  const usersQuery = useGetAdminUsersQuery({
    page: 1,
    limit: 1,
    sortField: 'name',
    sortDirection: 'asc',
  });
  const forecast = useMemo(() => buildForecast(data, isCurrentMonth), [data, isCurrentMonth]);
  const periodLabel = localize(
    isCurrentMonth ? 'com_ui_admin_finops_mtd' : 'com_ui_admin_finops_selected_period',
  );
  const billable = data?.byUsageType.find((item) => item.usageType === 'billable');
  const ptu = data?.byUsageType.find((item) => item.usageType === 'ptu');
  const usageChart = [
    {
      color: FINOPS_COLORS.blue,
      name: localize('com_ui_admin_finops_billable'),
      value: billable?.tokens ?? 0,
    },
    {
      color: FINOPS_COLORS.green,
      name: localize('com_ui_admin_finops_ptu_backed'),
      value: ptu?.tokens ?? 0,
    },
  ].filter((item) => item.value > 0);
  const usageTrend = data?.dailyUsageTrend ?? [];
  const comparisonDirection = (data?.comparison.changePercentage ?? 0) <= 0 ? 'down' : 'up';
  const accountTypeCounts = usersQuery.data?.accountTypeCounts ?? {};
  const tierHealth = (['plus', 'pro'] as const).map((tierKey) => {
    const label = tierKey === 'plus' ? 'Plus' : 'Pro';
    const actual =
      data?.byAccountType.find((item) => item.type.toLowerCase() === tierKey)?.spendCAD ?? 0;
    const registeredUsers = accountTypeCounts[label] ?? accountTypeCounts[tierKey] ?? 0;
    const perUserBudget = policySettings?.tiers[tierKey].monthlyBudgetCAD ?? null;
    const envelope = perUserBudget == null ? null : perUserBudget * registeredUsers;
    const utilization =
      isCurrentMonth && envelope != null && envelope > 0 ? (actual / envelope) * 100 : 0;
    return { actual, envelope, label, registeredUsers, utilization };
  });
  const crossedAlertThreshold = isCurrentMonth
    ? policySettings?.alerts.thresholdsPercent.reduce<number | null>(
        (highest, threshold) =>
          threshold <= (data?.budgetUtilization ?? 0) && (highest == null || threshold > highest)
            ? threshold
            : highest,
        null,
      )
    : null;
  const forecastOverrun =
    isCurrentMonth &&
    policySettings?.alerts.forecastOverrunEnabled === true &&
    data?.budgetCAD != null &&
    data.projectedMonthEndCAD > data.budgetCAD;
  const organizationBudgetDisplay = (() => {
    if (data?.budgetCAD != null) {
      return formatCAD(data.budgetCAD);
    }
    return policySettings ? localize('com_ui_admin_finops_unlimited') : '—';
  })();
  const getTierBudgetLabel = (tier: (typeof tierHealth)[number]): string => {
    if (!isCurrentMonth) {
      return localize('com_ui_admin_finops_selected_period_actual');
    }
    if (tier.envelope == null) {
      return localize(
        policySettings ? 'com_ui_admin_finops_unlimited' : 'com_ui_admin_finops_no_budget_set',
      );
    }
    return localize('com_ui_admin_finops_tier_envelope_utilization', {
      actual: formatCAD(tier.actual),
      budget: formatCAD(tier.envelope),
      utilization: tier.utilization.toFixed(1),
    });
  };
  const serviceUsage = data?.serviceUsage;
  const measuredCoverage =
    serviceUsage?.coverage.find((item) => item.coverage === 'measured')?.percentage ?? 0;
  const largestOperationCount = Math.max(
    1,
    ...(serviceUsage?.byOperation.map((operation) => operation.events) ?? []),
  );
  const getOperationLabel = (operation: string): string => {
    const labels: Record<string, string> = {
      query_single_file: localize('com_ui_admin_finops_rag_single_query'),
      query_multiple_files: localize('com_ui_admin_finops_rag_multi_query'),
      upload_embed: localize('com_ui_admin_finops_rag_upload'),
      upload_embed_local: localize('com_ui_admin_finops_rag_local_upload'),
      upload_embed_upload: localize('com_ui_admin_finops_rag_upload'),
      execute_code: localize('com_ui_admin_finops_code_execute'),
      read_file: localize('com_ui_admin_finops_code_read_file'),
      write_file: localize('com_ui_admin_finops_code_write_file'),
    };
    return labels[operation] ?? operation;
  };
  const getServiceCoverageLabel = (
    service: NonNullable<TAdminFinOpsOverview['serviceUsage']>['services'][number],
  ): string => {
    if (service.coverage === 'measured') {
      return localize('com_ui_admin_finops_events_count', { count: service.events });
    }
    if (service.coverage === 'adapter_unavailable') {
      return localize('com_ui_admin_finops_adapter_pending');
    }
    return localize('com_ui_admin_finops_awaiting_service_events');
  };

  if (isLoading) {
    return <OverviewSkeleton />;
  }

  return (
    <div className="space-y-3">
      <section className="rounded-xl border border-border-light bg-surface-primary p-4">
        <div className="flex items-start justify-between gap-6">
          <div>
            <h3 className="text-base font-semibold text-text-primary">
              {localize('com_ui_admin_finops_financial_health')}
            </h3>
            <p className="mt-0.5 text-xs text-text-secondary">
              {localize('com_ui_admin_finops_ledger_actuals')}
            </p>
          </div>
          {data?.budgetCAD == null && (
            <Button variant="outline" size="sm" onClick={onOpenManage}>
              {localize(
                policySettings
                  ? 'com_ui_admin_finops_manage_envelopes'
                  : 'com_ui_admin_finops_configure_budget',
              )}
            </Button>
          )}
        </div>

        <div className="mt-4 grid grid-cols-5 divide-x divide-border-light border-y border-border-light py-3">
          <div className="px-3 first:pl-0">
            <div className="text-[11px] font-medium uppercase tracking-wide text-text-secondary">
              {localize(
                isCurrentMonth
                  ? 'com_ui_admin_finops_month_to_date_actual'
                  : 'com_ui_admin_finops_selected_period_actual',
              )}
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-text-primary">
              {formatCAD(data?.totalSpendCAD ?? 0)}
            </div>
          </div>
          <div className="px-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-text-secondary">
              {localize(
                isCurrentMonth
                  ? 'com_ui_admin_finops_projected_month_end'
                  : 'com_ui_admin_finops_average_business_day',
              )}
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-text-primary">
              {formatCAD(
                isCurrentMonth ? (data?.projectedMonthEndCAD ?? 0) : (data?.burnRateCAD ?? 0),
              )}
            </div>
          </div>
          <div className="px-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-text-secondary">
              {localize('com_ui_admin_finops_organization_budget')}
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-text-primary">
              {organizationBudgetDisplay}
            </div>
          </div>
          <div className="px-3">
            <div className="text-[11px] font-medium uppercase tracking-wide text-text-secondary">
              {localize('com_ui_admin_finops_active_users')}
            </div>
            <div className="mt-1 text-2xl font-semibold tabular-nums text-text-primary">
              {data?.activeUsers.toLocaleString('en-CA') ?? 0}
            </div>
          </div>
          <div className="px-3 pr-0">
            <div className="text-[11px] font-medium uppercase tracking-wide text-text-secondary">
              {localize('com_ui_admin_finops_vs_comparison')}
            </div>
            <div
              className={cn(
                'mt-1 text-2xl font-semibold tabular-nums',
                comparisonDirection === 'down' ? 'text-emerald-600' : 'text-amber-600',
              )}
            >
              {comparisonDirection === 'down' ? '↓' : '↑'}{' '}
              {Math.abs(data?.comparison.changePercentage ?? 0).toFixed(1)}%
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_220px] gap-5">
          <div>
            <div className="mb-2 flex items-center gap-4 text-xs text-text-secondary">
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-5 bg-[#26374a]" />
                {localize('com_ui_admin_finops_actual')}
              </span>
              {isCurrentMonth && (
                <span className="flex items-center gap-1.5">
                  <span className="h-0.5 w-5 border-t-2 border-dashed border-blue-600" />
                  {localize('com_ui_admin_finops_forecast')}
                </span>
              )}
            </div>
            <ResponsiveContainer width="100%" height={210}>
              <ComposedChart data={forecast} margin={{ top: 6, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="var(--border-light)"
                  vertical={false}
                />
                <XAxis
                  dataKey="date"
                  tickFormatter={formatDate}
                  tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                  axisLine={false}
                  tickLine={false}
                  minTickGap={28}
                />
                <YAxis
                  tickFormatter={formatCompactCAD}
                  tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                  axisLine={false}
                  tickLine={false}
                  width={50}
                />
                <Tooltip
                  labelFormatter={(label) => formatDate(String(label))}
                  formatter={(value) => formatCAD(Number(value))}
                  contentStyle={{
                    background: 'var(--surface-primary)',
                    border: '1px solid var(--border-light)',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Area
                  dataKey="actual"
                  stroke={FINOPS_COLORS.navy}
                  fill={FINOPS_COLORS.blueLight}
                  fillOpacity={0.2}
                  strokeWidth={2.5}
                  connectNulls={false}
                  name={localize('com_ui_admin_finops_actual')}
                />
                {isCurrentMonth && (
                  <Line
                    dataKey="forecast"
                    stroke={FINOPS_COLORS.blue}
                    strokeWidth={2.5}
                    strokeDasharray="6 4"
                    dot={false}
                    connectNulls={false}
                    name={localize('com_ui_admin_finops_forecast')}
                  />
                )}
                {isCurrentMonth && data?.budgetCAD != null && (
                  <Line
                    dataKey="budget"
                    stroke={FINOPS_COLORS.green}
                    strokeDasharray="3 4"
                    dot={false}
                    name={localize('com_ui_admin_finops_budget')}
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          <div className="border-l border-border-light pl-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {localize(
                isCurrentMonth
                  ? 'com_ui_admin_finops_top_models_mtd'
                  : 'com_ui_admin_finops_top_models_period',
              )}
            </div>
            <div className="mt-3 space-y-3">
              {(data?.byModel ?? []).slice(0, 4).map((model) => (
                <div key={model.model}>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="truncate font-medium text-text-primary">{model.model}</span>
                    <span className="text-blue-600">{model.percentage.toFixed(1)}%</span>
                  </div>
                  <div className="mt-0.5 text-xs tabular-nums text-text-secondary">
                    {formatCAD(model.spendCAD)}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="rounded-xl border border-border-light bg-surface-primary p-4">
        <div className="flex items-start justify-between gap-6">
          <div className="flex items-start gap-3">
            <div className="rounded-lg bg-blue-50 p-2 text-blue-700 dark:bg-blue-950 dark:text-blue-200">
              <Activity className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-text-primary">
                {localize('com_ui_admin_finops_service_telemetry')}
              </h3>
              <p className="mt-0.5 text-xs text-text-secondary">
                {localize('com_ui_admin_finops_service_telemetry_desc')}
              </p>
            </div>
          </div>
          <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
            {localize('com_ui_admin_finops_shadow_only')}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-[repeat(4,minmax(0,1fr))] divide-x divide-border-light border-y border-border-light py-3">
          {[
            {
              label: localize('com_ui_admin_finops_observed_events'),
              value: (serviceUsage?.events ?? 0).toLocaleString('en-CA'),
            },
            {
              label: localize('com_ui_admin_finops_service_users'),
              value: (serviceUsage?.activeUsers ?? 0).toLocaleString('en-CA'),
            },
            {
              label: localize('com_ui_admin_finops_average_latency'),
              value: formatDuration(serviceUsage?.averageDurationMs ?? 0),
            },
            {
              label: localize('com_ui_admin_finops_measured_coverage'),
              value: `${measuredCoverage.toFixed(1)}%`,
            },
          ].map((metric) => (
            <div className="px-4 first:pl-0 last:pr-0" key={metric.label}>
              <div className="text-[11px] font-medium uppercase tracking-wide text-text-secondary">
                {metric.label}
              </div>
              <div className="mt-1 text-xl font-semibold tabular-nums text-text-primary">
                {metric.value}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 grid grid-cols-[minmax(0,1fr)_290px] gap-6">
          <div>
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {localize('com_ui_admin_finops_service_operations')}
            </div>
            {(serviceUsage?.byOperation.length ?? 0) === 0 ? (
              <div className="rounded-lg border border-dashed border-border-light px-4 py-8 text-center text-sm text-text-secondary">
                {localize('com_ui_admin_finops_awaiting_service_events')}
              </div>
            ) : (
              <div className="space-y-3">
                {serviceUsage?.byOperation.map((operation) => (
                  <div
                    className="grid grid-cols-[180px_minmax(0,1fr)_72px_76px] items-center gap-3"
                    key={`${operation.service}-${operation.operation}`}
                  >
                    <div className="truncate text-xs font-medium text-text-primary">
                      {getOperationLabel(operation.operation)}
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-surface-tertiary">
                      <div
                        className="h-full rounded-full bg-blue-600"
                        style={{ width: `${(operation.events / largestOperationCount) * 100}%` }}
                      />
                    </div>
                    <div className="text-right text-xs tabular-nums text-text-primary">
                      {operation.events.toLocaleString('en-CA')}
                    </div>
                    <div className="text-right text-xs tabular-nums text-text-secondary">
                      {formatDuration(operation.averageDurationMs)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-l border-border-light pl-5">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {localize('com_ui_admin_finops_source_coverage')}
            </div>
            <div className="space-y-3">
              {(serviceUsage?.services ?? []).map((service) => {
                const isMeasured = service.coverage === 'measured';
                return (
                  <div
                    className="flex items-center justify-between rounded-lg border border-border-light px-3 py-2.5"
                    key={service.service}
                  >
                    <div className="flex items-center gap-2">
                      <Database className="h-4 w-4 text-text-secondary" />
                      <div>
                        <div className="text-sm font-medium text-text-primary">
                          {service.service === 'rag'
                            ? localize('com_ui_admin_finops_rag_service')
                            : localize('com_ui_admin_finops_code_interpreter')}
                        </div>
                        <div className="text-xs text-text-secondary">
                          {getServiceCoverageLabel(service)}
                        </div>
                      </div>
                    </div>
                    {isMeasured ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : (
                      <Info className="h-4 w-4 text-amber-600" />
                    )}
                  </div>
                );
              })}
            </div>
            <div className="mt-3 rounded-lg bg-surface-secondary px-3 py-2 text-xs text-text-secondary">
              {localize('com_ui_admin_finops_service_zero_credit_note')}
            </div>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-3 gap-3">
        <section className="rounded-xl border border-border-light bg-surface-primary p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-text-primary">
              {localize(
                isCurrentMonth
                  ? 'com_ui_admin_finops_tier_health'
                  : 'com_ui_admin_finops_tier_spend',
              )}
            </h3>
            <span className="text-xs text-text-secondary">{periodLabel}</span>
          </div>
          <div className="mt-4 space-y-4">
            {tierHealth.map((tier) => (
              <div key={tier.label}>
                <div className="flex items-end justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-text-primary">{tier.label}</div>
                    <div className="text-xs text-text-secondary">
                      {localize('com_ui_admin_finops_registered_users_count', {
                        count: tier.registeredUsers,
                      })}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-sm font-semibold tabular-nums text-text-primary">
                      {formatCAD(tier.actual)}
                    </div>
                    <div className="text-xs text-text-secondary">{getTierBudgetLabel(tier)}</div>
                  </div>
                </div>
                {isCurrentMonth && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-tertiary">
                    <div
                      className={cn('h-full rounded-full', getEnvelopeBarClass(tier.utilization))}
                      style={{ width: `${Math.min(100, tier.utilization)}%` }}
                    />
                  </div>
                )}
              </div>
            ))}
          </div>
          <Button variant="ghost" size="sm" className="mt-3 px-0" onClick={onOpenManage}>
            {localize('com_ui_admin_finops_manage_envelopes')}
            <ArrowRight className="ml-1 h-3.5 w-3.5" />
          </Button>
        </section>

        <section className="rounded-xl border border-border-light bg-surface-primary p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_admin_finops_billable_vs_ptu')}
            </h3>
            <span className="text-xs text-text-secondary">{periodLabel}</span>
          </div>
          <div className="mt-2 grid grid-cols-[1fr_116px_1fr] items-center gap-2">
            <div>
              <div className="text-xs text-text-secondary">
                {localize('com_ui_admin_finops_billable')}
              </div>
              <div className="mt-1 text-lg font-semibold text-blue-600">
                {formatCAD(billable?.spendCAD ?? 0)}
              </div>
              <div className="mt-2 text-sm font-medium text-blue-600">
                {formatTokens(billable?.tokens ?? 0)}
              </div>
              <div className="text-xs text-text-secondary">{localize('com_ui_tokens')}</div>
            </div>
            <ResponsiveContainer width="100%" height={116}>
              <PieChart>
                <Pie
                  data={usageChart}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={34}
                  outerRadius={48}
                  strokeWidth={0}
                  fill={FINOPS_COLORS.navy}
                >
                  {usageChart.map((item) => (
                    <Cell key={item.name} fill={item.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(value) => formatTokens(Number(value))} />
              </PieChart>
            </ResponsiveContainer>
            <div>
              <div className="text-xs text-text-secondary">
                {localize('com_ui_admin_finops_ptu_backed')}
              </div>
              <div className="mt-1 text-lg font-semibold text-emerald-600">
                {formatCAD(ptu?.spendCAD ?? 0)}
              </div>
              <div className="mt-2 text-sm font-medium text-emerald-600">
                {formatTokens(ptu?.tokens ?? 0)}
              </div>
              <div className="text-xs text-text-secondary">{localize('com_ui_tokens')}</div>
            </div>
          </div>
          {usageTrend.length > 0 && (
            <div className="mt-3 border-t border-border-light pt-3">
              <div className="flex items-center justify-between gap-3">
                <div className="text-[11px] font-medium text-text-secondary">
                  {localize('com_ui_admin_finops_daily_token_volume')}
                </div>
                <div className="flex items-center gap-3 text-[10px] text-text-secondary">
                  <span className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-blue-600" aria-hidden="true" />
                    {localize('com_ui_admin_finops_billable')}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" aria-hidden="true" />
                    {localize('com_ui_admin_finops_ptu_backed')}
                  </span>
                </div>
              </div>
              <div
                className="mt-2 h-[112px]"
                role="img"
                aria-label={localize('com_ui_admin_finops_daily_token_volume_desc')}
              >
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={usageTrend}
                    margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tickFormatter={formatDate}
                      tick={{ fontSize: 9 }}
                      tickLine={false}
                      axisLine={false}
                      minTickGap={18}
                    />
                    <YAxis
                      width={34}
                      tickFormatter={formatTokens}
                      tick={{ fontSize: 9 }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      labelFormatter={(label) => formatDate(String(label))}
                      formatter={(value) => formatTokens(Number(value))}
                    />
                    <Line
                      dataKey="billableTokens"
                      name={localize('com_ui_admin_finops_billable')}
                      stroke={FINOPS_COLORS.blue}
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      dataKey="ptuTokens"
                      name={localize('com_ui_admin_finops_ptu_backed')}
                      stroke={FINOPS_COLORS.green}
                      strokeWidth={2}
                      dot={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
          <div className="mt-2 flex items-start gap-2 rounded-lg bg-blue-50 px-3 py-2 text-xs text-blue-900 dark:bg-blue-950 dark:text-blue-100">
            <Info className="mt-0.5 h-3.5 w-3.5 flex-none" />
            {localize('com_ui_admin_finops_ptu_zero_note')}
          </div>
        </section>

        <section className="rounded-xl border border-border-light bg-surface-primary p-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_admin_finops_alerts')}
            </h3>
            <span className="text-xs text-text-secondary">{periodLabel}</span>
          </div>
          <div className="mt-3 divide-y divide-border-light">
            {!isCurrentMonth && (
              <div className="flex items-start gap-2 py-3 first:pt-0">
                <Info className="mt-0.5 h-4 w-4 flex-none text-blue-600" />
                <div>
                  <div className="text-sm font-medium text-text-primary">
                    {localize('com_ui_admin_finops_monthly_alerts_paused')}
                  </div>
                  <div className="mt-0.5 text-xs text-text-secondary">
                    {localize('com_ui_admin_finops_monthly_alerts_paused_desc')}
                  </div>
                </div>
              </div>
            )}
            {data?.budgetCAD == null && !policySettings && (
              <div className="flex items-start gap-2 py-3 first:pt-0">
                <AlertTriangle className="mt-0.5 h-4 w-4 flex-none text-amber-600" />
                <div>
                  <div className="text-sm font-medium text-text-primary">
                    {localize('com_ui_admin_finops_budget_not_configured')}
                  </div>
                  <div className="mt-0.5 text-xs text-text-secondary">
                    {localize('com_ui_admin_finops_budget_not_configured_desc')}
                  </div>
                </div>
              </div>
            )}
            {data?.budgetCAD == null && policySettings && (
              <div className="flex items-start gap-2 py-3 first:pt-0">
                <CheckCircle2 className="mt-0.5 h-4 w-4 flex-none text-emerald-600" />
                <div>
                  <div className="text-sm font-medium text-text-primary">
                    {localize('com_ui_admin_finops_organization_unlimited')}
                  </div>
                  <div className="mt-0.5 text-xs text-text-secondary">
                    {localize('com_ui_admin_finops_organization_unlimited_desc')}
                  </div>
                </div>
              </div>
            )}
            {crossedAlertThreshold != null && (
              <div className="flex items-start gap-2 py-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 flex-none text-amber-600" />
                <div>
                  <div className="text-sm font-medium text-text-primary">
                    {localize('com_ui_admin_finops_envelope_threshold_reached')}
                  </div>
                  <div className="mt-0.5 text-xs text-text-secondary">
                    {localize('com_ui_admin_finops_envelope_threshold_reached_desc', {
                      threshold: crossedAlertThreshold,
                      utilization: data?.budgetUtilization?.toFixed(1) ?? '0.0',
                    })}
                  </div>
                </div>
              </div>
            )}
            {forecastOverrun && (
              <div className="flex items-start gap-2 py-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 flex-none text-red-600" />
                <div>
                  <div className="text-sm font-medium text-text-primary">
                    {localize('com_ui_admin_finops_forecast_overrun')}
                  </div>
                  <div className="mt-0.5 text-xs text-text-secondary">
                    {localize('com_ui_admin_finops_forecast_overrun_desc', {
                      forecast: formatCAD(data?.projectedMonthEndCAD ?? 0),
                      budget: formatCAD(data?.budgetCAD ?? 0),
                    })}
                  </div>
                </div>
              </div>
            )}
            <div className="flex items-start gap-2 py-3">
              <CheckCircle2 className="mt-0.5 h-4 w-4 flex-none text-emerald-600" />
              <div>
                <div className="text-sm font-medium text-text-primary">
                  {localize('com_ui_admin_finops_ptu_accounting_healthy')}
                </div>
                <div className="mt-0.5 text-xs text-text-secondary">
                  {localize('com_ui_admin_finops_ptu_accounting_healthy_desc')}
                </div>
              </div>
            </div>
            {(data?.comparison.changePercentage ?? 0) > 20 && (
              <div className="flex items-start gap-2 py-3">
                <Info className="mt-0.5 h-4 w-4 flex-none text-blue-600" />
                <div>
                  <div className="text-sm font-medium text-text-primary">
                    {localize('com_ui_admin_finops_usage_increase')}
                  </div>
                  <div className="mt-0.5 text-xs text-text-secondary">
                    {localize('com_ui_admin_finops_usage_increase_desc', {
                      value: data?.comparison.changePercentage.toFixed(1) ?? '0',
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>
          <Button variant="ghost" size="sm" className="mt-1 px-0" onClick={onOpenInvestigate}>
            {localize('com_ui_admin_finops_investigate_costs')}
            <ArrowRight className="ml-1 h-3.5 w-3.5" />
          </Button>
        </section>
      </div>
    </div>
  );
}
