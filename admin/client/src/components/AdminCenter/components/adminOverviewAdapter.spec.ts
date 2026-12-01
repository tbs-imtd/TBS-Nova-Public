import type { TAdminAnalyticsResponse } from 'librechat-data-provider';
import { adaptAdminOverviewAnalytics } from './adminOverviewAdapter';

const analytics: TAdminAnalyticsResponse = {
  dateRange: {
    startDate: '2026-08-12T04:00:00.000Z',
    endDate: '2026-08-19T03:59:59.999Z',
    comparisonStartDate: '2026-08-05T04:00:00.000Z',
    comparisonEndDate: '2026-08-12T03:59:59.999Z',
    timezone: 'America/Toronto',
    dayCount: 7,
  },
  freshness: {
    generatedAt: '2026-08-18T18:00:00.000Z',
    latestTransactionAt: '2026-08-18T17:58:00.000Z',
    latestServiceEventAt: null,
  },
  summary: {
    totalRegisteredUsers: 33,
    activeUsersToday: 4,
    activeUsersSelected: 15,
    activeUsersPrevious: 10,
    totalConversations: 88,
    totalInteractions: 120,
    totalTokens: 1_500_000,
    ptuTokens: 1_100_000,
    billableTokens: 400_000,
  },
  adoption: {
    activeRatePercent: 45.5,
    activeUsersChangePercent: 50,
    conversationsChangePercent: 12,
    interactionsChangePercent: 16,
    conversationsPerActiveUser: 5.9,
    interactionsPerActiveUser: 8,
    newUsers: 3,
    returningUsers: 12,
  },
  dailyActivity: [
    {
      date: '2026-08-18',
      activeUsers: 4,
      interactions: 21,
      conversations: 12,
      tokens: 190_000,
      ptuTokens: 170_000,
      billableTokens: 20_000,
    },
  ],
  heatmap: [
    {
      dayIndex: 1,
      hour: 10,
      activeUsers: 4,
      interactions: 9,
      tokens: 87_000,
      ptuTokens: 70_000,
      billableTokens: 17_000,
    },
  ],
  modelUsage: [
    {
      model: 'gpt-5.6-sol',
      tokens: 1_000_000,
      interactions: 28,
      activeUsers: 8,
      tokenCount: 1_000_000,
      transactionCount: 28,
      percentage: 66.7,
    },
  ],
  endpointUsage: [],
  workloadUsage: [
    {
      workload: 'Chat',
      tokens: 1_000_000,
      interactions: 80,
      activeUsers: 12,
      percentage: 66.7,
    },
  ],
  billingUsage: {
    ptuTokens: 1_100_000,
    billableTokens: 400_000,
    unknownTokens: 0,
    ptuPercentage: 73.3,
    billablePercentage: 26.7,
  },
  topAgents: [],
  serviceUsage: [],
  anomalies: [],
  limitPressure: {
    month: '2026-08',
    policy: {
      source: 'published',
      version: 3,
      enforcementMode: 'soft_request_boundary',
    },
    organization: {
      usageCredits: 950,
      budgetCredits: 1000,
      utilizationPercent: 95,
      unlimited: false,
    },
    bands: {
      under80: 2,
      from80To89: 1,
      from90To99: 1,
      atOrOver100: 0,
      unlimited: 1,
    },
    attention: [],
    generatedAt: '2026-08-18T18:00:00.000Z',
  },
  retention: {
    standardConversationRetentionDays: 30,
    lastStatus: 'success',
    lastStartedAt: '2026-08-18T17:00:00.000Z',
    lastSucceededAt: '2026-08-18T17:01:00.000Z',
    lastFailedAt: null,
    lastSummary: null,
    lastError: null,
    isOverdue: false,
  },
  totalUsers: 33,
  activeUsersToday: 4,
  activeUsersWeek: 15,
  totalConversations: 88,
  burnRate: 214_286,
  dailyUsage: [
    {
      date: '2026-08-18',
      tokens: 190_000,
      transactions: 21,
      conversations: 12,
    },
  ],
};

describe('adaptAdminOverviewAnalytics', () => {
  it('returns no view model before analytics loads', () => {
    expect(adaptAdminOverviewAnalytics()).toBeNull();
  });

  it('maps the strict server contract to display labels without inventing values', () => {
    const result = adaptAdminOverviewAnalytics(analytics);

    expect(result?.summary.totalInteractions).toBe(120);
    expect(result?.adoption.returningUsers).toBe(12);
    expect(result?.heatmap[0]).toMatchObject({ dayIndex: 1, hour: 10, activeUsers: 4 });
    expect(result?.modelUsage[0]).toMatchObject({ name: 'gpt-5.6-sol', tokens: 1_000_000 });
    expect(result?.workloadUsage[0]).toMatchObject({ name: 'Chat', interactions: 80 });
    expect(result?.limitPressure?.policy.source).toBe('published');
  });

  it('treats analytics collections omitted by an older backend as unavailable', () => {
    const partialAnalytics: Partial<TAdminAnalyticsResponse> = {
      ...analytics,
      dailyActivity: undefined,
      heatmap: undefined,
      modelUsage: undefined,
      workloadUsage: undefined,
      billingUsage: undefined,
      topAgents: undefined,
      serviceUsage: undefined,
      anomalies: undefined,
    };

    expect(adaptAdminOverviewAnalytics(partialAnalytics)).toMatchObject({
      dailyActivity: [],
      heatmap: [],
      modelUsage: [],
      workloadUsage: [],
      billingUsage: null,
      topAgents: [],
      serviceUsage: [],
      anomalies: [],
    });
  });

  it('rejects a legacy response that lacks the core overview contract', () => {
    expect(
      adaptAdminOverviewAnalytics({
        totalUsers: 33,
        activeUsersToday: 4,
        activeUsersWeek: 15,
        totalConversations: 88,
        burnRate: 214_286,
        dailyUsage: [],
      }),
    ).toBeNull();
  });
});
