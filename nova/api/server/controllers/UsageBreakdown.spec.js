const mockEnsureMonthlyUsageRecord = jest.fn();
const mockGetUsagePeriodStart = jest.fn();
const mockGetMonthlyUsageBreakdown = jest.fn();
const mockLoggerError = jest.fn();

jest.mock('@librechat/data-schemas', () => ({ logger: { error: mockLoggerError } }));

jest.mock('~/models/MonthlyUsage', () => ({
  ensureMonthlyUsageRecord: (...args) => mockEnsureMonthlyUsageRecord(...args),
  getUsagePeriodStart: (...args) => mockGetUsagePeriodStart(...args),
  getMonthlyUsageBreakdown: (...args) => mockGetMonthlyUsageBreakdown(...args),
}));

const usageBreakdownController = require('./UsageBreakdown');

describe('usageBreakdownController', () => {
  const createResponse = () => ({
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  });

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns an aggregate for the current post-reset usage period', async () => {
    const req = { user: { id: 'user-1' } };
    const res = createResponse();
    const record = { usage: 1_000, selfServiceResetCount: 1 };
    const periodStart = new Date('2026-09-01T12:00:00.000Z');
    const breakdown = {
      periodStart: periodStart.toISOString(),
      totalCredits: 1_000,
      byModel: [{ key: 'gpt-5.6-sol', credits: 1_000, percentage: 100 }],
      byReasoningEffort: [{ key: 'high', credits: 1_000, percentage: 100 }],
      byTokenType: [{ key: 'completion', credits: 1_000, percentage: 100 }],
    };
    mockEnsureMonthlyUsageRecord.mockResolvedValue({ record, quota: 10_000 });
    mockGetUsagePeriodStart.mockReturnValue(periodStart);
    mockGetMonthlyUsageBreakdown.mockResolvedValue(breakdown);

    await usageBreakdownController(req, res);

    expect(mockEnsureMonthlyUsageRecord).toHaveBeenCalledWith('user-1');
    expect(mockGetMonthlyUsageBreakdown).toHaveBeenCalledWith({
      userId: 'user-1',
      periodStart,
      currentUsage: 1_000,
    });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(breakdown);
  });

  it('returns a stable error without exposing database details', async () => {
    const req = { user: { id: 'user-2' } };
    const res = createResponse();
    mockEnsureMonthlyUsageRecord.mockRejectedValue(new Error('database unavailable'));

    await usageBreakdownController(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ code: 'usage_breakdown_failed' });
  });
});
