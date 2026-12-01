import { useCallback, useEffect, useMemo, useState } from 'react';
import { CalendarDays, CheckCircle2, ChevronRight, Download, Gauge, Search } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button, Spinner } from '@librechat/client';

import type {
  FinOpsLimitPressureRosterStatus,
  TAdminUsageLimitUser,
  TAdminUsageLimitsParams,
  TAdminUsageLimitsResponse,
} from 'librechat-data-provider';
import { useGetAdminUsageLimitsQuery } from '~/data-provider';
import { useLocalize } from '~/hooks';
import { cn, escapeCsvCell, formatCredits } from '~/utils';
import AdminUserDrawer from '../AdminUserDrawer';

const PAGE_SIZE = 25;
const STATUS_OPTIONS: Array<{
  key: FinOpsLimitPressureRosterStatus;
  labelKey:
    | 'com_ui_admin_usage_status_under80'
    | 'com_ui_admin_usage_status_from80To89'
    | 'com_ui_admin_usage_status_from90To99'
    | 'com_ui_admin_usage_status_breached'
    | 'com_ui_admin_usage_status_unlimited';
  colour: string;
}> = [
  { key: 'under80', labelKey: 'com_ui_admin_usage_status_under80', colour: 'bg-blue-600' },
  {
    key: 'from80To89',
    labelKey: 'com_ui_admin_usage_status_from80To89',
    colour: 'bg-amber-400',
  },
  {
    key: 'from90To99',
    labelKey: 'com_ui_admin_usage_status_from90To99',
    colour: 'bg-amber-600',
  },
  {
    key: 'breached',
    labelKey: 'com_ui_admin_usage_status_breached',
    colour: 'bg-red-600',
  },
  {
    key: 'unlimited',
    labelKey: 'com_ui_admin_usage_status_unlimited',
    colour: 'bg-emerald-600',
  },
];

const formatPercent = (value: number | null, digits = 0): string =>
  value == null ? '—' : `${value.toFixed(digits)}%`;

const formatDate = (value: string | null): string =>
  value
    ? new Intl.DateTimeFormat(undefined, {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      }).format(new Date(value))
    : '—';

const formatDateTime = (value: string): string =>
  new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(value));

const getCurrentTorontoDate = (): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const getStatusCount = (
  bands: TAdminUsageLimitsResponse['bands'],
  status: FinOpsLimitPressureRosterStatus,
): number => (status === 'breached' ? bands.atOrOver100 : bands[status]);

const getUserStatusClasses = (status: TAdminUsageLimitUser['status']): string => {
  if (status === 'breached') return 'bg-red-500/10 text-red-600';
  if (status === 'near_limit') return 'bg-amber-500/10 text-amber-700 dark:text-amber-300';
  if (status === 'unlimited') return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
  return 'bg-blue-500/10 text-blue-700 dark:text-blue-300';
};

const getPaceClasses = (status: TAdminUsageLimitsResponse['forecast']['paceStatus']): string => {
  if (status === 'at_risk') return 'bg-red-500/10 text-red-600';
  if (status === 'watch') return 'bg-amber-500/10 text-amber-700 dark:text-amber-300';
  return 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
};

const getProgressClasses = (utilization: number | null): string => {
  if (utilization != null && utilization >= 100) return 'bg-red-600';
  if (utilization != null && utilization >= 80) return 'bg-amber-500';
  return 'bg-blue-600';
};

const downloadVisibleRows = (users: TAdminUsageLimitUser[]): void => {
  const rows = [
    [
      'Name',
      'Email',
      'Tier',
      'Limit source',
      'Usage',
      'Limit',
      'Utilization',
      'Projected',
      'Status',
      'Last active',
    ],
    ...users.map((user) => [
      user.name,
      user.email,
      user.accountType,
      user.envelopeScope,
      user.usageCredits,
      user.budgetCredits,
      user.utilizationPercent,
      user.projectedUtilizationPercent,
      user.status,
      user.lastActiveAt,
    ]),
  ];
  const csv = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `usage-limits-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

function MonthlyLimitPosition({ data }: { data: TAdminUsageLimitsResponse }) {
  const localize = useLocalize();
  const utilization = data.organization.utilizationPercent;
  const projected = data.forecast.projectedUtilizationPercent;
  const paceClass = getPaceClasses(data.forecast.paceStatus);

  return (
    <section className="bg-surface-secondary/30 rounded-xl border border-border-light p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-blue-600" />
            <h3 className="font-semibold">{localize('com_ui_admin_usage_monthly_position')}</h3>
          </div>
          <p className="mt-1 text-xs text-text-secondary">
            {localize('com_ui_admin_usage_monthly_position_desc')}
          </p>
        </div>
        <span className={cn('rounded-full px-2.5 py-1 text-xs font-medium', paceClass)}>
          {localize(`com_ui_admin_usage_pace_${data.forecast.paceStatus}`)}
        </span>
      </div>
      <div className="mt-4 grid grid-cols-2 divide-x divide-border-light lg:grid-cols-4">
        <PositionMetric
          label={localize('com_ui_admin_usage_actual')}
          value={formatCredits(data.organization.usageCredits)}
          detail={
            data.organization.unlimited
              ? localize('com_ui_admin_usage_organization_usage')
              : `${formatPercent(utilization)} ${localize('com_ui_admin_usage_used')}`
          }
        />
        <PositionMetric
          label={localize('com_ui_admin_usage_effective_limit')}
          value={
            data.organization.budgetCredits == null
              ? localize('com_ui_admin_usage_unlimited')
              : formatCredits(data.organization.budgetCredits)
          }
          detail={
            data.policy.source === 'published'
              ? localize('com_ui_admin_usage_published_policy')
              : localize('com_ui_admin_usage_legacy_policy')
          }
        />
        <PositionMetric
          label={localize('com_ui_admin_usage_projected')}
          value={formatCredits(data.forecast.projectedUsageCredits)}
          detail={
            data.organization.unlimited
              ? localize('com_ui_admin_usage_business_day_projection')
              : `${formatPercent(projected)} ${localize('com_ui_admin_usage_at_month_end')}`
          }
        />
        <PositionMetric
          label={localize('com_ui_admin_usage_reset')}
          value={formatDate(`${data.forecast.resetDate}T12:00:00Z`)}
          detail={`${data.forecast.businessDaysRemaining.toFixed(1)} ${localize('com_ui_admin_usage_business_days_left')}`}
        />
      </div>
      <div className="mt-4 h-2 overflow-hidden rounded-full bg-surface-tertiary">
        <div
          className={cn('h-full rounded-full transition-[width]', getProgressClasses(utilization))}
          style={{ width: `${Math.min(100, utilization ?? 0)}%` }}
        />
      </div>
    </section>
  );
}

function PositionMetric({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <div className="px-4 first:pl-0 last:pr-0">
      <div className="text-xs uppercase tracking-wide text-text-secondary">{label}</div>
      <div className="mt-1 text-xl font-semibold tabular-nums">{value}</div>
      <div className="mt-1 text-xs text-text-secondary">{detail}</div>
    </div>
  );
}

function MonthlyPaceChart({ data }: { data: TAdminUsageLimitsResponse }) {
  const localize = useLocalize();
  const currentDate = getCurrentTorontoDate();
  const chartData = data.trend.map((point) => ({
    ...point,
    actual: point.date <= currentDate ? point.cumulativeUsageCredits : null,
  }));
  const finalPoint = chartData.at(-1);

  return (
    <section className="bg-surface-secondary/30 min-w-0 rounded-xl border border-border-light p-4 lg:col-span-2">
      <h3 className="font-semibold">{localize('com_ui_admin_usage_monthly_pace')}</h3>
      <p className="mt-1 text-xs text-text-secondary">
        {localize(
          data.organization.budgetCredits == null
            ? 'com_ui_admin_usage_monthly_pace_unlimited_desc'
            : 'com_ui_admin_usage_monthly_pace_desc',
        )}
      </p>
      <div className="mt-3 h-60 min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 10, right: 18, bottom: 0, left: 4 }}>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border-light)" />
            <XAxis
              dataKey="date"
              tick={{ fontSize: 11 }}
              tickFormatter={(value: string) => value.slice(8)}
              minTickGap={24}
            />
            <YAxis
              tick={{ fontSize: 11 }}
              tickFormatter={(value: number) => formatCredits(value)}
            />
            <Tooltip
              formatter={(value: number, name: string) => [
                formatCredits(value),
                name === 'actual'
                  ? localize('com_ui_admin_usage_actual')
                  : localize('com_ui_admin_usage_safe_pace'),
              ]}
              labelFormatter={(label: string) => formatDate(`${label}T12:00:00Z`)}
              contentStyle={{
                background: 'var(--surface-primary)',
                border: '1px solid var(--border-light)',
                borderRadius: 8,
                fontSize: 12,
              }}
            />
            {data.organization.budgetCredits != null && (
              <Line
                dataKey="safePaceCredits"
                type="monotone"
                stroke="#64748b"
                strokeDasharray="5 5"
                strokeWidth={1.5}
                dot={false}
                connectNulls
              />
            )}
            <Line
              dataKey="actual"
              type="monotone"
              stroke="#2563eb"
              strokeWidth={2.25}
              dot={false}
              connectNulls
            />
            {finalPoint && (
              <ReferenceDot
                x={finalPoint.date}
                y={data.forecast.projectedUsageCredits}
                r={4}
                fill="#f59e0b"
                stroke="#fff"
              />
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap gap-4 border-t border-border-light pt-3 text-xs text-text-secondary">
        <span className="flex items-center gap-2">
          <span className="h-0.5 w-5 bg-blue-600" />
          {localize('com_ui_admin_usage_actual')}
        </span>
        {data.organization.budgetCredits != null && (
          <span className="flex items-center gap-2">
            <span className="w-5 border-t border-dashed border-slate-500" />
            {localize('com_ui_admin_usage_safe_pace')}
          </span>
        )}
        <span className="flex items-center gap-2">
          <span className="h-2 w-2 rounded-full bg-amber-500" />
          {localize('com_ui_admin_usage_projected_endpoint')}
        </span>
      </div>
    </section>
  );
}

function TierAllocation({ data }: { data: TAdminUsageLimitsResponse }) {
  const localize = useLocalize();
  return (
    <section className="bg-surface-secondary/30 rounded-xl border border-border-light p-4">
      <h3 className="font-semibold">{localize('com_ui_admin_usage_tier_allocation')}</h3>
      <p className="mt-1 text-xs text-text-secondary">
        {localize('com_ui_admin_usage_tier_allocation_desc')}
      </p>
      <div className="mt-4 divide-y divide-border-light">
        {data.tiers.map((tier) => {
          const utilization =
            tier.finiteBudgetCredits > 0
              ? (tier.usageCredits / tier.finiteBudgetCredits) * 100
              : null;
          return (
            <div key={tier.accountType} className="py-3 first:pt-0 last:pb-0">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="font-medium">{tier.accountType}</div>
                  <div className="text-xs text-text-secondary">
                    {tier.users} {localize('com_ui_admin_usage_people')}
                  </div>
                </div>
                <div className="text-right">
                  <div className="font-medium tabular-nums">{formatCredits(tier.usageCredits)}</div>
                  <div className="text-xs text-text-secondary">
                    {tier.unlimitedUsers > 0
                      ? `${tier.unlimitedUsers} ${localize('com_ui_admin_usage_unlimited').toLowerCase()}`
                      : formatPercent(utilization)}
                  </div>
                </div>
              </div>
              {(tier.nearLimitUsers > 0 || tier.breachedUsers > 0) && (
                <div className="mt-2 text-xs text-amber-700 dark:text-amber-300">
                  {tier.nearLimitUsers} {localize('com_ui_admin_usage_near')} · {tier.breachedUsers}{' '}
                  {localize('com_ui_admin_usage_breached')}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default function AdminCenterUsage() {
  const localize = useLocalize();
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [status, setStatus] = useState<FinOpsLimitPressureRosterStatus>();
  const [accountType, setAccountType] = useState<TAdminUsageLimitsParams['accountType']>();
  const [envelopeScope, setEnvelopeScope] = useState<TAdminUsageLimitsParams['envelopeScope']>();
  const [cursor, setCursor] = useState<string>();
  const [cursorHistory, setCursorHistory] = useState<string[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  useEffect(() => {
    const timeout = window.setTimeout(() => setDebouncedSearch(search.trim()), 400);
    return () => window.clearTimeout(timeout);
  }, [search]);
  useEffect(() => {
    setCursor(undefined);
    setCursorHistory([]);
  }, [debouncedSearch, status, accountType, envelopeScope]);

  const params = useMemo<TAdminUsageLimitsParams>(
    () => ({
      limit: PAGE_SIZE,
      ...(cursor ? { cursor } : {}),
      ...(debouncedSearch ? { search: debouncedSearch } : {}),
      ...(status ? { status } : {}),
      ...(accountType ? { accountType } : {}),
      ...(envelopeScope ? { envelopeScope } : {}),
    }),
    [accountType, cursor, debouncedSearch, envelopeScope, status],
  );
  const query = useGetAdminUsageLimitsQuery(params);
  const data = query.data;

  const goNext = useCallback(() => {
    if (!data?.pageInfo.nextCursor) return;
    setCursorHistory((history) => [...history, cursor ?? '']);
    setCursor(data.pageInfo.nextCursor ?? undefined);
  }, [cursor, data?.pageInfo.nextCursor]);
  const goPrevious = useCallback(() => {
    setCursorHistory((history) => {
      setCursor(history.at(-1) || undefined);
      return history.slice(0, -1);
    });
  }, []);

  return (
    <div className="flex flex-col gap-3 text-sm text-text-primary">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border-light pb-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="text-lg font-semibold">{localize('com_ui_admin_usage')}</h2>
          {data && (
            <span className="flex items-center gap-1.5 border-l border-border-light pl-3 text-xs text-text-secondary">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              {localize('com_ui_admin_usage_updated')} {formatDateTime(data.generatedAt)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-2 rounded-lg border border-border-light px-3 py-2 text-xs">
            <CalendarDays className="h-4 w-4" />
            {localize('com_ui_admin_usage_current_month')}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={!data?.users.length}
            onClick={() => data && downloadVisibleRows(data.users)}
          >
            <Download className="mr-2 h-4 w-4" />
            {localize('com_ui_admin_usage_export_view')}
          </Button>
        </div>
      </header>

      {query.isLoading && !data && (
        <div className="flex min-h-72 items-center justify-center">
          <Spinner className="h-7 w-7" />
        </div>
      )}
      {query.isError && !data && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-5 text-red-600">
          {localize('com_ui_admin_usage_error')}
        </div>
      )}

      {data && (
        <>
          <MonthlyLimitPosition data={data} />
          <section className="bg-surface-secondary/30 rounded-xl border border-border-light p-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="mr-2 font-medium">{localize('com_ui_admin_usage_pressure')}</div>
              {STATUS_OPTIONS.map((option) => {
                const count = getStatusCount(data.bands, option.key);
                const active = status === option.key;
                return (
                  <button
                    key={option.key}
                    type="button"
                    title={localize(`com_ui_admin_usage_band_${option.key}`)}
                    onClick={() => setStatus(active ? undefined : option.key)}
                    className={cn(
                      'flex items-center gap-2 rounded-lg border px-3 py-2 text-xs transition-colors',
                      active
                        ? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                        : 'border-border-light hover:bg-surface-secondary',
                    )}
                  >
                    <span className={cn('h-2.5 w-2.5 rounded-full', option.colour)} />
                    <span>{localize(option.labelKey)}</span>
                    <span className="font-semibold tabular-nums">{count}</span>
                  </button>
                );
              })}
              <span className="ml-auto text-xs text-text-secondary">
                {Object.values(data.bands).reduce((sum, count) => sum + count, 0)}{' '}
                {localize('com_ui_admin_usage_people')}
              </span>
            </div>
          </section>
          <div className="grid gap-3 lg:grid-cols-3">
            <MonthlyPaceChart data={data} />
            <TierAllocation data={data} />
          </div>
          <section className="bg-surface-secondary/30 overflow-hidden rounded-xl border border-border-light">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-light p-4">
              <div>
                <h3 className="font-semibold">{localize('com_ui_admin_usage_people_limits')}</h3>
                <p className="mt-1 text-xs text-text-secondary">
                  {localize('com_ui_admin_usage_people_limits_desc')}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-text-tertiary" />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder={localize('com_ui_search_people_by_name_or_email')}
                    className="h-9 w-64 rounded-lg border border-border-light bg-transparent pl-9 pr-3 text-sm outline-none focus:border-blue-500"
                  />
                </label>
                <select
                  value={accountType ?? ''}
                  onChange={(event) =>
                    setAccountType(
                      (event.target.value || undefined) as TAdminUsageLimitsParams['accountType'],
                    )
                  }
                  className="h-9 rounded-lg border border-border-light bg-surface-primary px-3 text-sm"
                >
                  <option value="">{localize('com_ui_admin_usage_all_tiers')}</option>
                  <option value="Plus">{localize('com_ui_admin_usage_tier_plus')}</option>
                  <option value="Pro">{localize('com_ui_admin_usage_tier_pro')}</option>
                  <option value="Trial">{localize('com_ui_admin_usage_tier_trial')}</option>
                  <option value="Preview">{localize('com_ui_admin_usage_tier_preview')}</option>
                  <option value="custom">{localize('com_ui_admin_usage_tier_custom')}</option>
                </select>
                <select
                  value={envelopeScope ?? ''}
                  onChange={(event) =>
                    setEnvelopeScope(
                      (event.target.value || undefined) as TAdminUsageLimitsParams['envelopeScope'],
                    )
                  }
                  className="h-9 rounded-lg border border-border-light bg-surface-primary px-3 text-sm"
                >
                  <option value="">{localize('com_ui_admin_usage_all_sources')}</option>
                  <option value="user_override">
                    {localize('com_ui_admin_usage_user_override')}
                  </option>
                  <option value="plus">{localize('com_ui_admin_usage_tier_plus')}</option>
                  <option value="pro">{localize('com_ui_admin_usage_tier_pro')}</option>
                  <option value="legacy">{localize('com_ui_admin_usage_legacy_policy')}</option>
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left">
                <thead className="border-b border-border-light text-xs uppercase tracking-wide text-text-secondary">
                  <tr>
                    <th className="px-4 py-3 font-medium">
                      {localize('com_ui_admin_usage_person')}
                    </th>
                    <th className="px-4 py-3 font-medium">{localize('com_ui_admin_usage_tier')}</th>
                    <th className="px-4 py-3 font-medium">
                      {localize('com_ui_admin_usage_actual_limit')}
                    </th>
                    <th className="px-4 py-3 font-medium">
                      {localize('com_ui_admin_usage_remaining')}
                    </th>
                    <th className="px-4 py-3 font-medium">
                      {localize('com_ui_admin_usage_projection')}
                    </th>
                    <th className="px-4 py-3 font-medium">
                      {localize('com_ui_admin_usage_limit_source')}
                    </th>
                    <th className="px-4 py-3 font-medium">
                      {localize('com_ui_admin_usage_last_active')}
                    </th>
                    <th className="w-10 px-4 py-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-light">
                  {data.users.map((user) => (
                    <tr
                      key={user.userId}
                      onClick={() => setSelectedUserId(user.userId)}
                      className="hover:bg-surface-secondary/70 cursor-pointer transition-colors"
                    >
                      <td className="px-4 py-3">
                        <div className="font-medium">{user.name}</div>
                        <div className="max-w-56 truncate text-xs text-text-secondary">
                          {user.email}
                        </div>
                      </td>
                      <td className="px-4 py-3">{user.accountType}</td>
                      <td className="px-4 py-3">
                        <div className="font-medium tabular-nums">
                          {formatCredits(user.usageCredits)} /{' '}
                          {user.budgetCredits == null
                            ? localize('com_ui_admin_usage_unlimited')
                            : formatCredits(user.budgetCredits)}
                        </div>
                        <span
                          className={cn(
                            'mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium',
                            getUserStatusClasses(user.status),
                          )}
                        >
                          {user.status === 'unlimited'
                            ? localize('com_ui_admin_usage_unlimited')
                            : formatPercent(user.utilizationPercent)}
                        </span>
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {user.remainingCredits == null ? '—' : formatCredits(user.remainingCredits)}
                      </td>
                      <td className="px-4 py-3 tabular-nums">
                        {formatPercent(user.projectedUtilizationPercent)}
                      </td>
                      <td className="px-4 py-3 text-text-secondary">
                        {localize(`com_ui_admin_usage_source_${user.envelopeScope}`)}
                      </td>
                      <td className="px-4 py-3 text-text-secondary">
                        {formatDate(user.lastActiveAt)}
                      </td>
                      <td className="px-4 py-3">
                        <ChevronRight className="h-4 w-4 text-text-tertiary" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data.users.length === 0 && (
                <div className="flex min-h-36 flex-col items-center justify-center gap-2 text-text-secondary">
                  <CheckCircle2 className="h-6 w-6" />
                  {localize('com_ui_admin_usage_no_matching_people')}
                </div>
              )}
            </div>
            <div className="flex items-center justify-between border-t border-border-light px-4 py-3 text-xs text-text-secondary">
              <span>
                {data.pageInfo.total}{' '}
                {localize(
                  data.pageInfo.total === 1
                    ? 'com_ui_admin_usage_matching_person'
                    : 'com_ui_admin_usage_matching_people',
                )}
                {query.isFetching && <Spinner className="ml-2 inline h-3 w-3" />}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={cursorHistory.length === 0 || query.isFetching}
                  onClick={goPrevious}
                >
                  {localize('com_ui_previous_page')}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!data.pageInfo.hasNextPage || query.isFetching}
                  onClick={goNext}
                >
                  {localize('com_ui_next_page')}
                </Button>
              </div>
            </div>
          </section>
        </>
      )}
      <AdminUserDrawer userId={selectedUserId} onClose={() => setSelectedUserId(null)} />
    </div>
  );
}
