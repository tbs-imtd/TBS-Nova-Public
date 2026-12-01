import React from 'react';
import { Lightbulb } from 'lucide-react';
import { Spinner } from '@librechat/client';
import type { TUsageBreakdown, TUsageBreakdownEntry } from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { formatCredits } from '~/utils';

const HIGH_REASONING_EFFORTS = new Set(['high', 'xhigh', 'max']);
const REASONING_EFFORT_LABEL_KEYS: Record<string, string> = {
  auto: 'com_ui_auto',
  none: 'com_ui_none',
  minimal: 'com_ui_minimal',
  low: 'com_ui_low',
  medium: 'com_ui_medium',
  high: 'com_ui_high',
  xhigh: 'com_ui_xhigh',
  max: 'com_ui_max',
  other: 'com_ui_usage_insights_other',
  unattributed: 'com_ui_usage_insights_unattributed',
};

type UsageCostInsightsProps = {
  breakdown?: TUsageBreakdown | null;
  isLoading?: boolean;
  isError?: boolean;
};

type Recommendation = {
  key: string;
  percentage?: number;
};

const getShare = (
  entries: TUsageBreakdownEntry[],
  predicate: (entry: TUsageBreakdownEntry) => boolean,
) => entries.reduce((total, entry) => total + (predicate(entry) ? entry.percentage : 0), 0);

const getRecommendations = (breakdown: TUsageBreakdown): Recommendation[] => {
  const recommendations: Recommendation[] = [];
  const solShare = getShare(
    breakdown.byModel,
    ({ key }) => key === 'gpt-5.6' || key.endsWith('-sol'),
  );
  const highReasoningShare = getShare(breakdown.byReasoningEffort, ({ key }) =>
    HIGH_REASONING_EFFORTS.has(key),
  );
  const completionShare = getShare(breakdown.byTokenType, ({ key }) => key === 'completion');

  if (solShare >= 10) {
    recommendations.push({
      key: 'com_ui_usage_insights_recommend_model',
      percentage: Math.round(solShare),
    });
  }
  if (highReasoningShare >= 10) {
    recommendations.push({
      key: 'com_ui_usage_insights_recommend_reasoning',
      percentage: Math.round(highReasoningShare),
    });
  }
  if (completionShare >= 50) {
    recommendations.push({
      key: 'com_ui_usage_insights_recommend_concise',
      percentage: Math.round(completionShare),
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({ key: 'com_ui_usage_insights_recommend_general' });
  }

  return recommendations;
};

function getReasoningEffortLabel(key: string, localize: ReturnType<typeof useLocalize>): string {
  const labelKey = REASONING_EFFORT_LABEL_KEYS[key];
  return labelKey == null ? key : localize(labelKey);
}

function getModelLabel(key: string, localize: ReturnType<typeof useLocalize>): string {
  if (key === 'other') {
    return localize('com_ui_usage_insights_other');
  }
  if (key === 'unattributed') {
    return localize('com_ui_usage_insights_unattributed');
  }
  return key;
}

function BreakdownList({
  entries,
  title,
  getLabel,
}: {
  entries: TUsageBreakdownEntry[];
  title: string;
  getLabel: (key: string) => string;
}) {
  const localize = useLocalize();
  const creditsLabel = localize('com_ui_usage_credits');

  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold uppercase tracking-wide text-text-secondary">{title}</h4>
      <ul className="space-y-2.5">
        {entries.map((entry) => {
          const label = getLabel(entry.key);
          const percentage = Math.round(entry.percentage);
          return (
            <li key={entry.key}>
              <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                <span className="min-w-0 truncate font-medium text-text-primary">{label}</span>
                <span className="shrink-0 text-text-secondary">
                  {formatCredits(entry.credits)} {creditsLabel} · {percentage}%
                </span>
              </div>
              <div
                role="progressbar"
                aria-label={`${label}: ${percentage}%`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percentage}
                className="h-1.5 overflow-hidden rounded-full bg-surface-tertiary"
              >
                <div
                  className="h-full rounded-full bg-gc-navy dark:bg-gc-navy-light"
                  style={{ width: `${Math.min(100, Math.max(0, entry.percentage))}%` }}
                />
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function UsageInsightsBody({
  breakdown,
  isLoading,
  isError,
}: Required<Pick<UsageCostInsightsProps, 'isLoading' | 'isError'>> &
  Pick<UsageCostInsightsProps, 'breakdown'>) {
  const localize = useLocalize();

  if (isLoading && breakdown == null) {
    return (
      <div className="flex items-center gap-2 text-sm text-text-secondary" role="status">
        <Spinner className="h-4 w-4" />
        {localize('com_ui_usage_insights_loading')}
      </div>
    );
  }

  if (isError && breakdown == null) {
    return (
      <p role="status" className="text-sm text-text-secondary">
        {localize('com_ui_usage_insights_error')}
      </p>
    );
  }

  if (breakdown == null || breakdown.totalCredits <= 0) {
    return <p className="text-sm text-text-secondary">{localize('com_ui_usage_insights_empty')}</p>;
  }

  const recommendations = getRecommendations(breakdown);
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <BreakdownList
          entries={breakdown.byModel}
          title={localize('com_ui_usage_insights_by_model')}
          getLabel={(key) => getModelLabel(key, localize)}
        />
        <BreakdownList
          entries={breakdown.byReasoningEffort}
          title={localize('com_ui_usage_insights_by_reasoning')}
          getLabel={(key) => getReasoningEffortLabel(key, localize)}
        />
      </div>
      <div className="rounded-lg border border-border-light bg-surface-primary p-3">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
          <Lightbulb className="size-4 text-amber-600 dark:text-amber-300" aria-hidden="true" />
          {localize('com_ui_usage_insights_recommendations')}
        </h4>
        <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs leading-5 text-text-secondary">
          {recommendations.map((recommendation) => (
            <li key={recommendation.key}>
              {localize(recommendation.key, { percentage: recommendation.percentage })}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

export default function UsageCostInsights({
  breakdown,
  isLoading = false,
  isError = false,
}: UsageCostInsightsProps) {
  const localize = useLocalize();

  return (
    <section
      aria-labelledby="usage-cost-insights-title"
      className="bg-surface-secondary/40 space-y-4 rounded-xl border border-border-light p-4"
    >
      <div>
        <div className="flex items-baseline justify-between gap-3">
          <h3 id="usage-cost-insights-title" className="text-sm font-semibold text-text-primary">
            {localize('com_ui_usage_insights_title')}
          </h3>
          {breakdown != null && breakdown.totalCredits > 0 && (
            <span className="shrink-0 text-xs text-text-secondary">
              {localize('com_ui_usage_insights_total', {
                credits: formatCredits(breakdown.totalCredits),
              })}
            </span>
          )}
        </div>
        <p className="mt-1 text-xs leading-5 text-text-secondary">
          {localize('com_ui_usage_insights_description')}
        </p>
      </div>

      <UsageInsightsBody breakdown={breakdown} isLoading={isLoading} isError={isError} />
    </section>
  );
}
