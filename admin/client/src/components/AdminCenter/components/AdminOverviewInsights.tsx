import { useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bot,
  CheckCircle2,
  CircleGauge,
  Clock3,
} from 'lucide-react';
import {
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

import type { MouseEvent } from 'react';
import type {
  AdminOverviewViewModel,
  OverviewHeatmapCell,
  OverviewUsageMix,
} from './adminOverviewAdapter';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

type OverviewInsightsProps = {
  viewModel: AdminOverviewViewModel | null;
  isLoading: boolean;
  locale: string;
  retentionStatus: string;
  retentionIsOverdue: boolean;
  retentionDays: number | null;
};

type HeatmapMetric = 'activeUsers' | 'interactions' | 'tokens';
type DailyMetric = 'activeUsers' | 'interactions' | 'conversations' | 'tokens';
type DailyView = 'compare' | DailyMetric;
type UsageMixView = 'bars' | 'donuts';
type LimitBandItem = {
  key: string;
  value: number;
  label: string;
  className: string;
  description: string;
};
type HoveredLimitBand = LimitBandItem & { left: number; top: number };

const MIX_COLORS = ['#2f6fed', '#64748b', '#059669', '#d97706', '#94a3b8'];

const formatCompactNumber = (value: number, locale: string): string =>
  new Intl.NumberFormat(locale, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);

const formatPercent = (value: number, locale: string): string =>
  new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value);

function SectionHeading({ title, description }: { title: string; description: string }) {
  return (
    <div>
      <h3 className="text-sm font-semibold tracking-tight text-text-primary">{title}</h3>
      <p className="mt-0.5 text-xs leading-5 text-text-secondary">{description}</p>
    </div>
  );
}

function LoadingBlock({ className }: { className?: string }) {
  return <div className={cn('animate-pulse rounded-lg bg-surface-tertiary', className)} />;
}

function TrendValue({ value, locale }: { value: number | null; locale: string }) {
  const localize = useLocalize();

  if (value === null) {
    return (
      <span className="text-xs text-text-tertiary">{localize('com_ui_admin_no_comparison')}</span>
    );
  }

  const isPositive = value >= 0;
  const Icon = isPositive ? ArrowUpRight : ArrowDownRight;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 text-xs font-medium tabular-nums',
        isPositive ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400',
      )}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {formatPercent(Math.abs(value), locale)}%
    </span>
  );
}

function OverviewSummaryStrip({
  viewModel,
  isLoading,
  locale,
}: Pick<OverviewInsightsProps, 'viewModel' | 'isLoading' | 'locale'>) {
  const localize = useLocalize();
  const pressure = viewModel?.limitPressure;
  const bands = pressure?.bands;
  const attention = pressure?.attention ?? [];
  const alertCount =
    (bands?.from80To89 ?? 0) + (bands?.from90To99 ?? 0) + (bands?.atOrOver100 ?? 0);
  let attentionDetail = localize('com_ui_admin_overview_limit_data_unavailable');
  if (pressure) {
    attentionDetail =
      alertCount > 0
        ? localize('com_ui_admin_overview_attention_count', { 0: alertCount })
        : localize('com_ui_admin_overview_limits_clear_short');
  }
  const metrics = [
    {
      label: localize('com_ui_admin_overview_active_users'),
      value: viewModel?.summary.activeUsersSelected ?? 0,
      trend: viewModel?.adoption.activeUsersChangePercent ?? null,
      detail: localize('com_ui_admin_overview_of_registered', {
        0: formatPercent(viewModel?.adoption.activeRatePercent ?? 0, locale),
      }),
    },
    {
      label: localize('com_ui_admin_conversations'),
      value: viewModel?.summary.totalConversations ?? 0,
      trend: viewModel?.adoption.conversationsChangePercent ?? null,
      detail: localize('com_ui_admin_overview_per_active_user', {
        0: formatPercent(viewModel?.adoption.conversationsPerActiveUser ?? 0, locale),
      }),
    },
    {
      label: localize('com_ui_admin_overview_interactions'),
      value: viewModel?.summary.totalInteractions ?? 0,
      trend: viewModel?.adoption.interactionsChangePercent ?? null,
      detail: localize('com_ui_admin_overview_per_active_user', {
        0: formatPercent(viewModel?.adoption.interactionsPerActiveUser ?? 0, locale),
      }),
    },
    {
      label: localize('com_ui_admin_overview_new_users'),
      value: viewModel?.adoption.newUsers ?? 0,
      trend: null,
      detail: localize('com_ui_admin_overview_returning_users', {
        0: (viewModel?.adoption.returningUsers ?? 0).toLocaleString(locale),
      }),
    },
  ];

  return (
    <section className="bg-surface-secondary/30 overflow-hidden rounded-xl border border-border-light">
      <div className="overflow-x-auto">
        <div className="grid min-w-[680px] grid-cols-5 divide-x divide-border-light">
          {metrics.map((metric) => (
            <div key={metric.label} className="min-w-0 px-3 py-2.5">
              <div className="truncate text-[10px] font-medium uppercase tracking-wide text-text-secondary">
                {metric.label}
              </div>
              {isLoading ? (
                <LoadingBlock className="mt-1.5 h-6 w-14" />
              ) : (
                <div className="mt-0.5 flex items-baseline gap-1.5">
                  <span className="text-xl font-semibold tabular-nums text-text-primary">
                    {metric.value.toLocaleString(locale)}
                  </span>
                  {metric.trend !== null && <TrendValue value={metric.trend} locale={locale} />}
                </div>
              )}
              <div className="mt-0.5 truncate text-[11px] text-text-secondary">{metric.detail}</div>
            </div>
          ))}

          <div className="min-w-0 px-3 py-2.5">
            <div className="truncate text-[10px] font-medium uppercase tracking-wide text-text-secondary">
              {localize('com_ui_admin_overview_needs_attention')}
            </div>
            {isLoading ? (
              <LoadingBlock className="mt-1.5 h-6 w-14" />
            ) : (
              <div
                className={cn(
                  'mt-0.5 flex items-center gap-1.5 text-xl font-semibold tabular-nums',
                  alertCount > 0
                    ? 'text-red-700 dark:text-red-400'
                    : 'text-emerald-700 dark:text-emerald-400',
                )}
              >
                {alertCount > 0 ? (
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                )}
                {pressure ? alertCount.toLocaleString(locale) : '—'}
              </div>
            )}
            <div className="mt-0.5 truncate text-[11px] text-text-secondary">{attentionDetail}</div>
          </div>
        </div>
      </div>
      {!isLoading && attention.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border-light bg-surface-primary px-3 py-2">
          {attention.slice(0, 3).map((user) => {
            const isOver = user.status === 'breached';
            return (
              <div key={user.userId} className="flex min-w-0 items-center gap-2 text-xs">
                <AlertTriangle
                  className={cn('h-3.5 w-3.5 shrink-0', isOver ? 'text-red-600' : 'text-amber-600')}
                  aria-hidden="true"
                />
                <span className="max-w-40 truncate font-medium text-text-primary">
                  {user.name || user.email}
                </span>
                <span
                  className={cn(
                    'font-semibold tabular-nums',
                    isOver
                      ? 'text-red-700 dark:text-red-400'
                      : 'text-amber-700 dark:text-amber-400',
                  )}
                >
                  {formatPercent(user.utilizationPercent ?? 0, locale)}%
                </span>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function DailyActivity({
  viewModel,
  isLoading,
  locale,
}: Pick<OverviewInsightsProps, 'viewModel' | 'isLoading' | 'locale'>) {
  const localize = useLocalize();
  const data = viewModel?.dailyActivity ?? [];
  const anomalies = viewModel?.anomalies ?? [];
  const [view, setView] = useState<DailyView>('compare');
  const options: Array<{ value: DailyView; label: string }> = [
    { value: 'compare', label: localize('com_ui_admin_overview_daily_compare') },
    { value: 'activeUsers', label: localize('com_ui_admin_overview_active_users') },
    { value: 'conversations', label: localize('com_ui_admin_conversations') },
    { value: 'interactions', label: localize('com_ui_admin_overview_interactions') },
    { value: 'tokens', label: localize('com_ui_tokens') },
  ];
  const isCompare = view === 'compare';
  const focusedMetric: DailyMetric = isCompare ? 'activeUsers' : view;
  const metricLabel = options.find((option) => option.value === view)?.label ?? '';
  const activeUsersLabel = localize('com_ui_admin_overview_active_users');
  const interactionsLabel = localize('com_ui_admin_overview_interactions');

  return (
    <section className="bg-surface-secondary/30 rounded-xl border border-border-light p-4 xl:col-span-8">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionHeading
          title={localize('com_ui_admin_overview_daily_activity')}
          description={localize('com_ui_admin_overview_daily_activity_desc')}
        />
        <div className="inline-flex rounded-lg border border-border-light bg-surface-primary p-0.5">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setView(option.value)}
              className={cn(
                'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors active:translate-y-px',
                view === option.value
                  ? 'bg-surface-tertiary text-text-primary'
                  : 'text-text-secondary hover:text-text-primary',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
      {!isLoading && anomalies.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-amber-500/20 bg-amber-500/5 px-2.5 py-1.5 text-xs">
          <CircleGauge className="h-3.5 w-3.5 text-amber-700" aria-hidden="true" />
          <span className="font-medium text-amber-800 dark:text-amber-300">
            {localize('com_ui_admin_overview_interaction_spikes')}
          </span>
          <span className="rounded-full bg-amber-500/10 px-1.5 py-0.5 font-semibold tabular-nums text-amber-800 dark:text-amber-300">
            {anomalies.length.toLocaleString(locale)}
          </span>
          <span className="text-text-secondary">
            {localize('com_ui_admin_overview_interaction_spike_detail', {
              0: new Date(anomalies[0].date).toLocaleDateString(locale, {
                dateStyle: 'medium',
                timeZone: 'UTC',
              }),
              1: formatPercent(anomalies[0].deviationPercent, locale),
            })}
          </span>
        </div>
      )}
      {isLoading && <LoadingBlock className="mt-4 h-[230px] w-full" />}
      {!isLoading && data.length === 0 && (
        <div className="mt-4 flex h-[230px] items-center justify-center text-sm text-text-secondary">
          {localize('com_ui_admin_no_usage_data')}
        </div>
      )}
      {!isLoading && data.length > 0 && (
        <div className="mt-3 h-[230px]">
          <ResponsiveContainer
            width="100%"
            height="100%"
            minWidth={0}
            minHeight={0}
            initialDimension={{ width: 700, height: 230 }}
          >
            <LineChart data={data} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
              <CartesianGrid stroke="var(--border-light)" strokeDasharray="3 3" vertical={false} />
              <XAxis
                dataKey="date"
                tickFormatter={(value) =>
                  new Date(String(value)).toLocaleDateString(locale, {
                    month: 'short',
                    day: 'numeric',
                    timeZone: 'UTC',
                  })
                }
                tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                tickLine={false}
                axisLine={{ stroke: 'var(--border-light)' }}
              />
              {isCompare ? (
                <>
                  <YAxis
                    yAxisId="users"
                    allowDecimals={false}
                    tickFormatter={(value) => formatCompactNumber(Number(value), locale)}
                    tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    yAxisId="interactions"
                    orientation="right"
                    allowDecimals={false}
                    tickFormatter={(value) => formatCompactNumber(Number(value), locale)}
                    tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                    tickLine={false}
                    axisLine={false}
                  />
                </>
              ) : (
                <YAxis
                  yAxisId="focused"
                  allowDecimals={focusedMetric === 'tokens'}
                  tickFormatter={(value) => formatCompactNumber(Number(value), locale)}
                  tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                  tickLine={false}
                  axisLine={false}
                />
              )}
              <Tooltip
                contentStyle={{
                  backgroundColor: 'var(--surface-primary)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
                labelFormatter={(value) =>
                  new Date(String(value)).toLocaleDateString(locale, {
                    dateStyle: 'medium',
                    timeZone: 'UTC',
                  })
                }
                formatter={(value, name) => [
                  formatCompactNumber(Number(value), locale),
                  String(name),
                ]}
              />
              {isCompare ? (
                <>
                  <Line
                    yAxisId="users"
                    type="monotone"
                    dataKey="activeUsers"
                    name={activeUsersLabel}
                    stroke="#2f6fed"
                    strokeWidth={2}
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                  <Line
                    yAxisId="interactions"
                    type="monotone"
                    dataKey="interactions"
                    name={interactionsLabel}
                    stroke="#667085"
                    strokeWidth={1.5}
                    strokeDasharray="5 4"
                    dot={false}
                    activeDot={{ r: 4 }}
                  />
                </>
              ) : (
                <Line
                  yAxisId="focused"
                  type="monotone"
                  dataKey={focusedMetric}
                  name={metricLabel}
                  stroke="#2f6fed"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4 }}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border-light pt-3 text-xs text-text-secondary">
        {isCompare ? (
          <>
            <span className="inline-flex items-center gap-2">
              <span className="h-0.5 w-5 bg-blue-600" />
              {activeUsersLabel}
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-0 w-5 border-t border-dashed border-text-secondary" />
              {interactionsLabel}
            </span>
          </>
        ) : (
          <span className="inline-flex items-center gap-2">
            <span className="h-0.5 w-5 bg-blue-600" />
            {metricLabel} ·{' '}
            {localize('com_ui_admin_overview_daily_total', {
              0: formatCompactNumber(
                data.reduce((sum, day) => sum + day[focusedMetric], 0),
                locale,
              ),
            })}
          </span>
        )}
      </div>
    </section>
  );
}

const getCellValue = (cell: OverviewHeatmapCell, metric: HeatmapMetric): number => cell[metric];

function UsageHeatmap({
  viewModel,
  isLoading,
  locale,
}: Pick<OverviewInsightsProps, 'viewModel' | 'isLoading' | 'locale'>) {
  const localize = useLocalize();
  const [metric, setMetric] = useState<HeatmapMetric>('activeUsers');
  const [hoveredCell, setHoveredCell] = useState<{
    cell: OverviewHeatmapCell;
    day: string;
    left: number;
    top: number;
  } | null>(null);
  const data = viewModel?.heatmap ?? [];
  const values = data.map((cell) => getCellValue(cell, metric));
  const maxValue = Math.max(...values, 0);
  const cells = new Map(data.map((cell) => [`${cell.dayIndex}-${cell.hour}`, cell]));
  const dayLabels = [
    localize('com_ui_admin_overview_day_monday'),
    localize('com_ui_admin_overview_day_tuesday'),
    localize('com_ui_admin_overview_day_wednesday'),
    localize('com_ui_admin_overview_day_thursday'),
    localize('com_ui_admin_overview_day_friday'),
    localize('com_ui_admin_overview_day_saturday'),
    localize('com_ui_admin_overview_day_sunday'),
  ];
  const options: Array<{ value: HeatmapMetric; label: string }> = [
    { value: 'activeUsers', label: localize('com_ui_admin_overview_active_users') },
    { value: 'interactions', label: localize('com_ui_admin_overview_interactions') },
    { value: 'tokens', label: localize('com_ui_tokens') },
  ];
  return (
    <section className="bg-surface-secondary/30 rounded-xl border border-border-light p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionHeading
          title={localize('com_ui_admin_overview_usage_cadence')}
          description={localize('com_ui_admin_overview_usage_cadence_desc')}
        />
        <div className="inline-flex rounded-lg border border-border-light bg-surface-primary p-0.5">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setMetric(option.value)}
              className={cn(
                'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors',
                metric === option.value
                  ? 'bg-surface-tertiary text-text-primary'
                  : 'text-text-secondary hover:text-text-primary',
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading && <LoadingBlock className="mt-4 h-[220px] w-full" />}
      {!isLoading && data.length === 0 && (
        <div className="mt-4 flex h-[220px] items-center justify-center rounded-lg border border-dashed border-border-light px-5 text-center text-sm text-text-secondary">
          {localize('com_ui_admin_overview_heatmap_empty')}
        </div>
      )}
      {!isLoading && data.length > 0 && (
        <div className="mt-4 overflow-x-auto pb-1">
          <div className="min-w-[640px]">
            <div className="mb-1 grid grid-cols-[72px_repeat(24,minmax(20px,1fr))] gap-1">
              <div />
              {Array.from({ length: 24 }, (_, hour) => (
                <div key={hour} className="text-center text-[10px] text-text-tertiary">
                  {hour % 3 === 0 ? hour : ''}
                </div>
              ))}
            </div>
            <div className="space-y-1">
              {dayLabels.map((day, dayIndex) => (
                <div key={day} className="grid grid-cols-[72px_repeat(24,minmax(20px,1fr))] gap-1">
                  <div className="flex items-center truncate pr-2 text-[11px] text-text-secondary">
                    {day}
                  </div>
                  {Array.from({ length: 24 }, (_, hour) => {
                    const cell = cells.get(`${dayIndex}-${hour}`);
                    const value = cell ? getCellValue(cell, metric) : 0;
                    const intensity = maxValue === 0 ? 0 : value / maxValue;
                    return (
                      <div
                        key={hour}
                        onMouseEnter={(event) => {
                          const bounds = event.currentTarget.getBoundingClientRect();
                          setHoveredCell({
                            cell: cell ?? {
                              dayIndex,
                              hour,
                              activeUsers: 0,
                              interactions: 0,
                              tokens: 0,
                              ptuTokens: 0,
                              billableTokens: 0,
                            },
                            day,
                            left: Math.min(
                              Math.max(bounds.left + bounds.width / 2, 130),
                              window.innerWidth - 130,
                            ),
                            top: bounds.top - 8,
                          });
                        }}
                        onMouseLeave={() => setHoveredCell(null)}
                        className="aspect-square min-h-5 rounded-[3px] border border-blue-700/5 transition-transform hover:scale-110 hover:ring-2 hover:ring-blue-600/30"
                        style={{
                          backgroundColor: `rgba(47, 111, 237, ${0.06 + intensity * 0.86})`,
                        }}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      <div className="mt-3 flex items-center justify-between text-[11px] text-text-secondary">
        <span>{localize('com_ui_admin_overview_toronto_time')}</span>
        <span>{localize('com_ui_admin_overview_heatmap_scale')}</span>
      </div>
      {hoveredCell && (
        <div
          className="pointer-events-none fixed z-40 w-60 -translate-x-1/2 -translate-y-full rounded-lg border border-border-light bg-surface-primary p-3 shadow-lg"
          style={{ left: hoveredCell.left, top: hoveredCell.top }}
        >
          <div className="text-xs font-semibold text-text-primary">
            {hoveredCell.day} · {hoveredCell.cell.hour.toString().padStart(2, '0')}:00
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            {options.map((option) => (
              <div key={option.value}>
                <div className="truncate text-[10px] text-text-tertiary">{option.label}</div>
                <div className="mt-0.5 text-xs font-semibold tabular-nums text-text-primary">
                  {formatCompactNumber(getCellValue(hoveredCell.cell, option.value), locale)}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-2 border-t border-border-light pt-2 text-[10px] text-text-secondary">
            {localize('com_ui_admin_overview_heatmap_average_note')}
          </div>
        </div>
      )}
    </section>
  );
}

function LimitPressure({
  viewModel,
  isLoading,
  locale,
}: Pick<OverviewInsightsProps, 'viewModel' | 'isLoading' | 'locale'>) {
  const localize = useLocalize();
  const [hoveredBand, setHoveredBand] = useState<HoveredLimitBand | null>(null);
  const bands = viewModel?.limitPressure?.bands;
  const bandItems: LimitBandItem[] = [
    {
      key: 'under80',
      value: bands?.under80 ?? 0,
      label: '< 80%',
      className: 'bg-blue-600',
      description: localize('com_ui_admin_overview_limit_band_healthy'),
    },
    {
      key: 'from80To89',
      value: bands?.from80To89 ?? 0,
      label: '80–89%',
      className: 'bg-amber-400',
      description: localize('com_ui_admin_overview_limit_band_approaching'),
    },
    {
      key: 'from90To99',
      value: bands?.from90To99 ?? 0,
      label: '90–99%',
      className: 'bg-amber-600',
      description: localize('com_ui_admin_overview_limit_band_near'),
    },
    {
      key: 'atOrOver100',
      value: bands?.atOrOver100 ?? 0,
      label: '≥ 100%',
      className: 'bg-red-600',
      description: localize('com_ui_admin_overview_limit_band_breached'),
    },
    {
      key: 'unlimited',
      value: bands?.unlimited ?? 0,
      label: localize('com_ui_admin_finops_unlimited'),
      className: 'bg-emerald-600',
      description: localize('com_ui_admin_overview_limit_band_unlimited'),
    },
  ];
  const total = bandItems.reduce((sum, band) => sum + band.value, 0);
  const showBandTooltip = (band: LimitBandItem, event: MouseEvent<HTMLElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    setHoveredBand({
      ...band,
      left: Math.min(Math.max(bounds.left + bounds.width / 2, 130), window.innerWidth - 130),
      top: bounds.top - 8,
    });
  };

  return (
    <section className="bg-surface-secondary/30 rounded-xl border border-border-light p-4 xl:col-span-4">
      <SectionHeading
        title={localize('com_ui_admin_overview_limit_pressure')}
        description={localize('com_ui_admin_overview_limit_pressure_desc')}
      />
      {isLoading && <LoadingBlock className="mt-4 h-[230px] w-full" />}
      {!isLoading && !bands && (
        <div className="mt-4 flex h-[230px] items-center justify-center text-center text-sm text-text-secondary">
          {localize('com_ui_admin_overview_limit_data_unavailable')}
        </div>
      )}
      {!isLoading && bands && (
        <div className="mt-5">
          <div className="flex h-3 overflow-hidden rounded-full bg-surface-tertiary">
            {bandItems.map((band) => (
              <div
                key={band.key}
                onMouseEnter={(event) => showBandTooltip(band, event)}
                onMouseLeave={() => setHoveredBand(null)}
                className={cn(
                  band.className,
                  'transition-opacity',
                  hoveredBand && hoveredBand.key !== band.key && 'opacity-35',
                )}
                style={{ width: total === 0 ? '0%' : `${(band.value / total) * 100}%` }}
              />
            ))}
          </div>
          <div className="mt-5 space-y-2.5">
            {bandItems.map((band) => (
              <div
                key={band.key}
                onMouseEnter={(event) => showBandTooltip(band, event)}
                onMouseLeave={() => setHoveredBand(null)}
                className={cn(
                  '-mx-2 flex items-center gap-2 rounded-md px-2 py-1 text-xs transition-colors',
                  hoveredBand?.key === band.key && 'bg-surface-primary',
                )}
              >
                <span className={cn('h-2.5 w-2.5 rounded-sm', band.className)} />
                <span className="flex-1 text-text-secondary">{band.label}</span>
                <span className="font-semibold tabular-nums text-text-primary">
                  {band.value.toLocaleString(locale)}
                </span>
                <span className="w-10 text-right tabular-nums text-text-tertiary">
                  {formatPercent(total === 0 ? 0 : (band.value / total) * 100, locale)}%
                </span>
              </div>
            ))}
          </div>
          <div className="mt-5 border-t border-border-light pt-3 text-xs text-text-secondary">
            {localize('com_ui_admin_overview_people_in_policy', {
              0: total.toLocaleString(locale),
            })}
            <div className="mt-1 text-[11px] text-text-tertiary">
              {localize('com_ui_admin_overview_limit_pressure_note')}
            </div>
          </div>
        </div>
      )}
      {hoveredBand && (
        <div
          className="pointer-events-none fixed z-40 w-64 -translate-x-1/2 -translate-y-full rounded-lg border border-border-light bg-surface-primary p-3 shadow-lg"
          style={{ left: hoveredBand.left, top: hoveredBand.top }}
        >
          <div className="flex items-center gap-2">
            <span className={cn('h-2.5 w-2.5 rounded-sm', hoveredBand.className)} />
            <span className="text-xs font-semibold text-text-primary">{hoveredBand.label}</span>
          </div>
          <div className="mt-2 text-sm font-semibold tabular-nums text-text-primary">
            {localize('com_ui_admin_overview_limit_band_people', {
              0: hoveredBand.value.toLocaleString(locale),
              1: formatPercent(total === 0 ? 0 : (hoveredBand.value / total) * 100, locale),
            })}
          </div>
          <div className="mt-1 text-xs leading-5 text-text-secondary">
            {hoveredBand.description}
          </div>
        </div>
      )}
    </section>
  );
}

function MixList({ data, locale }: { data: OverviewUsageMix[]; locale: string }) {
  if (data.length === 0) {
    return null;
  }

  return (
    <div className="space-y-3">
      {data.slice(0, 5).map((item) => (
        <div key={item.name}>
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="truncate font-medium text-text-primary">{item.name}</span>
            <span className="tabular-nums text-text-secondary">
              {formatPercent(item.percentage, locale)}%
            </span>
          </div>
          <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-tertiary">
            <div
              className="h-full rounded-full bg-blue-600"
              style={{ width: `${Math.min(Math.max(item.percentage, 0), 100)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  );
}

function MixDonut({
  data,
  locale,
  emptyLabel,
}: {
  data: Array<{ name: string; value: number }>;
  locale: string;
  emptyLabel: string;
}) {
  const filteredData = data.filter((item) => item.value > 0);

  if (filteredData.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center text-xs text-text-secondary">
        {emptyLabel}
      </div>
    );
  }

  return (
    <>
      <div className="h-36">
        <ResponsiveContainer
          width="100%"
          height="100%"
          minWidth={0}
          minHeight={0}
          initialDimension={{ width: 220, height: 144 }}
        >
          <PieChart>
            <Pie
              data={filteredData}
              dataKey="value"
              nameKey="name"
              innerRadius="54%"
              outerRadius="82%"
              paddingAngle={2}
              stroke="var(--surface-primary)"
              strokeWidth={2}
            >
              {filteredData.map((item, index) => (
                <Cell key={item.name} fill={MIX_COLORS[index % MIX_COLORS.length]} />
              ))}
            </Pie>
            <Tooltip
              formatter={(value) => formatCompactNumber(Number(value), locale)}
              contentStyle={{
                backgroundColor: 'var(--surface-primary)',
                border: '1px solid var(--border-light)',
                borderRadius: '8px',
                fontSize: '12px',
              }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-1 space-y-1.5">
        {filteredData.slice(0, 5).map((item, index) => (
          <div key={item.name} className="flex items-center gap-2 text-[11px]">
            <span
              className="h-2 w-2 shrink-0 rounded-sm"
              style={{ backgroundColor: MIX_COLORS[index % MIX_COLORS.length] }}
            />
            <span className="min-w-0 flex-1 truncate text-text-secondary">{item.name}</span>
            <span className="font-medium tabular-nums text-text-primary">
              {formatCompactNumber(item.value, locale)}
            </span>
          </div>
        ))}
      </div>
    </>
  );
}

function UsageMix({
  viewModel,
  isLoading,
  locale,
}: Pick<OverviewInsightsProps, 'viewModel' | 'isLoading' | 'locale'>) {
  const localize = useLocalize();
  const [view, setView] = useState<UsageMixView>('bars');
  const billing = viewModel?.billingUsage;
  const hasMix =
    (viewModel?.workloadUsage.length ?? 0) > 0 ||
    (viewModel?.modelUsage.length ?? 0) > 0 ||
    (billing?.ptuTokens ?? 0) + (billing?.billableTokens ?? 0) + (billing?.unknownTokens ?? 0) > 0;

  return (
    <section className="bg-surface-secondary/30 rounded-xl border border-border-light p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <SectionHeading
          title={localize('com_ui_admin_overview_usage_mix')}
          description={localize('com_ui_admin_overview_usage_mix_desc')}
        />
        <div className="inline-flex rounded-lg border border-border-light bg-surface-primary p-0.5">
          {(['bars', 'donuts'] as const).map((option) => (
            <button
              key={option}
              type="button"
              onClick={() => setView(option)}
              className={cn(
                'rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors active:translate-y-px',
                view === option
                  ? 'bg-surface-tertiary text-text-primary'
                  : 'text-text-secondary hover:text-text-primary',
              )}
            >
              {localize(
                option === 'bars'
                  ? 'com_ui_admin_overview_mix_bars'
                  : 'com_ui_admin_overview_mix_donuts',
              )}
            </button>
          ))}
        </div>
      </div>
      {isLoading && <LoadingBlock className="mt-4 h-[220px] w-full" />}
      {!isLoading && !hasMix && (
        <div className="mt-4 flex h-[220px] items-center justify-center text-sm text-text-secondary">
          {localize('com_ui_admin_overview_mix_empty')}
        </div>
      )}
      {!isLoading && hasMix && view === 'bars' && (
        <div className="mt-4 grid gap-5 lg:grid-cols-3">
          <div>
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              <CircleGauge className="h-3.5 w-3.5" aria-hidden="true" />
              {localize('com_ui_admin_overview_billing_mix')}
            </div>
            <div className="flex h-2.5 overflow-hidden rounded-full bg-surface-tertiary">
              <div className="bg-blue-600" style={{ width: `${billing?.ptuPercentage ?? 0}%` }} />
              <div
                className="bg-slate-500"
                style={{ width: `${billing?.billablePercentage ?? 0}%` }}
              />
            </div>
            <div className="mt-3 space-y-2 text-xs">
              <div className="flex justify-between gap-2">
                <span className="text-text-secondary">
                  {localize('com_ui_admin_finops_ptu_backed')}
                </span>
                <span className="font-medium tabular-nums text-text-primary">
                  {formatCompactNumber(billing?.ptuTokens ?? 0, locale)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-text-secondary">
                  {localize('com_ui_admin_finops_billable')}
                </span>
                <span className="font-medium tabular-nums text-text-primary">
                  {formatCompactNumber(billing?.billableTokens ?? 0, locale)}
                </span>
              </div>
              {(billing?.unknownTokens ?? 0) > 0 && (
                <div className="flex justify-between gap-2">
                  <span className="text-text-secondary">
                    {localize('com_ui_admin_overview_unclassified')}
                  </span>
                  <span className="font-medium tabular-nums text-text-primary">
                    {formatCompactNumber(billing?.unknownTokens ?? 0, locale)}
                  </span>
                </div>
              )}
            </div>
          </div>
          <div>
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {localize('com_ui_admin_overview_workloads')}
            </div>
            <MixList data={viewModel?.workloadUsage ?? []} locale={locale} />
          </div>
          <div>
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {localize('com_ui_admin_model_distribution')}
            </div>
            <MixList data={viewModel?.modelUsage ?? []} locale={locale} />
          </div>
        </div>
      )}
      {!isLoading && hasMix && view === 'donuts' && (
        <div className="mt-4 grid gap-5 lg:grid-cols-3">
          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {localize('com_ui_admin_overview_billing_mix')}
            </div>
            <MixDonut
              locale={locale}
              emptyLabel={localize('com_ui_admin_overview_mix_empty')}
              data={[
                {
                  name: localize('com_ui_admin_finops_ptu_backed'),
                  value: billing?.ptuTokens ?? 0,
                },
                {
                  name: localize('com_ui_admin_finops_billable'),
                  value: billing?.billableTokens ?? 0,
                },
                {
                  name: localize('com_ui_admin_overview_unclassified'),
                  value: billing?.unknownTokens ?? 0,
                },
              ]}
            />
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {localize('com_ui_admin_overview_workloads')}
            </div>
            <MixDonut
              locale={locale}
              emptyLabel={localize('com_ui_admin_overview_mix_empty')}
              data={(viewModel?.workloadUsage ?? []).map((item) => ({
                name: item.name,
                value: item.tokens,
              }))}
            />
          </div>
          <div>
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-text-secondary">
              {localize('com_ui_admin_model_distribution')}
            </div>
            <MixDonut
              locale={locale}
              emptyLabel={localize('com_ui_admin_overview_mix_empty')}
              data={(viewModel?.modelUsage ?? []).map((item) => ({
                name: item.name,
                value: item.tokens,
              }))}
            />
          </div>
        </div>
      )}
    </section>
  );
}

function OperationalStatus({
  viewModel,
  isLoading,
  locale,
  retentionStatus,
  retentionIsOverdue,
  retentionDays,
}: OverviewInsightsProps) {
  const localize = useLocalize();
  const latest = viewModel?.freshness.latestTransactionAt;
  const services = viewModel?.serviceUsage ?? [];
  const measuredServices = services.filter((service) => service.measuredCoveragePercent > 0).length;
  const statusItems = [
    {
      icon: Clock3,
      label: localize('com_ui_admin_overview_data_freshness'),
      value: latest
        ? new Date(latest).toLocaleString(locale, {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: viewModel?.timezone,
          })
        : localize('com_ui_admin_overview_not_available'),
      warning: !latest,
    },
    {
      icon: Bot,
      label: localize('com_ui_admin_overview_service_coverage'),
      value: localize('com_ui_admin_overview_measured_services', {
        0: measuredServices,
        1: services.length,
      }),
      warning: services.length > 0 && measuredServices < services.length,
    },
    {
      icon: CheckCircle2,
      label: localize('com_ui_admin_retention_health_title'),
      value: `${retentionStatus}${retentionDays === null ? '' : ` · ${retentionDays} ${localize('com_ui_days')}`}`,
      warning: retentionIsOverdue,
    },
  ];

  return (
    <section className="bg-surface-secondary/30 rounded-xl border border-border-light px-4 py-3">
      <div className="grid divide-y divide-border-light lg:grid-cols-3 lg:divide-x lg:divide-y-0">
        {statusItems.map((item) => (
          <div
            key={item.label}
            className="flex min-w-0 items-center gap-3 py-2 lg:px-4 first:lg:pl-0"
          >
            <item.icon
              className={cn(
                'h-4 w-4 shrink-0',
                item.warning ? 'text-amber-600' : 'text-emerald-600',
              )}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="text-[11px] font-medium uppercase tracking-wide text-text-secondary">
                {item.label}
              </div>
              {isLoading ? (
                <LoadingBlock className="mt-1 h-4 w-32" />
              ) : (
                <div className="truncate text-xs font-medium text-text-primary">{item.value}</div>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

export default function AdminOverviewInsights(props: OverviewInsightsProps) {
  return (
    <>
      <OverviewSummaryStrip {...props} />
      <div className="grid gap-3 xl:grid-cols-12">
        <DailyActivity {...props} />
        <LimitPressure {...props} />
      </div>
      <UsageHeatmap {...props} />
      <UsageMix {...props} />
      <OperationalStatus {...props} />
    </>
  );
}
