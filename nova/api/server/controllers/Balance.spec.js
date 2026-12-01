const mockGetMonthlyUsageSummary = jest.fn();
const mockGetUsageLimitAdjustmentConfig = jest.fn();

jest.mock('~/models/MonthlyUsage', () => ({
  getMonthlyUsageSummary: (...args) => mockGetMonthlyUsageSummary(...args),
}));
jest.mock('~/server/services/UsageLimitAdjustmentConfigService', () => ({
  getUsageLimitAdjustmentConfig: (...args) => mockGetUsageLimitAdjustmentConfig(...args),
}));

const balanceController = require('./Balance');

describe('balanceController', () => {
  const createResponse = () => ({
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetUsageLimitAdjustmentConfig.mockResolvedValue({ maxUsageResetsPerMonth: 2 });
  });

  it('returns the effective published monthly envelope', async () => {
    const req = { user: { id: 'user-1' } };
    const res = createResponse();
    mockGetMonthlyUsageSummary.mockResolvedValue({
      usage: 400,
      quota: 1_000,
      remaining: 600,
      usagePercentage: 40,
      source: 'published',
      policyVersion: 3,
      currency: 'CAD',
      enforcementMode: 'soft_request_boundary',
      envelopeScope: 'plus',
      selfServiceResetCount: 1,
    });

    await balanceController(req, res);

    expect(mockGetMonthlyUsageSummary).toHaveBeenCalledWith({ userId: 'user-1', req });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      usage: 400,
      quota: 1_000,
      remaining: 600,
      usagePercentage: 40,
      isUnlimited: false,
      source: 'published',
      policyVersion: 3,
      currency: 'CAD',
      enforcementMode: 'soft_request_boundary',
      envelopeScope: 'plus',
      usageResetCount: 1,
      usageResetLimit: 2,
      canResetUsage: true,
    });
  });

  it('marks a null published tier envelope as unlimited', async () => {
    const req = { user: { id: 'user-2' } };
    const res = createResponse();
    mockGetMonthlyUsageSummary.mockResolvedValue({
      usage: 400,
      quota: null,
      remaining: null,
      usagePercentage: null,
      source: 'published',
      policyVersion: 4,
      currency: 'CAD',
      enforcementMode: 'soft_request_boundary',
      envelopeScope: 'pro',
      selfServiceResetCount: 2,
    });

    await balanceController(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        quota: null,
        remaining: null,
        isUnlimited: true,
        usageResetCount: 2,
        usageResetLimit: 2,
        canResetUsage: false,
      }),
    );
  });
});
