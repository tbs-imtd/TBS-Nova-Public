import {
  addNovaCalendarDays,
  countNovaBusinessDays,
  getNovaBusinessDateKey,
  getNovaBusinessDayEnd,
  getNovaBusinessDayStart,
  getNovaMonthEndDate,
  isNovaBusinessDay,
  NOVA_BUSINESS_DAY_END_HOUR,
  NOVA_BUSINESS_TIME_ZONE,
} from 'librechat-data-provider';
import type {
  FinOpsPolicySettings,
  TAdminFinOpsCostFlow,
  TAdminFinOpsDailyTrend,
  TAdminFinOpsOverview,
} from 'librechat-data-provider';
import type { DateRange, DateRangePreset } from '../../components/DateRangeSelector';

const padDatePart = (value: number): string => String(value).padStart(2, '0');

const getLocalCalendarDateKey = (date: Date): string =>
  `${date.getFullYear()}-${padDatePart(date.getMonth() + 1)}-${padDatePart(date.getDate())}`;

const getMonthStartDateKey = (dateKey: string): string => `${dateKey.slice(0, 7)}-01`;

export function getFinOpsDateRange(
  preset: DateRangePreset,
  customStart?: Date,
  customEnd?: Date,
  now = new Date(),
): DateRange {
  const currentDate = getNovaBusinessDateKey(now);
  let startDateKey = currentDate;
  let endDateKey = currentDate;
  let resolvedPreset = preset;

  if (preset === 'yesterday') {
    startDateKey = addNovaCalendarDays(currentDate, -1);
    endDateKey = startDateKey;
  } else if (preset === 'thisWeek') {
    const weekday = new Date(`${currentDate}T12:00:00.000Z`).getUTCDay();
    startDateKey = addNovaCalendarDays(currentDate, -((weekday + 6) % 7));
  } else if (preset === 'last7days') {
    startDateKey = addNovaCalendarDays(currentDate, -6);
  } else if (preset === 'last30days') {
    startDateKey = addNovaCalendarDays(currentDate, -29);
  } else if (preset === 'last60days') {
    startDateKey = addNovaCalendarDays(currentDate, -59);
  } else if (preset === 'last90days') {
    startDateKey = addNovaCalendarDays(currentDate, -89);
  } else if (preset === 'last180days') {
    startDateKey = addNovaCalendarDays(currentDate, -179);
  } else if (preset === 'thisMonth') {
    startDateKey = getMonthStartDateKey(currentDate);
  } else if (preset === 'lastMonth') {
    endDateKey = addNovaCalendarDays(getMonthStartDateKey(currentDate), -1);
    startDateKey = getMonthStartDateKey(endDateKey);
  } else if (preset === 'yearToDate') {
    startDateKey = `${currentDate.slice(0, 4)}-01-01`;
  } else if (preset === 'custom') {
    if (customStart && customEnd) {
      startDateKey = getLocalCalendarDateKey(customStart);
      endDateKey = getLocalCalendarDateKey(customEnd);
    } else {
      resolvedPreset = 'last30days';
      startDateKey = addNovaCalendarDays(currentDate, -29);
    }
  }

  return {
    startDate: getNovaBusinessDayStart(startDateKey),
    endDate: getNovaBusinessDayEnd(endDateKey),
    preset: resolvedPreset,
  };
}

export type ForecastPoint = {
  date: string;
  actual?: number;
  forecast?: number;
  budget?: number;
};

type ForecastData = Pick<
  TAdminFinOpsOverview,
  'budgetCAD' | 'dailyTrend' | 'daysRemaining' | 'projectedMonthEndCAD'
>;

export function buildForecast(
  data?: ForecastData,
  includeForecast = true,
  now = new Date(),
): ForecastPoint[] {
  if (!data || data.dailyTrend.length === 0) {
    return [];
  }

  let cumulative = 0;
  const actual = data.dailyTrend.map((day) => {
    cumulative += day.spendCAD;
    return {
      date: day.date,
      actual: Math.round(cumulative * 100) / 100,
      budget: data.budgetCAD ?? undefined,
    };
  });
  const lastPoint = actual.at(-1);
  if (!lastPoint || !includeForecast) {
    return actual;
  }

  const currentDate = getNovaBusinessDateKey(now);
  const forecastAnchor =
    lastPoint.date < currentDate ? { ...lastPoint, date: currentDate } : lastPoint;
  const firstForecastDate = addNovaCalendarDays(forecastAnchor.date, 1);
  const monthEnd = getNovaMonthEndDate(forecastAnchor.date);
  const futureBusinessDays = countNovaBusinessDays(firstForecastDate, monthEnd);
  const remainingEquivalentDays = Math.max(0, data.daysRemaining);
  const currentBusinessDayRemaining = Math.min(
    1,
    Math.max(0, remainingEquivalentDays - futureBusinessDays),
  );
  const dailyForecast =
    remainingEquivalentDays > 0
      ? Math.max(0, (data.projectedMonthEndCAD - cumulative) / remainingEquivalentDays)
      : 0;
  const forecast: ForecastPoint[] = [{ ...forecastAnchor, forecast: forecastAnchor.actual }];
  let projected = cumulative;

  if (currentBusinessDayRemaining > 0) {
    projected += dailyForecast * currentBusinessDayRemaining;
    const currentBusinessDayClose = new Date(
      getNovaBusinessDayStart(forecastAnchor.date).getTime() +
        NOVA_BUSINESS_DAY_END_HOUR * 60 * 60 * 1000,
    );
    forecast.push({
      date: currentBusinessDayClose.toISOString(),
      forecast: Math.round(projected * 100) / 100,
      budget: data.budgetCAD ?? undefined,
    });
  }

  for (
    let dateKey = firstForecastDate;
    dateKey <= monthEnd;
    dateKey = addNovaCalendarDays(dateKey, 1)
  ) {
    if (isNovaBusinessDay(dateKey)) {
      projected += dailyForecast;
    }
    forecast.push({
      date: dateKey,
      forecast: Math.round(projected * 100) / 100,
      budget: data.budgetCAD ?? undefined,
    });
  }

  const actualBeforeForecast =
    forecastAnchor.date === lastPoint.date ? actual.slice(0, -1) : actual;
  return [...actualBeforeForecast, ...forecast];
}

export const FINOPS_COLORS = {
  navy: '#26374a',
  blue: '#2563eb',
  blueLight: '#93c5fd',
  teal: '#0f766e',
  green: '#059669',
  amber: '#d97706',
  red: '#dc2626',
  violet: '#7c3aed',
  slate: '#64748b',
};

export function formatCAD(value: number): string {
  return new Intl.NumberFormat('en-CA', {
    style: 'currency',
    currency: 'CAD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function formatCompactCAD(value: number): string {
  if (Math.abs(value) >= 1000) {
    return `$${(value / 1000).toFixed(1)}K`;
  }
  if (Math.abs(value) < 1) {
    return `$${value.toFixed(2)}`;
  }
  return `$${value.toFixed(0)}`;
}

export function formatTokens(value: number): string {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(1)}M`;
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(1)}K`;
  }
  return value.toLocaleString('en-CA');
}

export function formatDate(date: string): string {
  const value = /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? new Date(`${date}T12:00:00.000Z`)
    : new Date(date);
  return value.toLocaleDateString('en-CA', {
    month: 'short',
    day: 'numeric',
    timeZone: NOVA_BUSINESS_TIME_ZONE,
  });
}

export function applyPublishedFinOpsPolicy(
  data: TAdminFinOpsOverview | undefined,
  settings: FinOpsPolicySettings | undefined,
): TAdminFinOpsOverview | undefined {
  if (!data) {
    return undefined;
  }

  const budgetCAD = settings?.organizationMonthlyBudgetCAD ?? null;
  return {
    ...data,
    budgetCAD,
    budgetUtilization:
      budgetCAD != null && budgetCAD > 0
        ? Math.round((data.totalSpendCAD / budgetCAD) * 1000) / 10
        : null,
  };
}

export type ComparisonTrendPoint = {
  index: number;
  currentDate?: string;
  comparisonDate?: string;
  currentSpendCAD?: number;
  comparisonSpendCAD?: number;
};

export function buildComparisonTrend(
  current: TAdminFinOpsDailyTrend[],
  comparison: TAdminFinOpsDailyTrend[],
): ComparisonTrendPoint[] {
  const length = Math.max(current.length, comparison.length);
  return Array.from({ length }, (_, index) => ({
    index,
    currentDate: current[index]?.date,
    comparisonDate: comparison[index]?.date,
    currentSpendCAD: current[index]?.spendCAD,
    comparisonSpendCAD: comparison[index]?.spendCAD,
  }));
}

type SankeyNode = {
  name: string;
  group: 'tier' | 'workload' | 'model';
};

type SankeyLink = {
  source: number;
  target: number;
  value: number;
  workload: string;
};

export type FinOpsSankeyData = {
  nodes: SankeyNode[];
  links: SankeyLink[];
  total: number;
};

export function buildCostFlowSankey(
  flows: TAdminFinOpsCostFlow[],
  metric: 'cost' | 'tokens',
): FinOpsSankeyData {
  const nodes: SankeyNode[] = [];
  const nodeIndexes = new Map<string, number>();
  const links = new Map<string, SankeyLink>();
  let total = 0;

  const getNodeIndex = (name: string, group: SankeyNode['group']): number => {
    const key = `${group}:${name}`;
    const existing = nodeIndexes.get(key);
    if (existing !== undefined) {
      return existing;
    }

    const index = nodes.length;
    nodes.push({ name, group });
    nodeIndexes.set(key, index);
    return index;
  };

  const addLink = (source: number, target: number, value: number, workload: string): void => {
    const key = `${source}:${target}`;
    const existing = links.get(key);
    if (existing) {
      existing.value += value;
      return;
    }
    links.set(key, { source, target, value, workload });
  };

  for (const flow of flows) {
    const value = metric === 'cost' ? flow.spendCAD : flow.tokens;
    if (value <= 0) {
      continue;
    }

    const tierIndex = getNodeIndex(flow.accountType, 'tier');
    const workloadIndex = getNodeIndex(flow.workload, 'workload');
    const modelIndex = getNodeIndex(flow.model, 'model');
    total += value;
    addLink(tierIndex, workloadIndex, value, flow.workload);
    addLink(workloadIndex, modelIndex, value, flow.workload);
  }

  return { nodes, links: [...links.values()], total };
}
