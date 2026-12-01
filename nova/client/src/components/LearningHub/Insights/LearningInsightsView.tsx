import { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  BookCheck,
  CircleHelp,
  FlaskConical,
  LockKeyhole,
  RefreshCw,
  Route,
  Users,
} from 'lucide-react';
import type {
  TLearningSummaryDailyCount,
  TLearningFunnelSummary,
  TLearningSummaryPrivacy,
  TLearningSummaryCount,
  TLearningSummaryResponse,
} from 'librechat-data-provider';
import type { LucideIcon } from 'lucide-react';
import type { LearningInsightsLabels, LearningInsightsViewProps } from './types';

import { useLearningSummaryQuery } from '~/data-provider';

type Metric = {
  label: string;
  value: string;
  icon: LucideIcon;
};

const clampPercentage = (value: number): number => Math.min(Math.max(value, 0), 100);

const getLargestCount = (counts: ReadonlyArray<{ count: number }>): number =>
  counts.reduce((largest, item) => Math.max(largest, item.count), 0);

const getDisplayName = (names: Readonly<Record<string, string>>, key: string): string =>
  names[key] ?? key;

const DAY_IN_MILLISECONDS = 24 * 60 * 60 * 1000;

export const fillLearningActivityDays = ({
  daily,
  since,
  windowDays,
  privacy,
}: {
  daily: TLearningSummaryDailyCount[];
  since: string;
  windowDays: number;
  privacy: TLearningSummaryPrivacy;
}): TLearningSummaryDailyCount[] => {
  if (privacy.suppressed || privacy.hasSuppressedBreakdowns) {
    return daily;
  }

  const start = new Date(since);
  if (Number.isNaN(start.getTime()) || !Number.isInteger(windowDays) || windowDays < 1) {
    return daily;
  }

  const countsByDate = new Map(daily.map((day) => [day.date, day.count]));
  const startDate = Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate());

  return Array.from({ length: windowDays + 1 }, (_, index) => {
    const date = new Date(startDate + index * DAY_IN_MILLISECONDS).toISOString().slice(0, 10);
    return { date, count: countsByDate.get(date) ?? 0 };
  });
};

function LoadingState({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="relative space-y-8 py-6">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-2 gap-x-6 gap-y-5 border-y border-border-light py-6 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index} className="animate-pulse border-l-2 border-border-light pl-4">
            <div className="h-3 w-24 rounded bg-surface-tertiary" />
            <div className="mt-3 h-8 w-16 rounded bg-surface-tertiary" />
          </div>
        ))}
      </div>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1.35fr)_minmax(280px,0.65fr)]">
        <div className="h-64 animate-pulse rounded-xl bg-surface-secondary" />
        <div className="h-64 animate-pulse rounded-xl bg-surface-secondary" />
      </div>
    </div>
  );
}

function ErrorState({
  labels,
  onRetry,
}: {
  labels: Pick<LearningInsightsLabels, 'errorTitle' | 'errorDescription' | 'retryLabel'>;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="mt-8 border-y border-red-200 bg-red-50/70 py-8 dark:border-red-900/70 dark:bg-red-950/20"
    >
      <div className="max-w-xl">
        <h3 className="text-base font-semibold text-red-900 dark:text-red-100">
          {labels.errorTitle}
        </h3>
        <p className="mt-2 text-sm leading-6 text-red-800 dark:text-red-200">
          {labels.errorDescription}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex min-h-10 items-center gap-2 rounded-lg border border-red-300 bg-white px-3.5 py-2 text-sm font-medium text-red-900 transition hover:bg-red-100 active:translate-y-px dark:border-red-800 dark:bg-red-950/40 dark:text-red-100 dark:hover:bg-red-900/50"
        >
          <RefreshCw className="h-4 w-4" aria-hidden="true" />
          {labels.retryLabel}
        </button>
      </div>
    </div>
  );
}

function EmptyState({
  labels,
}: {
  labels: Pick<LearningInsightsLabels, 'emptyTitle' | 'emptyDescription'>;
}) {
  return (
    <div className="mt-8 border-y border-border-light py-12 text-center">
      <BarChart3 className="mx-auto h-7 w-7 text-text-secondary" aria-hidden="true" />
      <h3 className="mt-4 text-base font-semibold text-text-primary">{labels.emptyTitle}</h3>
      <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-text-secondary">
        {labels.emptyDescription}
      </p>
    </div>
  );
}

function SuppressedState({
  labels,
}: {
  labels: Pick<LearningInsightsLabels, 'suppressedTitle' | 'suppressedDescription'>;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="mt-8 border-y border-border-light py-12 text-center"
    >
      <LockKeyhole className="mx-auto h-7 w-7 text-text-secondary" aria-hidden="true" />
      <h3 className="mt-4 text-base font-semibold text-text-primary">{labels.suppressedTitle}</h3>
      <p className="mx-auto mt-2 max-w-lg text-sm leading-6 text-text-secondary">
        {labels.suppressedDescription}
      </p>
    </div>
  );
}

function MetricStrip({ metrics }: { metrics: Metric[] }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-6 border-y border-border-light py-6 lg:grid-cols-3">
      {metrics.map(({ label, value, icon: Icon }) => (
        <div key={label} className="border-l-2 border-gc-navy/25 pl-4 dark:border-gc-navy-light/25">
          <dt className="flex items-center gap-2 text-xs font-medium text-text-secondary">
            <Icon className="h-3.5 w-3.5" aria-hidden="true" />
            {label}
          </dt>
          <dd className="mt-2 text-2xl font-semibold tracking-tight text-text-primary">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function ActivityChart({
  data,
  labels,
  numberFormatter,
}: {
  data: TLearningSummaryResponse['daily'];
  labels: LearningInsightsLabels['activity'];
  numberFormatter: Intl.NumberFormat;
}) {
  const maximum = getLargestCount(data);

  return (
    <section aria-labelledby="learning-insights-activity-title">
      <div>
        <h3
          id="learning-insights-activity-title"
          className="text-base font-semibold text-text-primary"
        >
          {labels.title}
        </h3>
        <p className="mt-1 text-sm leading-5 text-text-secondary">{labels.description}</p>
      </div>
      <div className="mt-5 flex h-44 items-end gap-1 border-b border-border-light" role="list">
        {data.map((day) => {
          const height = maximum > 0 ? Math.max((day.count / maximum) * 100, 4) : 0;
          return (
            <div
              key={day.date}
              role="listitem"
              className="group relative flex h-full min-w-0 flex-1 items-end"
              title={`${day.date}: ${numberFormatter.format(day.count)} ${labels.eventCountLabel}`}
            >
              <span
                className="block w-full rounded-t-sm bg-gc-navy/70 transition-colors group-hover:bg-gc-navy dark:bg-gc-navy-light/60 dark:group-hover:bg-gc-navy-light"
                style={{ height: `${height}%` }}
              />
              <span className="sr-only">
                {day.date}: {numberFormatter.format(day.count)} {labels.eventCountLabel}
              </span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

function FunnelList({
  title,
  items,
  names,
  labels,
  numberFormatter,
  percentageFormatter,
}: {
  title: string;
  items: TLearningFunnelSummary[];
  names: Readonly<Record<string, string>>;
  labels: LearningInsightsLabels['funnels'];
  numberFormatter: Intl.NumberFormat;
  percentageFormatter: Intl.NumberFormat;
}) {
  return (
    <section aria-label={title}>
      <h4 className="text-sm font-semibold text-text-primary">{title}</h4>
      {items.length === 0 ? (
        <p className="mt-4 border-t border-border-light pt-4 text-sm text-text-secondary">
          {labels.emptyLabel}
        </p>
      ) : (
        <div className="mt-3 divide-y divide-border-light border-y border-border-light">
          {items.map((item) => {
            const percentage = clampPercentage(item.observedCompletionRate);
            return (
              <div key={item.key} className="py-4">
                <div className="flex items-start justify-between gap-4">
                  <span className="text-sm font-medium text-text-primary">
                    {getDisplayName(names, item.key)}
                  </span>
                  <span className="shrink-0 text-sm font-semibold text-text-primary">
                    {percentageFormatter.format(percentage / 100)}
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label={`${getDisplayName(names, item.key)}: ${labels.completionRateLabel}`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={percentage}
                  className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-tertiary"
                >
                  <span
                    className="block h-full rounded-full bg-gc-navy dark:bg-gc-navy-light"
                    style={{ width: `${percentage}%` }}
                  />
                </div>
                <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-text-secondary">
                  <div className="flex gap-1.5">
                    <dt>{labels.startedLabel}</dt>
                    <dd className="font-medium text-text-primary">
                      {numberFormatter.format(item.uniqueStarters)}
                    </dd>
                  </div>
                  <div className="flex gap-1.5">
                    <dt>{labels.completedLabel}</dt>
                    <dd className="font-medium text-text-primary">
                      {numberFormatter.format(item.uniqueCompleters)}
                    </dd>
                  </div>
                </dl>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function FunnelSection({
  data,
  names,
  labels,
  numberFormatter,
  percentageFormatter,
}: {
  data: TLearningSummaryResponse['funnels'];
  names: LearningInsightsViewProps['names'];
  labels: LearningInsightsLabels['funnels'];
  numberFormatter: Intl.NumberFormat;
  percentageFormatter: Intl.NumberFormat;
}) {
  return (
    <section
      aria-labelledby="learning-insights-funnels-title"
      className="border-t border-border-light pt-8"
    >
      <h3 id="learning-insights-funnels-title" className="text-lg font-semibold text-text-primary">
        {labels.title}
      </h3>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-text-secondary">{labels.description}</p>
      <div className="mt-6 grid gap-8 lg:grid-cols-2">
        <FunnelList
          title={labels.pathsTitle}
          items={data.paths}
          names={names.paths}
          labels={labels}
          numberFormatter={numberFormatter}
          percentageFormatter={percentageFormatter}
        />
        <FunnelList
          title={labels.labsTitle}
          items={data.labs}
          names={names.labs}
          labels={labels}
          numberFormatter={numberFormatter}
          percentageFormatter={percentageFormatter}
        />
      </div>
    </section>
  );
}

function CountBreakdown({
  items,
  names,
  emptyLabel,
  numberFormatter,
}: {
  items: TLearningSummaryCount[];
  names: Readonly<Record<string, string>>;
  emptyLabel: string;
  numberFormatter: Intl.NumberFormat;
}) {
  const maximum = getLargestCount(items);

  if (items.length === 0) {
    return <p className="mt-4 text-sm text-text-secondary">{emptyLabel}</p>;
  }

  return (
    <div className="mt-4 divide-y divide-border-light border-y border-border-light">
      {items.map((item) => (
        <div key={item.key} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-3">
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-text-primary">
              {getDisplayName(names, item.key)}
            </p>
            <div className="mt-2 h-1 overflow-hidden rounded-full bg-surface-tertiary">
              <span
                className="block h-full rounded-full bg-gc-navy/70 dark:bg-gc-navy-light/70"
                style={{ width: `${maximum > 0 ? (item.count / maximum) * 100 : 0}%` }}
              />
            </div>
          </div>
          <span className="text-sm font-semibold tabular-nums text-text-primary">
            {numberFormatter.format(item.count)}
          </span>
        </div>
      ))}
    </div>
  );
}

function KnowledgeSection({
  data,
  names,
  labels,
  suppressedNotice,
  numberFormatter,
  percentageFormatter,
}: {
  data: TLearningSummaryResponse;
  names: LearningInsightsViewProps['names'];
  labels: LearningInsightsLabels['knowledge'];
  suppressedNotice: LearningInsightsLabels['suppressedBreakdownsNotice'];
  numberFormatter: Intl.NumberFormat;
  percentageFormatter: Intl.NumberFormat;
}) {
  const isSuppressed = data.privacy.suppressedOutcomeFamilies.includes('knowledgeChecks');
  const checks = data.outcomes.knowledgeChecks;
  const correctPercentage = checks.attempts > 0 ? (checks.correct / checks.attempts) * 100 : 0;
  const incorrectPercentage = checks.attempts > 0 ? (checks.incorrect / checks.attempts) * 100 : 0;

  return (
    <section
      aria-labelledby="learning-insights-knowledge-title"
      className="border-t border-border-light pt-8"
    >
      <h3
        id="learning-insights-knowledge-title"
        className="text-lg font-semibold text-text-primary"
      >
        {labels.title}
      </h3>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-text-secondary">{labels.description}</p>
      {isSuppressed ? (
        <p className="mt-6 text-sm leading-6 text-text-secondary">{suppressedNotice}</p>
      ) : (
        <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(260px,0.7fr)_minmax(0,1.3fr)]">
          <div>
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-text-secondary">{labels.accuracyLabel}</p>
                <p className="mt-2 text-3xl font-semibold tracking-tight text-text-primary">
                  {percentageFormatter.format(checks.accuracyRate / 100)}
                </p>
              </div>
              <p className="text-sm text-text-secondary">
                {numberFormatter.format(checks.attempts)} {labels.attemptsLabel}
              </p>
            </div>
            <div className="mt-5 flex h-2 overflow-hidden rounded-full bg-surface-tertiary">
              <span
                className="h-full bg-green-600 dark:bg-green-500"
                style={{ width: `${correctPercentage}%` }}
              />
              <span
                className="h-full bg-amber-500 dark:bg-amber-400"
                style={{ width: `${incorrectPercentage}%` }}
              />
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-4 text-sm">
              <div>
                <dt className="text-xs text-text-secondary">{labels.correctLabel}</dt>
                <dd className="mt-1 font-semibold text-text-primary">
                  {numberFormatter.format(checks.correct)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-text-secondary">{labels.incorrectLabel}</dt>
                <dd className="mt-1 font-semibold text-text-primary">
                  {numberFormatter.format(checks.incorrect)}
                </dd>
              </div>
            </dl>
          </div>
          <div>
            <h4 className="text-sm font-semibold text-text-primary">
              {labels.checkBreakdownTitle}
            </h4>
            <CountBreakdown
              items={data.byKnowledgeCheck}
              names={names.knowledgeChecks}
              emptyLabel={labels.emptyLabel}
              numberFormatter={numberFormatter}
            />
          </div>
        </div>
      )}
    </section>
  );
}

function HelpSection({
  data,
  names,
  labels,
  suppressedNotice,
  numberFormatter,
}: {
  data: TLearningSummaryResponse;
  names: LearningInsightsViewProps['names'];
  labels: LearningInsightsLabels['help'];
  suppressedNotice: LearningInsightsLabels['suppressedBreakdownsNotice'];
  numberFormatter: Intl.NumberFormat;
}) {
  const isSuppressed = data.privacy.suppressedOutcomeFamilies.includes('help');
  return (
    <section
      aria-labelledby="learning-insights-help-title"
      className="border-t border-border-light pt-8"
    >
      <h3 id="learning-insights-help-title" className="text-lg font-semibold text-text-primary">
        {labels.title}
      </h3>
      <p className="mt-1 max-w-2xl text-sm leading-6 text-text-secondary">{labels.description}</p>
      {isSuppressed ? (
        <p className="mt-6 text-sm leading-6 text-text-secondary">{suppressedNotice}</p>
      ) : (
        <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(260px,0.7fr)_minmax(0,1.3fr)]">
          <dl className="divide-y divide-border-light border-y border-border-light">
            <div className="flex items-center justify-between gap-4 py-4">
              <dt className="text-sm text-text-secondary">{labels.faqResultsOpenedLabel}</dt>
              <dd className="text-lg font-semibold tabular-nums text-text-primary">
                {numberFormatter.format(data.outcomes.help.faqResultsOpened)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-4">
              <dt className="text-sm text-text-secondary">{labels.contextualNavigationsLabel}</dt>
              <dd className="text-lg font-semibold tabular-nums text-text-primary">
                {numberFormatter.format(data.outcomes.help.contextualNavigations)}
              </dd>
            </div>
          </dl>
          <div>
            <h4 className="text-sm font-semibold text-text-primary">
              {labels.contentBreakdownTitle}
            </h4>
            <CountBreakdown
              items={data.byHelp}
              names={names.helpItems}
              emptyLabel={labels.emptyLabel}
              numberFormatter={numberFormatter}
            />
          </div>
        </div>
      )}
    </section>
  );
}

function InsightsContent({
  data,
  labels,
  names,
  locale,
}: Pick<LearningInsightsViewProps, 'labels' | 'names' | 'locale'> & {
  data: TLearningSummaryResponse;
}) {
  const numberFormatter = useMemo(() => new Intl.NumberFormat(locale), [locale]);
  const percentageFormatter = useMemo(
    () => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }),
    [locale],
  );
  const helpInteractions =
    data.outcomes.help.faqResultsOpened + data.outcomes.help.contextualNavigations;
  const suppressedFamilies = new Set(data.privacy.suppressedOutcomeFamilies);
  const dailyActivity = fillLearningActivityDays({
    daily: data.daily,
    since: data.since,
    windowDays: data.windowDays,
    privacy: data.privacy,
  });
  const metrics: Metric[] = [
    {
      label: labels.metrics.uniqueLearners,
      value: numberFormatter.format(data.totals.uniqueUsers),
      icon: Users,
    },
    {
      label: labels.metrics.totalActivity,
      value: data.privacy.totalEventsSuppressed
        ? labels.suppressedValueLabel
        : numberFormatter.format(data.totals.events),
      icon: Activity,
    },
    {
      label: labels.metrics.pathsCompleted,
      value: suppressedFamilies.has('paths')
        ? labels.suppressedValueLabel
        : numberFormatter.format(data.outcomes.paths.completed),
      icon: Route,
    },
    {
      label: labels.metrics.labsCompleted,
      value: suppressedFamilies.has('labs')
        ? labels.suppressedValueLabel
        : numberFormatter.format(data.outcomes.labs.completed),
      icon: FlaskConical,
    },
    {
      label: labels.metrics.knowledgeAccuracy,
      value: suppressedFamilies.has('knowledgeChecks')
        ? labels.suppressedValueLabel
        : percentageFormatter.format(data.outcomes.knowledgeChecks.accuracyRate / 100),
      icon: BookCheck,
    },
    {
      label: labels.metrics.helpInteractions,
      value: suppressedFamilies.has('help')
        ? labels.suppressedValueLabel
        : numberFormatter.format(helpInteractions),
      icon: CircleHelp,
    },
  ];

  return (
    <div className="space-y-8 pt-8">
      <MetricStrip metrics={metrics} />
      {data.privacy.hasSuppressedBreakdowns && (
        <div
          role="status"
          className="flex items-start gap-2 border-l-2 border-gc-navy/25 pl-3 text-xs leading-5 text-text-secondary dark:border-gc-navy-light/25"
        >
          <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <p>{labels.suppressedBreakdownsNotice}</p>
        </div>
      )}
      <ActivityChart
        data={dailyActivity}
        labels={labels.activity}
        numberFormatter={numberFormatter}
      />
      <FunnelSection
        data={data.funnels}
        names={names}
        labels={labels.funnels}
        numberFormatter={numberFormatter}
        percentageFormatter={percentageFormatter}
      />
      <KnowledgeSection
        data={data}
        names={names}
        labels={labels.knowledge}
        suppressedNotice={labels.suppressedBreakdownsNotice}
        numberFormatter={numberFormatter}
        percentageFormatter={percentageFormatter}
      />
      <HelpSection
        data={data}
        names={names}
        labels={labels.help}
        suppressedNotice={labels.suppressedBreakdownsNotice}
        numberFormatter={numberFormatter}
      />
    </div>
  );
}

export default function LearningInsightsView({
  labels,
  names,
  timeframeOptions,
  sourceOptions,
  allSourcesValue,
  locale,
  initialDays,
  initialSource,
}: LearningInsightsViewProps) {
  const [days, setDays] = useState(initialDays ?? timeframeOptions[0]?.value ?? 30);
  const [source, setSource] = useState(initialSource ?? allSourcesValue);
  const summaryQuery = useLearningSummaryQuery({
    days,
    source: source === allSourcesValue ? undefined : source,
  });
  const isSuppressed =
    summaryQuery.data?.privacy.suppressed === true ||
    summaryQuery.data?.privacy.hasSuppressedBreakdowns === true;
  const hasData = (summaryQuery.data?.totals.events ?? 0) > 0;

  return (
    <div className="mx-auto w-full max-w-6xl pb-12" aria-busy={summaryQuery.isFetching}>
      <header className="border-b border-border-light pb-6">
        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-gc-navy dark:text-gc-navy-light">
          {labels.eyebrow}
        </p>
        <div className="mt-2 grid gap-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
          <div>
            <h2 className="text-2xl font-semibold tracking-tight text-text-primary">
              {labels.title}
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-text-secondary">
              {labels.description}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:flex sm:flex-wrap">
            <label className="grid gap-1.5 text-xs font-medium text-text-secondary">
              {labels.timeframeLabel}
              <select
                value={days}
                onChange={(event) => setDays(Number(event.target.value))}
                className="min-h-10 rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary outline-none transition focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
              >
                {timeframeOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1.5 text-xs font-medium text-text-secondary">
              {labels.sourceLabel}
              <select
                value={source}
                onChange={(event) => setSource(event.target.value)}
                className="min-h-10 rounded-lg border border-border-light bg-surface-primary px-3 py-2 text-sm text-text-primary outline-none transition focus-visible:ring-2 focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light"
              >
                {sourceOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        </div>
        <div className="mt-5 flex items-start gap-2 border-l-2 border-gc-navy/25 pl-3 text-xs leading-5 text-text-secondary dark:border-gc-navy-light/25">
          <LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <p>{labels.privacyNotice}</p>
        </div>
        {summaryQuery.isFetching && !summaryQuery.isLoading && (
          <p role="status" className="mt-3 text-xs text-text-secondary">
            {labels.refreshingLabel}
          </p>
        )}
      </header>

      {summaryQuery.isLoading && <LoadingState label={labels.loadingLabel} />}
      {summaryQuery.isError && (
        <ErrorState labels={labels} onRetry={() => void summaryQuery.refetch()} />
      )}
      {!summaryQuery.isLoading && !summaryQuery.isError && isSuppressed && (
        <SuppressedState labels={labels} />
      )}
      {!summaryQuery.isLoading && !summaryQuery.isError && !isSuppressed && !hasData && (
        <EmptyState labels={labels} />
      )}
      {!summaryQuery.isLoading &&
        !summaryQuery.isError &&
        !isSuppressed &&
        hasData &&
        summaryQuery.data && (
          <InsightsContent data={summaryQuery.data} labels={labels} names={names} locale={locale} />
        )}
    </div>
  );
}
