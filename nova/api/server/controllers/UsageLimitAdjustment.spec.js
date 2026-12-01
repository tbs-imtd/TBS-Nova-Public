const mockApplyUsageLimitAdjustment = jest.fn();

jest.mock('~/models/UsageLimitAdjustment', () => {
  class UsageLimitAdjustmentError extends Error {
    constructor(code, status) {
      super(code);
      this.code = code;
      this.status = status;
    }
  }

  return {
    UsageLimitAdjustmentError,
    applyUsageLimitAdjustment: (...args) => mockApplyUsageLimitAdjustment(...args),
  };
});

const { UsageLimitAdjustmentError } = require('~/models/UsageLimitAdjustment');
const usageLimitAdjustmentController = require('./UsageLimitAdjustment');

const createResponse = () => ({
  status: jest.fn().mockReturnThis(),
  json: jest.fn().mockReturnThis(),
});

describe('usageLimitAdjustmentController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects invalid payloads before applying an adjustment', async () => {
    const req = {
      user: { id: 'user-1' },
      body: { resetUsage: false, upgradeToPro: false, justification: 'Need capacity.' },
    };
    const res = createResponse();

    await usageLimitAdjustmentController(req, res);

    expect(mockApplyUsageLimitAdjustment).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ code: 'invalid_limit_adjustment' });
  });

  it('applies a valid adjustment only to the authenticated user', async () => {
    const req = {
      user: { id: 'user-1' },
      body: { resetUsage: true, upgradeToPro: false, justification: ' Need capacity. ' },
    };
    const res = createResponse();
    mockApplyUsageLimitAdjustment.mockResolvedValue({
      accountType: 'Plus',
      balance: {
        usage: 0,
        quota: 100,
        remaining: 100,
        usagePercentage: 0,
        source: 'legacy',
      },
    });

    await usageLimitAdjustmentController(req, res);

    expect(mockApplyUsageLimitAdjustment).toHaveBeenCalledWith({
      userId: 'user-1',
      req,
      resetUsage: true,
      upgradeToPro: false,
      justification: 'Need capacity.',
    });
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      accountType: 'Plus',
      balance: expect.objectContaining({ usage: 0, quota: 100, isUnlimited: false }),
    });
  });

  it('returns a safe conflict response when an upgrade is unavailable', async () => {
    const req = {
      user: { id: 'user-1' },
      body: { resetUsage: false, upgradeToPro: true, justification: 'Need Pro.' },
    };
    const res = createResponse();
    mockApplyUsageLimitAdjustment.mockRejectedValue(
      new UsageLimitAdjustmentError('upgrade_not_available', 409),
    );

    await usageLimitAdjustmentController(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({ code: 'upgrade_not_available' });
  });
});
