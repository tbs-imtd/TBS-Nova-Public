import { useEffect, useMemo, useRef, useState } from 'react';
import debounce from 'lodash/debounce';
import { useRecoilValue } from 'recoil';
import { ArrowDown, ArrowUp, RefreshCw, Search, ShieldCheck, Users, X } from 'lucide-react';
import { OGDialog, OGDialogContent, OGDialogDescription, OGDialogTitle } from '@librechat/client';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import {
  GUARDRAIL_REPORT_TIME_ZONE,
  easternWallTimeToUtc,
  monitoringRuleSchema,
  isRepeatedEasternWallTime,
  guardrailTimeOccurrenceSchema,
} from 'librechat-data-provider';
import type {
  GuardrailTimeOccurrence,
  GuardrailEventSort,
  GuardrailUserSort,
  MonitoringRule,
} from 'librechat-data-provider';
import type { DateRange } from '../components';
import { useGuardrailEventsQuery, useGuardrailMonitoringQuery } from '~/data-provider';
import { getInclusiveDateRangeDayCount } from '../components/adminOverviewDateUtils';
import { DateRangeSelector, formatCalendarDateKey, getDateRange } from '../components';
import { useLocalize } from '~/hooks';
import store from '~/store';
import { cn } from '~/utils';

const control =
  'rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-xs font-medium text-text-primary transition-colors hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text-primary disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:opacity-50';
const panel = 'overflow-hidden rounded-xl border border-border-light bg-surface-secondary/30';
const cell = 'px-4 py-3 text-left';
const headingCell = `${cell} text-xs font-medium text-text-secondary`;
const ruleColors = {
  self_harm: '#d55e00',
  violence: '#cc79a7',
  harmful_assistance: '#b38a00',
  jailbreak: '#0072b2',
  hate: '#009e73',
  sexual: '#8b5cf6',
  azure_content_filter: '#56b4e9',
} satisfies Record<MonitoringRule, string>;

function GuardrailRuleLabel({ rule, label }: { rule: MonitoringRule; label: string }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden="true"
        className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-inset ring-black/10 dark:ring-white/20"
        style={{ backgroundColor: ruleColors[rule] }}
      />
      {label}
    </span>
  );
}

type TimeWindow = {
  start: string;
  end: string;
  /** Only consulted when the wall-clock minute repeats at the fall clock change. */
  startOccurrence: GuardrailTimeOccurrence;
  endOccurrence: GuardrailTimeOccurrence;
};
const DEFAULT_TIMES: TimeWindow = {
  start: '00:00',
  end: '23:59',
  startOccurrence: 'earlier',
  endOccurrence: 'earlier',
};
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const easternDate = new Intl.DateTimeFormat('en-CA', {
  timeZone: GUARDRAIL_REPORT_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function isValidTimeWindow(from: string, to: string, times: TimeWindow) {
  if (!TIME_PATTERN.test(times.start) || !TIME_PATTERN.test(times.end)) return false;
  const start = easternWallTimeToUtc(from, times.start, times.startOccurrence);
  const end = easternWallTimeToUtc(to, times.end, times.endOccurrence);
  return start !== null && end !== null && start <= end;
}

function getGuardrailDateRange(preset: DateRange['preset']) {
  // Shared presets use calendar fields. The report's calendar is Eastern time, whatever the
  // browser's time zone, so "today" follows America/Toronto including DST.
  const [year, month, day] = easternDate.format(new Date()).split('-').map(Number);
  return getDateRange(preset, undefined, undefined, new Date(year, month - 1, day));
}

function createEasternTimestampFormatter(locale: string) {
  // Numeric fields stay ISO-like; the zone abbreviation is localized (EST/EDT, HNE/HAE).
  const formatter = new Intl.DateTimeFormat(locale.startsWith('fr') ? 'fr-CA' : 'en-CA', {
    timeZone: GUARDRAIL_REPORT_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  });
  return (value: string) => {
    const parts: Partial<Record<Intl.DateTimeFormatPartTypes, string>> = {};
    for (const part of formatter.formatToParts(new Date(value))) parts[part.type] = part.value;
    return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second} ${parts.timeZoneName}`;
  };
}

function SortButton({
  label,
  direction,
  onClick,
}: {
  label: string;
  direction?: 'ascending' | 'descending';
  onClick: () => void;
}) {
  const Icon = direction === 'ascending' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 rounded-md text-xs font-medium text-text-secondary hover:text-text-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text-primary"
    >
      {label}
      <Icon
        aria-hidden="true"
        className={cn('h-3.5 w-3.5', direction ? 'text-text-primary' : 'opacity-40')}
      />
    </button>
  );
}

export default function AdminCenterGuardrails() {
  const localize = useLocalize();
  const locale = useRecoilValue(store.lang) || 'en';
  const [dateRange, setDateRange] = useState<DateRange>(() => getGuardrailDateRange('last30days'));
  const [period, setPeriod] = useState<'day' | 'month'>('day');
  const [cursor, setCursor] = useState<string>();
  const [rule, setRule] = useState<MonitoringRule>();
  const [detailRule, setDetailRule] = useState<MonitoringRule>();
  const [selected, setSelected] = useState<{ userId: string; name: string | null } | null>(null);
  const [eventCursor, setEventCursor] = useState<string>();
  const [timeDraft, setTimeDraft] = useState<TimeWindow>(DEFAULT_TIMES);
  const [times, setTimes] = useState<TimeWindow>(DEFAULT_TIMES);
  const [timesReset, setTimesReset] = useState(false);
  const [userSort, setUserSort] = useState<GuardrailUserSort>('blocks_desc');
  const [eventSort, setEventSort] = useState<GuardrailEventSort>('newest');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const eventHeading = useRef<HTMLHeadingElement>(null);
  const detailTrigger = useRef<HTMLButtonElement | null>(null);
  const formatTimestamp = useMemo(() => createEasternTimestampFormatter(locale), [locale]);
  const applySearch = useMemo(
    () =>
      debounce((value: string) => {
        setSearch(value.trim());
        setCursor(undefined);
      }, 300),
    [],
  );
  useEffect(() => () => applySearch.cancel(), [applySearch]);
  const range = useMemo(() => {
    const from = formatCalendarDateKey(dateRange.startDate);
    const to = formatCalendarDateKey(dateRange.endDate);
    // The earlier occurrence is the API default, so only the standard-time choice is sent.
    const laterStart =
      times.startOccurrence === 'later' && isRepeatedEasternWallTime(from, times.start);
    const laterEnd = times.endOccurrence === 'later' && isRepeatedEasternWallTime(to, times.end);
    return {
      from,
      to,
      fromTime: times.start,
      toTime: times.end,
      ...(laterStart ? { fromOccurrence: 'later' as const } : {}),
      ...(laterEnd ? { toOccurrence: 'later' as const } : {}),
    };
  }, [dateRange, times]);
  const params = useMemo(
    () => ({
      ...range,
      period,
      sort: userSort,
      ...(search ? { search } : {}),
      ...(rule ? { rule } : {}),
      ...(cursor ? { cursor } : {}),
    }),
    [range, period, userSort, search, cursor, rule],
  );
  const summary = useGuardrailMonitoringQuery(params);
  const userDetails = useGuardrailEventsQuery(
    selected ? { ...range, userId: selected.userId } : null,
  );
  const customEvents = Boolean(detailRule || eventCursor || eventSort !== 'newest');
  const filteredEvents = useGuardrailEventsQuery(
    selected && customEvents
      ? {
          ...range,
          userId: selected.userId,
          sort: eventSort,
          ...(detailRule ? { rule: detailRule } : {}),
          ...(eventCursor ? { cursor: eventCursor } : {}),
        }
      : null,
  );
  const events = customEvents ? filteredEvents : userDetails;
  const timeError =
    timeDraft.start !== times.start ||
    timeDraft.end !== times.end ||
    timeDraft.startOccurrence !== times.startOccurrence ||
    timeDraft.endOccurrence !== times.endOccurrence;
  const edgeDates = { start: range.from, end: range.to };
  /** Repeated fall-back minutes are labelled with their zone so the window is unambiguous. */
  const formatEdge = (date: string, time: string, occurrence?: GuardrailTimeOccurrence) => {
    if (!isRepeatedEasternWallTime(date, time)) return `${date} ${time}`;
    const zone =
      occurrence === 'later'
        ? 'com_ui_admin_guardrails_zone_standard'
        : 'com_ui_admin_guardrails_zone_daylight';
    return `${date} ${time} ${localize(zone)}`;
  };
  const rangeLabel = `${formatEdge(range.from, range.fromTime, range.fromOccurrence)} – ${formatEdge(range.to, range.toTime, range.toOccurrence)}`;
  const ruleName = (rule: MonitoringRule) => localize(`com_ui_admin_guardrails_rule_${rule}`);
  const data = summary.isError ? undefined : summary.data;
  const noMatches = Boolean(search && data?.users.length === 0 && !summary.isFetching);
  const firstUsersUnavailable = !cursor || summary.isFetching;
  const nextUsersUnavailable = !data?.nextCursor || summary.isFetching;
  const firstEventsUnavailable = !eventCursor || events.isFetching;
  const nextEventsUnavailable = !events.data?.nextCursor || events.isFetching || events.isError;
  const maxRuleCount = Math.max(1, ...(data?.rules.map((row) => row.count) ?? []));
  const metrics = [
    { label: 'com_ui_admin_guardrails_blocks', value: data?.totalBlocks },
    { label: 'com_ui_admin_guardrails_users', value: data?.totalUsers },
    { label: 'com_ui_admin_guardrails_active_rules', value: data?.rules.length },
    {
      label: 'com_ui_admin_guardrails_daily_average',
      value: data
        ? data.totalBlocks / getInclusiveDateRangeDayCount(dateRange.startDate, dateRange.endDate)
        : undefined,
    },
  ];

  function openDetails(user: { userId: string; name: string | null }, trigger: HTMLButtonElement) {
    detailTrigger.current = trigger;
    setEventCursor(undefined);
    setDetailRule(rule);
    setEventSort('newest');
    setSelected(user);
  }

  function resetReport() {
    setCursor(undefined);
    setSelected(null);
    setEventCursor(undefined);
    setDetailRule(undefined);
  }

  function changeDateRange(selection: DateRange) {
    const from = formatCalendarDateKey(selection.startDate);
    const to = formatCalendarDateKey(selection.endDate);
    const valid = isValidTimeWindow(from, to, timeDraft);
    setDateRange(selection);
    setTimesReset(!valid);
    if (valid) {
      setTimes(timeDraft);
    } else {
      setTimeDraft(DEFAULT_TIMES);
      setTimes(DEFAULT_TIMES);
    }
    resetReport();
  }

  function changeTime(field: keyof TimeWindow, value: string) {
    const next = { ...timeDraft, [field]: value };
    setTimeDraft(next);
    setTimesReset(false);
    // Invalid or incomplete times keep the last valid report and show an inline error.
    if (!isValidTimeWindow(range.from, range.to, next)) return;
    setTimes(next);
    resetReport();
  }

  function sortUsers(column: 'name' | 'blocks' | 'latest') {
    const initial: GuardrailUserSort = column === 'name' ? 'name_asc' : `${column}_desc`;
    const reversed: GuardrailUserSort = column === 'name' ? 'name_desc' : `${column}_asc`;
    setUserSort(userSort === initial ? reversed : initial);
    setCursor(undefined);
  }

  function userSortState(column: 'name' | 'blocks' | 'latest') {
    if (!userSort.startsWith(column)) return undefined;
    return userSort.endsWith('asc') ? ('ascending' as const) : ('descending' as const);
  }

  function formatChartDate(value: string) {
    return new Intl.DateTimeFormat(locale, {
      month: 'short',
      ...(period === 'day' ? { day: 'numeric' as const } : { year: 'numeric' as const }),
      timeZone: 'UTC',
    }).format(new Date(`${value.length === 7 ? `${value}-01` : value}T00:00:00Z`));
  }

  return (
    <section
      aria-labelledby="guardrails-heading"
      className="flex flex-col gap-3 text-sm text-text-primary"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border-light pb-3">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <h1 id="guardrails-heading" className="text-lg font-semibold tracking-tight">
            {localize('com_ui_admin_guardrails')}
          </h1>
          <span className="flex items-center gap-1.5 text-xs text-text-secondary">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {localize('com_ui_admin_guardrails_content_free')}
          </span>
        </div>
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
          <label htmlFor="guardrails-rule-filter" className="sr-only">
            {localize('com_ui_admin_guardrails_type_filter')}
          </label>
          <select
            id="guardrails-rule-filter"
            value={rule ?? 'all'}
            className={cn(control, 'min-w-0 max-w-full')}
            onChange={(event) => {
              const parsed = monitoringRuleSchema.safeParse(event.target.value);
              setRule(parsed.success ? parsed.data : undefined);
              resetReport();
            }}
          >
            <option value="all">{localize('com_ui_admin_guardrails_all_types')}</option>
            {monitoringRuleSchema.options.map((value) => (
              <option key={value} value={value}>
                {ruleName(value)}
              </option>
            ))}
          </select>
          <DateRangeSelector
            value={dateRange.preset}
            customStartDate={dateRange.startDate}
            customEndDate={dateRange.endDate}
            today={easternDate.format(new Date())}
            onChange={changeDateRange}
          />
          <fieldset className="flex flex-wrap items-center gap-2">
            <legend className="sr-only">{localize('com_ui_admin_guardrails_time_range')}</legend>
            {(['start', 'end'] as const).map((edge) => {
              const occurrence = `${edge}Occurrence` as const;
              return (
                <div key={edge} className="flex flex-wrap items-center gap-2">
                  <label
                    className="flex items-center gap-1.5 text-xs text-text-secondary"
                    htmlFor={`guardrails-${edge}-time`}
                  >
                    {localize(
                      edge === 'start'
                        ? 'com_ui_admin_guardrails_start_time'
                        : 'com_ui_admin_guardrails_end_time',
                    )}
                    <input
                      id={`guardrails-${edge}-time`}
                      type="time"
                      step={60}
                      required
                      value={timeDraft[edge]}
                      onChange={(event) => changeTime(edge, event.target.value)}
                      aria-invalid={timeError || undefined}
                      aria-describedby={timeError ? 'guardrails-time-error' : undefined}
                      className={cn(control, 'tabular-nums')}
                    />
                  </label>
                  {/* A fall-back minute exists twice; the choice appears only when needed. */}
                  {isRepeatedEasternWallTime(edgeDates[edge], timeDraft[edge]) && (
                    <label
                      className="flex items-center gap-1.5 text-xs text-text-secondary"
                      htmlFor={`guardrails-${edge}-occurrence`}
                    >
                      {localize(
                        edge === 'start'
                          ? 'com_ui_admin_guardrails_start_occurrence'
                          : 'com_ui_admin_guardrails_end_occurrence',
                      )}
                      <select
                        id={`guardrails-${edge}-occurrence`}
                        value={timeDraft[occurrence]}
                        onChange={(event) =>
                          changeTime(
                            occurrence,
                            guardrailTimeOccurrenceSchema
                              .catch('earlier')
                              .parse(event.target.value),
                          )
                        }
                        aria-invalid={timeError || undefined}
                        aria-describedby={timeError ? 'guardrails-time-error' : undefined}
                        className={control}
                      >
                        <option value="earlier">
                          {localize('com_ui_admin_guardrails_occurrence_earlier')}
                        </option>
                        <option value="later">
                          {localize('com_ui_admin_guardrails_occurrence_later')}
                        </option>
                      </select>
                    </label>
                  )}
                </div>
              );
            })}
          </fieldset>
          <button
            type="button"
            className={control}
            disabled={summary.isFetching}
            onClick={() => {
              void summary.refetch();
              if (selected) {
                void userDetails.refetch();
                if (customEvents) void events.refetch();
              }
            }}
            aria-label={localize('com_ui_admin_guardrails_refresh')}
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </header>
      {timeError && (
        <p
          id="guardrails-time-error"
          role="alert"
          className="rounded-xl border border-border-heavy bg-surface-secondary p-3 text-xs"
        >
          {localize('com_ui_admin_guardrails_time_error')}
        </p>
      )}
      <p role="status" className={timesReset ? 'text-xs text-text-secondary' : 'sr-only'}>
        {timesReset && localize('com_ui_admin_guardrails_time_reset')}
      </p>
      <p role="status" aria-live="polite" className="sr-only">
        {summary.isFetching && localize('com_ui_loading')}
        {summary.isSuccess &&
          !summary.isFetching &&
          localize(
            noMatches ? 'com_ui_admin_guardrails_no_matches' : 'com_ui_admin_guardrails_loaded',
          )}
      </p>
      {summary.isError && (
        <p role="alert" className="rounded-xl border border-border-heavy bg-surface-secondary p-4">
          {localize('com_ui_admin_guardrails_error')}
        </p>
      )}
      <dl className={cn(panel, 'grid grid-cols-2 divide-border-light sm:grid-cols-4')}>
        {metrics.map((metric, index) => (
          <div
            key={metric.label}
            className={cn(
              'min-w-0 border-border-light px-4 py-3',
              index % 2 === 1 && 'border-l',
              index >= 2 && 'border-t sm:border-l sm:border-t-0',
            )}
          >
            <dt className="text-xs font-medium text-text-secondary">{localize(metric.label)}</dt>
            <dd className="mt-1 text-2xl font-semibold tabular-nums">
              {metric.value === undefined
                ? '—'
                : metric.value.toLocaleString(locale, { maximumFractionDigits: 1 })}
            </dd>
          </div>
        ))}
      </dl>
      <>
        {data?.totalBlocks === 0 && (
          <p className="rounded-xl border border-border-light p-4">
            {localize('com_ui_admin_guardrails_empty')}
          </p>
        )}
        <div className="grid gap-3 xl:grid-cols-3">
          <section aria-labelledby="guardrails-trend" className={cn(panel, 'xl:col-span-2')}>
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-light px-4 py-3">
              <div>
                <h2 id="guardrails-trend" className="font-semibold">
                  {localize('com_ui_admin_guardrails_trend')}
                </h2>
                <p className="mt-1 text-xs text-text-secondary">
                  {rangeLabel} · {localize('com_ui_admin_guardrails_timezone')}
                </p>
              </div>
              <div
                role="group"
                aria-label={localize('com_ui_admin_guardrails_period')}
                className="flex rounded-lg border border-border-light bg-surface-primary p-0.5"
              >
                {(['day', 'month'] as const).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={period === value}
                    className={cn(
                      'rounded-md px-3 py-1.5 text-xs font-medium focus-visible:outline focus-visible:outline-2 focus-visible:outline-text-primary',
                      period === value
                        ? 'bg-surface-tertiary text-text-primary'
                        : 'text-text-secondary hover:bg-surface-hover',
                    )}
                    onClick={() => {
                      setPeriod(value);
                      setCursor(undefined);
                    }}
                  >
                    {localize(
                      value === 'day'
                        ? 'com_ui_admin_guardrails_daily'
                        : 'com_ui_admin_guardrails_monthly',
                    )}
                  </button>
                ))}
              </div>
            </div>
            <div aria-hidden="true" className="h-64 px-3 pt-4">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <BarChart
                  data={data?.trend}
                  accessibilityLayer={false}
                  margin={{ top: 8, right: 12, left: -18, bottom: 0 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke="var(--border-light)"
                    vertical={false}
                  />
                  <XAxis
                    dataKey="date"
                    tickFormatter={formatChartDate}
                    tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                    tickLine={false}
                    axisLine={false}
                    minTickGap={24}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fontSize: 11, fill: 'var(--text-secondary)' }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <Tooltip
                    labelFormatter={(value) => formatChartDate(String(value))}
                    formatter={(value) => [
                      Number(value).toLocaleString(locale),
                      localize('com_ui_admin_guardrails_blocks'),
                    ]}
                    contentStyle={{
                      backgroundColor: 'var(--surface-primary)',
                      color: 'var(--text-primary)',
                      border: '1px solid var(--border-light)',
                      borderRadius: 8,
                    }}
                  />
                  <Bar
                    dataKey="count"
                    fill={rule ? ruleColors[rule] : '#2f6fed'}
                    radius={[3, 3, 0, 0]}
                    maxBarSize={32}
                    isAnimationActive={false}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <details className="border-t border-border-light px-4 py-3">
              <summary className="cursor-pointer text-xs font-medium focus-visible:outline">
                {localize('com_ui_admin_guardrails_trend_table')}
              </summary>
              <div
                className="mt-3 max-h-64 overflow-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-text-primary"
                role="group"
                aria-label={localize('com_ui_admin_guardrails_trend')}
                tabIndex={0}
              >
                <table className="w-full">
                  <caption className="sr-only">{localize('com_ui_admin_guardrails_trend')}</caption>
                  <thead>
                    <tr>
                      <th scope="col" className={headingCell}>
                        {localize('com_ui_admin_guardrails_date')}
                      </th>
                      <th scope="col" className={headingCell}>
                        {localize('com_ui_admin_guardrails_blocks')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-light">
                    {data?.trend.map((row) => (
                      <tr key={row.date}>
                        <th scope="row" className={cn(cell, 'font-normal')}>
                          {row.date}
                        </th>
                        <td className={cn(cell, 'tabular-nums')}>
                          {row.count.toLocaleString(locale)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>
          <section aria-labelledby="guardrails-rules" className={panel}>
            <div className="border-b border-border-light px-4 py-3">
              <h2 id="guardrails-rules" className="font-semibold">
                {localize('com_ui_admin_guardrails_rules')}
              </h2>
              <p className="mt-1 text-xs text-text-secondary">
                {localize('com_ui_admin_guardrails_rule_description')}
              </p>
            </div>
            <table className="w-full">
              <caption className="sr-only">{localize('com_ui_admin_guardrails_rules')}</caption>
              <thead className="sr-only">
                <tr>
                  <th scope="col">{localize('com_ui_admin_guardrails_rule')}</th>
                  <th scope="col">{localize('com_ui_admin_guardrails_blocks')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-light">
                {data?.rules.map((row) => (
                  <tr key={row.rule}>
                    <th scope="row" className={cn(cell, 'font-normal')}>
                      <GuardrailRuleLabel rule={row.rule} label={ruleName(row.rule)} />
                      <span
                        aria-hidden="true"
                        className="mt-2 block h-1.5 rounded-full bg-surface-tertiary"
                      >
                        <span
                          className="block h-full rounded-full"
                          style={{
                            width: `${(row.count / maxRuleCount) * 100}%`,
                            backgroundColor: ruleColors[row.rule],
                          }}
                        />
                      </span>
                    </th>
                    <td className={cn(cell, 'w-16 text-right font-semibold tabular-nums')}>
                      {row.count.toLocaleString(locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>
        <section aria-labelledby="guardrails-users" className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-light px-4 py-3">
            <div className="flex items-center gap-3">
              <Users className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
              <div>
                <h2 id="guardrails-users" className="font-semibold">
                  {localize('com_ui_admin_guardrails_users')}
                </h2>
                <p className="mt-1 text-xs text-text-secondary">
                  {localize('com_ui_admin_guardrails_user_description')}
                </p>
              </div>
            </div>
            <div className="relative w-full sm:w-72">
              <label htmlFor="guardrails-user-search" className="sr-only">
                {localize('com_ui_admin_guardrails_search')}
              </label>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary"
                aria-hidden="true"
              />
              <input
                id="guardrails-user-search"
                type="search"
                maxLength={100}
                autoComplete="off"
                value={searchInput}
                placeholder={localize('com_ui_admin_guardrails_search')}
                onChange={(event) => {
                  setSearchInput(event.target.value);
                  applySearch(event.target.value);
                }}
                className={cn(control, 'w-full pl-9')}
              />
            </div>
          </div>
          {search && data?.users.length === 0 && (
            <p className="px-4 py-3">{localize('com_ui_admin_guardrails_no_matches')}</p>
          )}
          <table className="w-full table-fixed sm:table-auto">
            <caption className="sr-only">{localize('com_ui_admin_guardrails_users')}</caption>
            <thead className="bg-surface-primary">
              <tr>
                <th
                  scope="col"
                  className={cn(headingCell, 'px-2 sm:px-4')}
                  aria-sort={userSortState('name')}
                >
                  <SortButton
                    label={localize('com_ui_admin_guardrails_user')}
                    direction={userSortState('name')}
                    onClick={() => sortUsers('name')}
                  />
                </th>
                <th
                  scope="col"
                  className={cn(headingCell, 'px-1 sm:px-4')}
                  aria-sort={userSortState('latest')}
                >
                  <SortButton
                    label={localize('com_ui_admin_guardrails_latest_block')}
                    direction={userSortState('latest')}
                    onClick={() => sortUsers('latest')}
                  />
                </th>
                <th
                  scope="col"
                  className={cn(headingCell, 'px-2 text-right sm:px-4')}
                  aria-sort={userSortState('blocks')}
                >
                  <SortButton
                    label={localize('com_ui_admin_guardrails_blocks')}
                    direction={userSortState('blocks')}
                    onClick={() => sortUsers('blocks')}
                  />
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-light">
              {data?.users.map((row) => (
                <tr
                  key={row.userId}
                  className={cn(
                    'transition-colors hover:bg-surface-hover',
                    selected?.userId === row.userId && 'bg-surface-tertiary',
                  )}
                >
                  <th scope="row" className={cn(cell, 'px-2 font-normal sm:px-4')}>
                    <div className="flex items-center gap-3">
                      <span
                        className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-tertiary text-xs sm:flex"
                        aria-hidden="true"
                      >
                        {(row.name ?? row.userId).slice(0, 2).toLocaleUpperCase(locale)}
                      </span>
                      <button
                        type="button"
                        className="rounded-md text-left font-medium [overflow-wrap:anywhere] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-text-primary"
                        onClick={(event) => openDetails(row, event.currentTarget)}
                        aria-label={localize('com_ui_admin_guardrails_view_user', {
                          name: row.name ?? row.userId,
                        })}
                      >
                        {row.name ?? row.userId}
                      </button>
                    </div>
                  </th>
                  <td className={cn(cell, 'px-1 text-xs tabular-nums sm:px-4')}>
                    <time dateTime={row.latestBlockAt}>{formatTimestamp(row.latestBlockAt)}</time>
                  </td>
                  <td className={cn(cell, 'px-2 text-right font-semibold tabular-nums sm:px-4')}>
                    <button
                      type="button"
                      className={cn(
                        control,
                        'inline-flex max-w-full flex-wrap items-center justify-end gap-1 px-2 sm:gap-2 sm:px-3',
                      )}
                      onClick={(event) => openDetails(row, event.currentTarget)}
                      aria-label={localize('com_ui_admin_guardrails_details_for', {
                        name: row.name ?? row.userId,
                        total: row.count.toLocaleString(locale),
                      })}
                    >
                      <span>{row.count.toLocaleString(locale)}</span>{' '}
                      <span className="font-normal">
                        {localize('com_ui_admin_guardrails_details')}
                      </span>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-light px-4 py-3">
            <span className="text-xs text-text-secondary">
              {localize('com_ui_admin_guardrails_page_size')}
            </span>
            <div className="flex gap-2">
              <button
                className={control}
                type="button"
                aria-disabled={firstUsersUnavailable}
                onClick={() => {
                  if (!firstUsersUnavailable) setCursor(undefined);
                }}
              >
                {localize('com_ui_admin_guardrails_first')}
              </button>
              <button
                className={control}
                type="button"
                aria-disabled={nextUsersUnavailable}
                onClick={() => {
                  if (!nextUsersUnavailable && data?.nextCursor) setCursor(data.nextCursor);
                }}
              >
                {localize('com_ui_admin_guardrails_next_users')}
              </button>
            </div>
          </div>
        </section>
      </>
      {selected && (
        <OGDialog
          open={true}
          onOpenChange={(open) => {
            if (!open) setSelected(null);
          }}
        >
          <OGDialogContent
            showCloseButton={false}
            overlayClassName="bg-black/40 motion-reduce:animate-none"
            className="bottom-0 left-auto right-0 top-0 flex h-dvh max-h-none w-full max-w-md translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-l border-border-light bg-surface-primary p-0 shadow-2xl"
            style={{ animation: 'none' }}
            aria-labelledby="guardrails-events"
            aria-describedby="guardrails-details-description"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              eventHeading.current?.focus();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              detailTrigger.current?.focus();
            }}
          >
            <div className="relative shrink-0 border-b border-border-light bg-surface-primary px-4 py-3 pr-14">
              <OGDialogTitle
                ref={eventHeading}
                tabIndex={-1}
                id="guardrails-events"
                className="font-semibold focus-visible:outline"
              >
                {localize('com_ui_admin_guardrails_events', {
                  name: selected.name ?? selected.userId,
                })}
              </OGDialogTitle>
              <OGDialogDescription
                id="guardrails-details-description"
                className="mt-1 text-xs text-text-secondary"
              >
                {localize('com_ui_admin_guardrails_event_description')}
              </OGDialogDescription>
              <p className="mt-2 text-xs text-text-secondary">
                {localize('com_ui_admin_guardrails_user_counts_description')}
              </p>
              <p className="mt-1 text-xs text-text-secondary">
                {rangeLabel} · {localize('com_ui_admin_guardrails_timezone')}
              </p>
              <button
                type="button"
                className="absolute right-3 top-3 rounded-md p-2 text-text-primary hover:bg-surface-hover focus-visible:outline focus-visible:outline-2 focus-visible:outline-text-primary"
                aria-label={localize('com_ui_close')}
                onClick={() => setSelected(null)}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div
              className="min-h-0 flex-1 overflow-y-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-text-primary"
              role="group"
              aria-labelledby="guardrails-events"
              tabIndex={0}
            >
              <p role="status" className="px-4 text-xs text-text-secondary">
                {(userDetails.isFetching || events.isFetching) && localize('com_ui_loading')}
                {events.isSuccess && !events.isFetching && !userDetails.isFetching && (
                  <span className="sr-only">
                    {localize(
                      events.data?.events.length === 0
                        ? 'com_ui_admin_guardrails_empty'
                        : 'com_ui_admin_guardrails_loaded',
                    )}
                  </span>
                )}
              </p>
              {(userDetails.isError || events.isError) && (
                <p role="alert" className="p-4">
                  {localize('com_ui_admin_guardrails_error')}
                </p>
              )}
              {userDetails.data && !userDetails.isError && (
                <div className="border-b border-border-light p-4">
                  <button
                    type="button"
                    className={control}
                    aria-pressed={!detailRule}
                    onClick={() => {
                      setDetailRule(undefined);
                      setEventCursor(undefined);
                    }}
                  >
                    {localize('com_ui_admin_guardrails_all_user_blocks', {
                      count: userDetails.data.totalBlocks,
                    })}
                  </button>
                  <table className="mt-3 w-full">
                    <caption className="sr-only">
                      {localize('com_ui_admin_guardrails_user_rule_counts')}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col" className={headingCell}>
                          {localize('com_ui_admin_guardrails_rule')}
                        </th>
                        <th scope="col" className={cn(headingCell, 'text-right')}>
                          {localize('com_ui_admin_guardrails_blocks')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-light">
                      {userDetails.data.rules.map((row) => (
                        <tr key={row.rule}>
                          <th scope="row" className={cn(cell, 'font-normal')}>
                            <button
                              type="button"
                              className={cn(control, 'text-left')}
                              aria-pressed={detailRule === row.rule}
                              aria-label={localize('com_ui_admin_guardrails_show_rule', {
                                rule: ruleName(row.rule),
                                count: row.count,
                              })}
                              onClick={() => {
                                setDetailRule(row.rule);
                                setEventCursor(undefined);
                              }}
                            >
                              <GuardrailRuleLabel rule={row.rule} label={ruleName(row.rule)} />
                            </button>
                          </th>
                          <td className={cn(cell, 'text-right font-semibold tabular-nums')}>
                            {row.count.toLocaleString(locale)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="px-4 pt-4">
                <h3 id="guardrails-occurrences" className="font-semibold">
                  {localize('com_ui_admin_guardrails_individual_blocks')}
                </h3>
                <p className="mt-1 text-xs text-text-secondary">
                  {detailRule
                    ? ruleName(detailRule)
                    : localize('com_ui_admin_guardrails_all_types')}
                </p>
              </div>
              {!events.isFetching && events.data?.events.length === 0 && (
                <p className="p-4">{localize('com_ui_admin_guardrails_empty')}</p>
              )}
              <div
                className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-text-primary"
                role="group"
                aria-labelledby="guardrails-occurrences"
                tabIndex={0}
              >
                <table aria-busy={events.isFetching} className="w-full">
                  <caption className="sr-only">
                    {localize('com_ui_admin_guardrails_individual_blocks')}
                  </caption>
                  <thead className="bg-surface-primary">
                    <tr>
                      <th
                        scope="col"
                        className={headingCell}
                        aria-sort={eventSort === 'oldest' ? 'ascending' : 'descending'}
                      >
                        <SortButton
                          label={localize('com_ui_admin_guardrails_time')}
                          direction={eventSort === 'oldest' ? 'ascending' : 'descending'}
                          onClick={() => {
                            setEventSort(eventSort === 'oldest' ? 'newest' : 'oldest');
                            setEventCursor(undefined);
                          }}
                        />
                      </th>
                      <th scope="col" className={headingCell}>
                        {localize('com_ui_admin_guardrails_rule')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-light">
                    {!events.isError &&
                      events.data?.events.map((row, index) => (
                        <tr key={`${row.occurredAt}-${index}`}>
                          <td className={cn(cell, 'whitespace-nowrap tabular-nums')}>
                            <time dateTime={row.occurredAt}>{formatTimestamp(row.occurredAt)}</time>
                          </td>
                          <td className={cell}>
                            <span className="flex flex-wrap gap-x-3 gap-y-1">
                              {row.rules.map((eventRule) => (
                                <GuardrailRuleLabel
                                  key={eventRule}
                                  rule={eventRule}
                                  label={ruleName(eventRule)}
                                />
                              ))}
                            </span>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-end gap-2 border-t border-border-light px-4 py-3">
                <button
                  className={control}
                  type="button"
                  aria-disabled={firstEventsUnavailable}
                  onClick={() => {
                    if (!firstEventsUnavailable) setEventCursor(undefined);
                  }}
                >
                  {localize('com_ui_admin_guardrails_first')}
                </button>
                <button
                  className={control}
                  type="button"
                  aria-disabled={nextEventsUnavailable}
                  onClick={() => {
                    if (!nextEventsUnavailable && events.data?.nextCursor) {
                      setEventCursor(events.data.nextCursor);
                    }
                  }}
                >
                  {localize('com_ui_admin_guardrails_next_events')}
                </button>
              </div>
            </div>
          </OGDialogContent>
        </OGDialog>
      )}
      <details className="rounded-xl border border-border-light px-4 py-3 text-xs text-text-secondary">
        <summary className="cursor-pointer font-medium text-text-primary focus-visible:outline">
          {localize('com_ui_admin_guardrails_about')}
        </summary>
        <div className="mt-3 space-y-2">
          <p>{localize('com_ui_admin_guardrails_privacy')}</p>
          <p>{localize('com_ui_admin_guardrails_counting')}</p>
          <p>{localize('com_ui_admin_guardrails_coverage')}</p>
        </div>
      </details>
    </section>
  );
}
