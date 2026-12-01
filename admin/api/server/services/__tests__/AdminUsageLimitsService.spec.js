const mockGetRoster = jest.fn();
const mockTransactionAggregate = jest.fn();
const mockResetAggregate = jest.fn();

const { adminUsageLimitsResponseSchema } = require('librechat-data-provider');

jest.mock('~/db/models', () => ({
  Transaction: { aggregate: (...args) => mockTransactionAggregate(...args) },
  UsageResetLog: { aggregate: (...args) => mockResetAggregate(...args) },
}));
jest.mock('~/server/services/NovaFinOpsLimitPressureService', () => ({
  getNovaFinOpsLimitPressureRoster: (...args) => mockGetRoster(...args),
}));

const { getAdminUsageLimits } = require('~/server/services/AdminUsageLimitsService');

describe('AdminUsageLimitsService', () => {
  const userId = '64b000000000000000000001';
  const roster = {
    month: '2026-08',
    policy: { source: 'published', version: 2, enforcementMode: 'soft_request_boundary' },
    organization: {
      usageCredits: 1000,
      budgetCredits: 5000,
      utilizationPercent: 20,
      unlimited: false,
    },
    bands: { under80: 1, from80To89: 0, from90To99: 0, atOrOver100: 0, unlimited: 0 },
    tiers: [
      {
        accountType: 'Plus',
        users: 1,
        usageCredits: 1000,
        finiteBudgetCredits: 5000,
        unlimitedUsers: 0,
        nearLimitUsers: 0,
        breachedUsers: 0,
      },
    ],
    users: [
      {
        userId,
        name: 'Nova Admin',
        email: 'admin@test.com',
        accountType: 'Plus',
        envelopeScope: 'plus',
        usageCredits: 1000,
        budgetCredits: 5000,
        remainingCredits: 4000,
        utilizationPercent: 20,
        status: 'healthy',
      },
    ],
    pageInfo: { nextCursor: null, hasNextPage: false, total: 1 },
    generatedAt: '2026-08-18T16:00:00.000Z',
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetRoster.mockResolvedValue(roster);
    mockTransactionAggregate
      .mockResolvedValueOnce([
        { _id: '2026-08-17', usageCredits: 250 },
        { _id: '2026-08-18', usageCredits: 750 },
      ])
      .mockResolvedValueOnce([{ _id: userId, lastActiveAt: new Date('2026-08-18T15:00:00.000Z') }]);
    mockResetAggregate.mockResolvedValue([]);
  });

  it('composes authoritative envelopes with server-side Toronto business-day projections', async () => {
    const signal = new AbortController().signal;
    const req = { get: jest.fn(), adminRequestSignal: signal };
    const query = { limit: '25', status: 'under80' };
    const response = await getAdminUsageLimits(req, query, {
      now: () => new Date('2026-08-18T16:00:00.000Z'),
    });

    expect(mockGetRoster).toHaveBeenCalledWith(req, query);
    expect(response.forecast.projectedUsageCredits).toBeGreaterThan(
      response.organization.usageCredits,
    );
    expect(response.forecast.businessDaysRemaining).toBeGreaterThan(0);
    expect(response.trend).toHaveLength(31);
    expect(response.trend[17].cumulativeUsageCredits).toBe(1000);
    expect(response.users[0]).toMatchObject({
      lastActiveAt: '2026-08-18T15:00:00.000Z',
      projectedUsageCredits: response.forecast.projectedUsageCredits,
    });
    expect(adminUsageLimitsResponseSchema.parse(response)).toEqual(response);
    expect(mockTransactionAggregate).toHaveBeenCalledTimes(2);
    expect(mockResetAggregate).toHaveBeenCalledTimes(1);
    expect(mockTransactionAggregate.mock.calls[0][1]).toEqual({
      allowDiskUse: true,
      maxTimeMS: 6000,
      signal,
    });
    expect(mockResetAggregate.mock.calls[0][0][0]).toEqual({ $match: { month: '2026-08' } });
    expect(mockTransactionAggregate.mock.calls[1][0]).toEqual(
      expect.arrayContaining([
        { $sort: { user: 1, createdAt: -1 } },
        { $group: { _id: '$user', lastActiveAt: { $first: '$createdAt' } } },
      ]),
    );
  });
});
