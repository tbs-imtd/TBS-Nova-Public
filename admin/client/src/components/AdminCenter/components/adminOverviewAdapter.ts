import type { TAdminAnalyticsResponse } from 'librechat-data-provider';

export type OverviewDailyActivity = TAdminAnalyticsResponse['dailyActivity'][number];
export type OverviewHeatmapCell = TAdminAnalyticsResponse['heatmap'][number];
export type OverviewServiceUsage = TAdminAnalyticsResponse['serviceUsage'][number];
export type OverviewAnomaly = TAdminAnalyticsResponse['anomalies'][number];

export type OverviewUsageMix = {
  name: string;
  tokens: number;
  interactions: number;
  activeUsers: number;
  percentage: number;
};

export type AdminOverviewViewModel = {
  timezone: string;
  freshness: TAdminAnalyticsResponse['freshness'];
  summary: TAdminAnalyticsResponse['summary'];
  adoption: TAdminAnalyticsResponse['adoption'];
  dailyActivity: TAdminAnalyticsResponse['dailyActivity'];
  heatmap: TAdminAnalyticsResponse['heatmap'];
  modelUsage: OverviewUsageMix[];
  workloadUsage: OverviewUsageMix[];
  billingUsage: TAdminAnalyticsResponse['billingUsage'] | null;
  topAgents: TAdminAnalyticsResponse['topAgents'];
  serviceUsage: TAdminAnalyticsResponse['serviceUsage'];
  anomalies: TAdminAnalyticsResponse['anomalies'];
  retention: TAdminAnalyticsResponse['retention'];
  limitPressure: TAdminAnalyticsResponse['limitPressure'];
};

export function adaptAdminOverviewAnalytics(
  analytics?: Partial<TAdminAnalyticsResponse>,
): AdminOverviewViewModel | null {
  if (!analytics?.dateRange || !analytics.freshness || !analytics.summary || !analytics.adoption) {
    return null;
  }

  return {
    timezone: analytics.dateRange.timezone,
    freshness: analytics.freshness,
    summary: analytics.summary,
    adoption: analytics.adoption,
    dailyActivity: analytics.dailyActivity ?? [],
    heatmap: analytics.heatmap ?? [],
    modelUsage: (analytics.modelUsage ?? []).map((model) => ({
      name: model.model,
      tokens: model.tokens,
      interactions: model.interactions,
      activeUsers: model.activeUsers,
      percentage: model.percentage,
    })),
    workloadUsage: (analytics.workloadUsage ?? []).map((workload) => ({
      name: workload.workload,
      tokens: workload.tokens,
      interactions: workload.interactions,
      activeUsers: workload.activeUsers,
      percentage: workload.percentage,
    })),
    billingUsage: analytics.billingUsage ?? null,
    topAgents: analytics.topAgents ?? [],
    serviceUsage: analytics.serviceUsage ?? [],
    anomalies: analytics.anomalies ?? [],
    retention: analytics.retention ?? null,
    limitPressure: analytics.limitPressure ?? null,
  };
}
