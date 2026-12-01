import { useMemo, useState } from 'react';
import { Download, Info, RotateCcw } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceDot,
  ResponsiveContainer,
  Sankey,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Button } from '@librechat/client';
import type { TAdminFinOpsOverview, TAdminFinOpsParams } from 'librechat-data-provider';
import type { SankeyLinkProps, SankeyNodeProps } from 'recharts';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';
import {
  FINOPS_COLORS,
  buildComparisonTrend,
  buildCostFlowSankey,
  formatCAD,
  formatCompactCAD,
  formatDate,
  formatTokens,
} from './finOpsUtils';

type Props = {
  data?: TAdminFinOpsOverview;
  isLoading: boolean;
  filters: Pick<TAdminFinOpsParams, 'accountType' | 'workload' | 'model' | 'usageType'>;
  onFilterChange: (filters: Props['filters']) => void;
  onExport: () => void;
};

type FilterKey = keyof Props['filters'];

type FlowNodeGroups = {
  tier: string[];
  workload: string[];
  model: string[];
};

type ActiveFlow = {
  workload: string;
  model?: string;
};

type DominantModel = {
  name: string;
  spendCAD: number;
  tokens: number;
};

type ModelTotals = {
  spendCAD: number;
  tokens: number;
};

type WorkloadModelTotals = ModelTotals & {
  workload: string;
  model: string;
};

const FLOW_COLORS = [
  FINOPS_COLORS.blue,
  FINOPS_COLORS.teal,
  FINOPS_COLORS.violet,
  FINOPS_COLORS.green,
  '#0891b2',
  '#4f46e5',
] as const;

const getFlowColor = (category: string): string => {
  let hash = 2_166_136_261;
  for (let index = 0; index < category.length; index++) {
    hash ^= category.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return FLOW_COLORS[(hash >>> 0) % FLOW_COLORS.length];
};

const getLinkWorkload = (payload: SankeyLinkProps['payload']): string =>
  'workload' in payload && typeof payload.workload === 'string' ? payload.workload : '';

const getNodeGroup = (payload: SankeyNodeProps['payload']): string =>
  'group' in payload && typeof payload.group === 'string' ? payload.group : '';

function InvestigationSkeleton() {
  return (
    <div className="space-y-3" aria-busy="true">
      <div className="h-20 animate-pulse rounded-xl bg-surface-secondary" />
      <div className="grid grid-cols-3 gap-3">
        <div className="col-span-2 h-[340px] animate-pulse rounded-xl bg-surface-secondary" />
        <div className="h-[340px] animate-pulse rounded-xl bg-surface-secondary" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="h-[360px] animate-pulse rounded-xl bg-surface-secondary" />
        <div className="h-[360px] animate-pulse rounded-xl bg-surface-secondary" />
      </div>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value?: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  const localize = useLocalize();
  return (
    <label className="flex min-w-0 flex-col gap-1 text-[11px] font-medium text-text-secondary">
      {label}
      <select
        value={value ?? 'all'}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 min-w-0 rounded-lg border border-border-light bg-surface-primary px-2.5 text-sm font-normal text-text-primary outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
      >
        <option value="all">{localize('com_ui_admin_finops_all')}</option>
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    </label>
  );
}

export default function FinOpsInvestigateTab({
  data,
  isLoading,
  filters,
  onFilterChange,
  onExport,
}: Props) {
  const localize = useLocalize();
  const [flowMetric, setFlowMetric] = useState<'cost' | 'tokens'>('cost');
  const [activeFlow, setActiveFlow] = useState<ActiveFlow>();
  const trend = useMemo(
    () => buildComparisonTrend(data?.dailyTrend ?? [], data?.comparison.dailyTrend ?? []),
    [data],
  );
  const sankey = useMemo(
    () => buildCostFlowSankey(data?.costFlow ?? [], flowMetric),
    [data?.costFlow, flowMetric],
  );
  const flowNodeGroups = useMemo(
    () =>
      sankey.nodes.reduce<FlowNodeGroups>(
        (groups, node) => {
          groups[node.group].push(node.name);
          return groups;
        },
        { tier: [], workload: [], model: [] },
      ),
    [sankey.nodes],
  );
  const flowColorMetadata = useMemo(() => {
    const modelTotals = new Map<string, ModelTotals>();
    const workloadModelTotals = new Map<string, WorkloadModelTotals>();
    for (const flow of data?.costFlow ?? []) {
      const currentModel = modelTotals.get(flow.model) ?? { spendCAD: 0, tokens: 0 };
      currentModel.spendCAD += flow.spendCAD;
      currentModel.tokens += flow.tokens;
      modelTotals.set(flow.model, currentModel);

      const workloadModelKey = `${flow.workload}\u0000${flow.model}`;
      const currentWorkloadModel = workloadModelTotals.get(workloadModelKey) ?? {
        workload: flow.workload,
        model: flow.model,
        spendCAD: 0,
        tokens: 0,
      };
      currentWorkloadModel.spendCAD += flow.spendCAD;
      currentWorkloadModel.tokens += flow.tokens;
      workloadModelTotals.set(workloadModelKey, currentWorkloadModel);
    }

    const modelColors = new Map(
      [...modelTotals.entries()]
        .sort(
          ([nameA, totalsA], [nameB, totalsB]) =>
            totalsB.spendCAD - totalsA.spendCAD ||
            totalsB.tokens - totalsA.tokens ||
            nameA.localeCompare(nameB),
        )
        .map(([name], index) => [name, FLOW_COLORS[index % FLOW_COLORS.length]]),
    );
    const dominantModels = new Map<string, DominantModel>();
    for (const totals of workloadModelTotals.values()) {
      const current = dominantModels.get(totals.workload);
      const isDominant =
        !current ||
        totals.spendCAD > current.spendCAD ||
        (totals.spendCAD === current.spendCAD && totals.tokens > current.tokens) ||
        (totals.spendCAD === current.spendCAD &&
          totals.tokens === current.tokens &&
          totals.model.localeCompare(current.name) < 0);
      if (isDominant) {
        dominantModels.set(totals.workload, {
          name: totals.model,
          spendCAD: totals.spendCAD,
          tokens: totals.tokens,
        });
      }
    }

    return { dominantModelByWorkload: dominantModels, modelColorByName: modelColors };
  }, [data?.costFlow]);
  const { dominantModelByWorkload, modelColorByName } = flowColorMetadata;
  const getModelColor = (model: string): string =>
    modelColorByName.get(model) ?? getFlowColor(model);
  const peak = useMemo(() => {
    if (trend.length === 0) {
      return null;
    }
    return trend.reduce((highest, point) =>
      (point.currentSpendCAD ?? 0) > (highest.currentSpendCAD ?? 0) ? point : highest,
    );
  }, [trend]);

  const formatFlowValue = (value: number): string =>
    flowMetric === 'cost' ? formatCAD(value) : formatTokens(value);

  const formatFlowShare = (value: number): string => {
    if (sankey.total <= 0) {
      return '0%';
    }
    return `${Math.round((value / sankey.total) * 1000) / 10}%`;
  };

  const renderFlowLink = (props: SankeyLinkProps) => {
    const workload = getLinkWorkload(props.payload);
    const sourceName = props.payload.source.name;
    const targetName = props.payload.target.name;
    const targetGroup = getNodeGroup(props.payload.target);
    const model = targetGroup === 'model' ? targetName : undefined;
    const isActive =
      !activeFlow ||
      (activeFlow.workload === workload &&
        (!activeFlow.model || targetGroup === 'workload' || activeFlow.model === targetName));
    let strokeOpacity = 0.3;
    if (activeFlow) {
      strokeOpacity = isActive ? 0.64 : 0.06;
    }
    const accessibleLabel = `${sourceName} → ${targetName}: ${formatFlowValue(
      Number(props.payload.value),
    )} (${formatFlowShare(Number(props.payload.value))})`;
    const path = `M${props.sourceX},${props.sourceY} C${props.sourceControlX},${props.sourceY} ${props.targetControlX},${props.targetY} ${props.targetX},${props.targetY}`;

    return (
      <path
        d={path}
        fill="none"
        stroke={getModelColor(
          targetGroup === 'workload'
            ? (dominantModelByWorkload.get(targetName)?.name ?? targetName)
            : targetName,
        )}
        strokeWidth={Math.max(props.linkWidth, 1)}
        strokeOpacity={strokeOpacity}
        tabIndex={0}
        role="img"
        aria-label={accessibleLabel}
        className="outline-none transition-[stroke-opacity] duration-150"
        style={{ outline: 'none' }}
        onMouseEnter={() => setActiveFlow({ workload, model })}
        onMouseLeave={() => setActiveFlow(undefined)}
        onFocus={() => setActiveFlow({ workload, model })}
        onBlur={() => setActiveFlow(undefined)}
      >
        <title>{accessibleLabel}</title>
      </path>
    );
  };

  const renderFlowNode = (props: SankeyNodeProps) => {
    const group = getNodeGroup(props.payload);
    const value = formatFlowValue(Number(props.payload.value));
    const accessibleLabel = `${props.payload.name}: ${value}`;
    let fill = getFlowColor(props.payload.name);
    if (group === 'tier') {
      fill = FINOPS_COLORS.navy;
    } else if (group === 'workload') {
      fill = getModelColor(
        dominantModelByWorkload.get(props.payload.name)?.name ?? props.payload.name,
      );
    } else if (group === 'model') {
      fill = getModelColor(props.payload.name);
    }

    return (
      <rect
        x={props.x}
        y={props.y}
        width={props.width}
        height={props.height}
        rx={2}
        fill={fill}
        fillOpacity={0.84}
        tabIndex={0}
        role="img"
        aria-label={accessibleLabel}
        className="outline-none transition-opacity focus:opacity-75"
        style={{ outline: 'none' }}
      >
        <title>{accessibleLabel}</title>
      </rect>
    );
  };

  const updateFilter = (key: FilterKey, value: string) => {
    onFilterChange({ ...filters, [key]: value === 'all' ? undefined : value });
  };

  const resetFilters = () => onFilterChange({});
  const hasFilters = Object.values(filters).some(Boolean);
  const usageTypes = [
    { value: 'billable', label: localize('com_ui_admin_finops_billable') },
    { value: 'ptu', label: localize('com_ui_admin_finops_ptu_backed') },
  ];

  if (isLoading) {
    return <InvestigationSkeleton />;
  }

  return (
    <div className="space-y-3">
      <section className="rounded-xl border border-border-light bg-surface-primary p-3">
        <div className="grid grid-cols-[repeat(4,minmax(0,1fr))_auto] items-end gap-2">
          <FilterSelect
            label={localize('com_ui_admin_finops_tier')}
            value={filters.accountType}
            options={data?.availableFilters.accountTypes ?? []}
            onChange={(value) => updateFilter('accountType', value)}
          />
          <FilterSelect
            label={localize('com_ui_admin_finops_workload')}
            value={filters.workload}
            options={data?.availableFilters.workloads ?? []}
            onChange={(value) => updateFilter('workload', value)}
          />
          <FilterSelect
            label={localize('com_ui_admin_finops_model')}
            value={filters.model}
            options={data?.availableFilters.models ?? []}
            onChange={(value) => updateFilter('model', value)}
          />
          <label className="flex min-w-0 flex-col gap-1 text-[11px] font-medium text-text-secondary">
            {localize('com_ui_admin_finops_usage_type')}
            <select
              value={filters.usageType ?? 'all'}
              onChange={(event) => updateFilter('usageType', event.target.value)}
              className="h-9 rounded-lg border border-border-light bg-surface-primary px-2.5 text-sm font-normal text-text-primary outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="all">{localize('com_ui_admin_finops_all_usage')}</option>
              {usageTypes.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
          </label>
          <Button variant="outline" size="sm" onClick={resetFilters} disabled={!hasFilters}>
            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
            {localize('com_ui_admin_finops_reset')}
          </Button>
        </div>
      </section>

      <div className="bg-surface-secondary/40 flex items-center justify-between rounded-lg border border-border-light px-3 py-2 text-xs text-text-secondary">
        <span>
          {localize('com_ui_admin_finops_comparing_periods', {
            currentStart: formatDate(data?.dateRange.start ?? ''),
            currentEnd: formatDate(data?.dateRange.end ?? ''),
            compareStart: formatDate(data?.comparison.dateRange.start ?? ''),
            compareEnd: formatDate(data?.comparison.dateRange.end ?? ''),
          })}
        </span>
        <span className="flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          {localize('com_ui_admin_finops_data_quality_good')}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <section className="col-span-2 rounded-xl border border-border-light bg-surface-primary p-4">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-sm font-semibold text-text-primary">
                {localize('com_ui_admin_finops_actual_cost_over_time')}
              </h3>
              <p className="mt-0.5 text-xs text-text-secondary">
                {localize('com_ui_admin_finops_cost_over_time_desc')}
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-text-secondary">
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-4 bg-blue-600" />
                {localize('com_ui_admin_finops_current_period')}
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-4 border-t-2 border-dashed border-slate-400" />
                {localize('com_ui_admin_finops_comparison_period')}
              </span>
            </div>
          </div>
          <ResponsiveContainer width="100%" height={250}>
            <LineChart data={trend} margin={{ top: 22, right: 16, bottom: 0, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--border-light)" vertical={false} />
              <XAxis
                dataKey="index"
                tickFormatter={(index) => {
                  const point = trend[Number(index)];
                  return point?.currentDate ? formatDate(point.currentDate) : '';
                }}
                tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tickFormatter={formatCompactCAD}
                tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                axisLine={false}
                tickLine={false}
                width={48}
              />
              <Tooltip
                formatter={(value) => formatCAD(Number(value))}
                labelFormatter={(index) => {
                  const point = trend[Number(index)];
                  return point?.currentDate ? formatDate(point.currentDate) : '';
                }}
                contentStyle={{
                  background: 'var(--surface-primary)',
                  border: '1px solid var(--border-light)',
                  borderRadius: 8,
                  fontSize: 12,
                }}
              />
              <Line
                dataKey="currentSpendCAD"
                stroke={FINOPS_COLORS.blue}
                strokeWidth={2.5}
                dot={false}
                name={localize('com_ui_admin_finops_current_period')}
              />
              <Line
                dataKey="comparisonSpendCAD"
                stroke={FINOPS_COLORS.slate}
                strokeWidth={1.75}
                strokeDasharray="5 4"
                dot={false}
                name={localize('com_ui_admin_finops_comparison_period')}
              />
              {peak?.currentSpendCAD != null && (
                <ReferenceDot
                  x={peak.index}
                  y={peak.currentSpendCAD}
                  r={4}
                  fill={FINOPS_COLORS.green}
                  stroke="white"
                  label={{
                    value: localize('com_ui_admin_finops_peak_daily_cost'),
                    position: 'right',
                    offset: 8,
                    fontSize: 10,
                    fill: 'var(--text-secondary)',
                  }}
                />
              )}
            </LineChart>
          </ResponsiveContainer>
          <div className="grid grid-cols-4 divide-x divide-border-light border-t border-border-light pt-3">
            <div>
              <div className="text-[11px] uppercase tracking-wide text-text-secondary">
                {localize('com_ui_admin_finops_current_total')}
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-text-primary">
                {formatCAD(data?.totalSpendCAD ?? 0)}
              </div>
            </div>
            <div className="pl-4">
              <div className="text-[11px] uppercase tracking-wide text-text-secondary">
                {localize('com_ui_admin_finops_comparison_total')}
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-text-primary">
                {formatCAD(data?.comparison.totalSpendCAD ?? 0)}
              </div>
            </div>
            <div className="pl-4">
              <div className="text-[11px] uppercase tracking-wide text-text-secondary">
                {localize('com_ui_admin_finops_change')}
              </div>
              <div
                className={cn(
                  'mt-1 text-lg font-semibold tabular-nums',
                  (data?.comparison.changeCAD ?? 0) > 0 ? 'text-amber-600' : 'text-emerald-600',
                )}
              >
                {(data?.comparison.changeCAD ?? 0) > 0 ? '+' : ''}
                {formatCAD(data?.comparison.changeCAD ?? 0)}
              </div>
            </div>
            <div className="pl-4">
              <div className="text-[11px] uppercase tracking-wide text-text-secondary">
                {localize('com_ui_admin_finops_daily_average')}
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums text-text-primary">
                {formatCAD(
                  data?.dailyTrend.length ? (data?.totalSpendCAD ?? 0) / data.dailyTrend.length : 0,
                )}
              </div>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-border-light bg-surface-primary p-4">
          <div>
            <h3 className="text-sm font-semibold text-text-primary">
              {localize('com_ui_admin_finops_top_cost_drivers')}
            </h3>
            <p className="mt-0.5 text-xs text-text-secondary">
              {localize('com_ui_admin_finops_cost_drivers_desc')}
            </p>
          </div>
          {(data?.costDrivers.length ?? 0) === 0 ? (
            <div className="flex h-[250px] items-center justify-center text-sm text-text-secondary">
              {localize('com_ui_admin_finops_no_driver_changes')}
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={270}>
              <BarChart
                data={data?.costDrivers.slice(0, 6) ?? []}
                layout="vertical"
                margin={{ top: 12, right: 24, bottom: 0, left: 14 }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  stroke="var(--border-light)"
                  horizontal={false}
                />
                <XAxis
                  type="number"
                  tickFormatter={formatCompactCAD}
                  tick={{ fontSize: 10, fill: 'var(--text-secondary)' }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="label"
                  width={96}
                  tick={{ fontSize: 10, fill: 'var(--text-secondary)' }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  formatter={(value) => formatCAD(Number(value))}
                  contentStyle={{
                    background: 'var(--surface-primary)',
                    border: '1px solid var(--border-light)',
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="changeCAD" fill={FINOPS_COLORS.blue} radius={[0, 3, 3, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
          <div className="flex items-start gap-1.5 border-t border-border-light pt-2 text-[11px] text-text-secondary">
            <Info className="mt-0.5 h-3 w-3 flex-none" />
            {localize('com_ui_admin_finops_driver_method_note')}
          </div>
        </section>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <section className="rounded-xl border border-border-light bg-surface-primary p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-text-primary">
                {localize('com_ui_admin_finops_cost_flow_breakdown')}
              </h3>
              <p className="mt-0.5 text-xs text-text-secondary">
                {localize('com_ui_admin_finops_cost_flow_desc')}
              </p>
            </div>
            <div className="flex rounded-lg border border-border-light p-0.5 text-xs">
              {(['cost', 'tokens'] as const).map((metric) => (
                <button
                  key={metric}
                  type="button"
                  aria-pressed={flowMetric === metric}
                  onClick={() => {
                    setFlowMetric(metric);
                    setActiveFlow(undefined);
                  }}
                  className={cn(
                    'rounded-md px-2.5 py-1 transition',
                    flowMetric === metric
                      ? 'bg-surface-tertiary font-medium text-text-primary'
                      : 'text-text-secondary hover:text-text-primary',
                  )}
                >
                  {metric === 'cost'
                    ? localize('com_ui_admin_finops_cost_cad')
                    : localize('com_ui_tokens')}
                </button>
              ))}
            </div>
          </div>
          {sankey.links.length === 0 ? (
            <div className="flex h-[280px] items-center justify-center text-sm text-text-secondary">
              {localize('com_ui_admin_finops_no_cost_flow')}
            </div>
          ) : (
            <>
              <div className="mt-3 grid grid-cols-3 gap-3 text-[11px] text-text-secondary">
                {(
                  [
                    ['tier', localize('com_ui_admin_finops_tier')],
                    ['workload', localize('com_ui_admin_finops_workload')],
                    ['model', localize('com_ui_admin_finops_model')],
                  ] as const
                ).map(([group, label], index) => (
                  <div
                    key={group}
                    className={cn(
                      'min-w-0',
                      index === 1 && 'text-center',
                      index === 2 && 'text-right',
                    )}
                  >
                    <div className="font-medium uppercase tracking-wide">{label}</div>
                    <div
                      className={cn(
                        'mt-1 flex flex-wrap gap-1',
                        index === 1 && 'justify-center',
                        index === 2 && 'justify-end',
                      )}
                    >
                      {flowNodeGroups[group].map((name) => (
                        <span
                          key={name}
                          className="flex max-w-full items-center gap-1 truncate rounded bg-surface-secondary px-1.5 py-0.5 text-[10px] normal-case tracking-normal text-text-primary"
                        >
                          {group !== 'tier' && (
                            <span
                              className="h-1.5 w-1.5 flex-none rounded-full"
                              style={{
                                backgroundColor: getModelColor(
                                  group === 'workload'
                                    ? (dominantModelByWorkload.get(name)?.name ?? name)
                                    : name,
                                ),
                              }}
                              aria-hidden="true"
                            />
                          )}
                          {name}
                        </span>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
              <ResponsiveContainer width="100%" height={280}>
                <Sankey
                  data={sankey}
                  node={renderFlowNode}
                  link={renderFlowLink}
                  nodePadding={20}
                  nodeWidth={12}
                  margin={{ top: 8, right: 8, bottom: 8, left: 8 }}
                >
                  <Tooltip
                    formatter={(value) => {
                      const numericValue = Number(value);
                      return `${formatFlowValue(numericValue)} · ${formatFlowShare(numericValue)}`;
                    }}
                    contentStyle={{
                      background: 'var(--surface-primary)',
                      border: '1px solid var(--border-light)',
                      borderRadius: 8,
                      fontSize: 12,
                    }}
                  />
                </Sankey>
              </ResponsiveContainer>
            </>
          )}
          {(data?.byUsageType.find((item) => item.usageType === 'ptu')?.tokens ?? 0) > 0 && (
            <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
              {localize('com_ui_admin_finops_ptu_flow_note', {
                tokens: formatTokens(
                  data?.byUsageType.find((item) => item.usageType === 'ptu')?.tokens ?? 0,
                ),
              })}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-border-light bg-surface-primary p-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-text-primary">
                {localize('com_ui_admin_finops_investigation_details')}
              </h3>
              <p className="mt-0.5 text-xs text-text-secondary">
                {localize('com_ui_admin_finops_investigation_details_desc')}
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={onExport}>
              <Download className="mr-1.5 h-3.5 w-3.5" />
              {localize('com_ui_admin_finops_export_csv')}
            </Button>
          </div>
          <div className="mt-3 max-h-[380px] overflow-auto">
            <table className="w-full table-fixed border-collapse text-[11px]">
              <colgroup>
                <col className="w-[29%]" />
                <col className="w-[12%]" />
                <col className="w-[18%]" />
                <col className="w-[19%]" />
                <col className="w-[11%]" />
                <col className="w-[11%]" />
              </colgroup>
              <thead className="sticky top-0 z-10 bg-surface-primary">
                <tr className="border-b border-border-light text-left text-[10px] uppercase tracking-wide text-text-secondary">
                  <th className="px-2 py-2 font-medium">{localize('com_ui_user')}</th>
                  <th className="px-2 py-2 font-medium">{localize('com_ui_admin_finops_tier')}</th>
                  <th className="px-2 py-2 font-medium">
                    {localize('com_ui_admin_finops_workload')}
                  </th>
                  <th className="px-2 py-2 font-medium">{localize('com_ui_admin_finops_model')}</th>
                  <th className="px-2 py-2 text-right font-medium">{localize('com_ui_tokens')}</th>
                  <th className="px-2 py-2 text-right font-medium">
                    {localize('com_ui_admin_finops_cost_cad')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {(data?.details ?? []).slice(0, 25).map((row) => (
                  <tr
                    key={`${row.userId}:${row.workload}:${row.model}:${row.usageType}`}
                    className="border-border-light/70 hover:bg-surface-secondary/50 border-b"
                  >
                    <td className="px-2 py-2.5">
                      <div className="truncate font-medium text-text-primary">
                        {row.name || row.email || localize('com_ui_unknown')}
                      </div>
                      {row.name && row.email && (
                        <div className="mt-0.5 truncate text-[10px] text-text-secondary">
                          {row.email}
                        </div>
                      )}
                    </td>
                    <td
                      className="truncate px-2 py-2.5 text-text-secondary"
                      title={row.accountType}
                    >
                      {row.accountType}
                    </td>
                    <td className="truncate px-2 py-2.5 text-text-secondary" title={row.workload}>
                      {row.workload}
                    </td>
                    <td className="truncate px-2 py-2.5 text-text-secondary" title={row.model}>
                      {row.model}
                    </td>
                    <td className="px-2 py-2.5 text-right tabular-nums text-text-secondary">
                      {formatTokens(row.tokens)}
                    </td>
                    <td className="px-2 py-2.5 text-right font-medium tabular-nums text-text-primary">
                      {formatCAD(row.spendCAD)}
                      {row.usageType === 'ptu' && (
                        <span className="ml-1 rounded bg-emerald-100 px-1 py-0.5 text-[9px] uppercase text-emerald-800 dark:bg-emerald-900 dark:text-emerald-100">
                          PTU
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] text-text-secondary">
            <span>
              {localize('com_ui_admin_finops_showing_rows', {
                shown: Math.min(25, data?.details.length ?? 0),
                total: data?.details.length ?? 0,
              })}
            </span>
            <span>{localize('com_ui_admin_finops_named_user_access')}</span>
          </div>
        </section>
      </div>
    </div>
  );
}
