const mockGetAdminOverview = jest.fn();
const mockGetNovaFinOpsLimitPressure = jest.fn();
const mockGetRetentionOverview = jest.fn();
const mockGenerateToken = jest.fn();

jest.mock('@librechat/data-schemas', () => ({
  logger: { error: jest.fn(), info: jest.fn(), debug: jest.fn(), warn: jest.fn() },
}));
jest.mock('@librechat/api', () => ({ isEnabled: jest.fn(), keyvMongo: {} }));
jest.mock('~/cache', () => ({ getLogStores: jest.fn() }));
jest.mock('~/db/models', () => ({
  User: {},
  Transaction: {},
  MonthlyUsage: {},
  Group: {},
  Conversation: {},
  Agent: {},
}));
jest.mock('~/models', () => ({
  deleteAllUserSessions: jest.fn(),
  generateToken: (...args) => mockGenerateToken(...args),
  updateUser: jest.fn(),
}));
jest.mock('~/models/MonthlyUsage', () => ({
  getCurrentMonth: jest.fn(),
  getQuotaForAccountType: jest.fn(),
  getMonthGrossUsage: jest.fn(),
  getUsageByModel: jest.fn(),
  getResetHistory: jest.fn(),
  resetUsage: jest.fn(),
  setCustomQuota: jest.fn(),
}));
jest.mock('~/server/services/PermissionService', () => ({
  ensureGroupPrincipalExists: jest.fn(),
}));
jest.mock('~/server/services/GraphApiService', () => ({
  entraIdPrincipalFeatureEnabled: jest.fn(() => false),
  searchEntraIdPrincipals: jest.fn(),
}));
jest.mock('~/server/services/StandardChatRetentionService', () => ({
  getRetentionOverview: (...args) => mockGetRetentionOverview(...args),
}));
jest.mock('~/server/services/AuditService', () => ({ trackAuditEvent: jest.fn() }));
jest.mock('~/server/services/UsageResetNotifyService', () => ({
  notifyUserOfUsageReset: jest.fn(),
}));
jest.mock('~/server/services/FinOpsService', () => ({ getFinOpsWorkspace: jest.fn() }));
jest.mock('~/server/services/AdminOverviewService', () => ({
  getAdminOverview: (...args) => mockGetAdminOverview(...args),
}));
jest.mock('~/server/services/NovaFinOpsLimitPressureService', () => {
  class NovaFinOpsLimitPressureError extends Error {
    constructor(statusCode, body) {
      super('Nova limit pressure request failed');
      this.name = 'NovaFinOpsLimitPressureError';
      this.statusCode = statusCode;
      this.body = body;
    }
  }

  return {
    NovaFinOpsLimitPressureError,
    getNovaFinOpsLimitPressure: (...args) => mockGetNovaFinOpsLimitPressure(...args),
  };
});

const { logger } = require('@librechat/data-schemas');
const {
  NovaFinOpsLimitPressureError,
} = require('~/server/services/NovaFinOpsLimitPressureService');
const { getAnalyticsOverview } = require('~/server/controllers/AdminController');

const createDeferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, reject, resolve };
};

const createResponse = () => ({
  statusCode: 200,
  body: null,
  status(code) {
    this.statusCode = code;
    return this;
  },
  json(payload) {
    this.body = payload;
    return this;
  },
  end() {
    return this;
  },
});

describe('AdminController.getAnalyticsOverview', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGenerateToken.mockResolvedValue('minted-application-token');
  });

  it('dispatches local aggregation, Nova pressure, and retention concurrently', async () => {
    const overview = createDeferred();
    const limitPressure = createDeferred();
    const retention = createDeferred();
    mockGetAdminOverview.mockReturnValue(overview.promise);
    mockGetNovaFinOpsLimitPressure.mockReturnValue(limitPressure.promise);
    mockGetRetentionOverview.mockReturnValue(retention.promise);
    const req = {
      query: { startDate: '2026-08-01', endDate: '2026-08-18' },
      get: jest.fn(),
    };
    const res = createResponse();

    const pendingResponse = getAnalyticsOverview(req, res);
    await Promise.resolve();

    expect(mockGetAdminOverview).toHaveBeenCalledWith(req.query, expect.any(Date), undefined);
    expect(mockGetNovaFinOpsLimitPressure).toHaveBeenCalledWith(req);
    expect(mockGetRetentionOverview).toHaveBeenCalledWith();

    limitPressure.resolve({ state: 'warning' });
    retention.resolve({ standardChat: { eligibleConversations: 5 } });
    overview.resolve({ summary: { totalInteractions: 42 } });
    await pendingResponse;

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      summary: { totalInteractions: 42 },
      limitPressure: { state: 'warning' },
      retention: { standardChat: { eligibleConversations: 5 } },
    });
  });

  it('preserves RangeError as a 400 while still dispatching every peer operation', async () => {
    mockGetAdminOverview.mockRejectedValue(
      new RangeError('Date range cannot exceed 365 calendar days'),
    );
    mockGetNovaFinOpsLimitPressure.mockResolvedValue({ state: 'normal' });
    mockGetRetentionOverview.mockResolvedValue({});
    const res = createResponse();

    await getAnalyticsOverview({ query: {}, get: jest.fn() }, res);

    expect(mockGetNovaFinOpsLimitPressure).toHaveBeenCalledTimes(1);
    expect(mockGetRetentionOverview).toHaveBeenCalledTimes(1);
    expect(res.statusCode).toBe(400);
    expect(res.body).toEqual({ message: 'Date range cannot exceed 365 calendar days' });
  });

  it('keeps local analytics available when Nova limit pressure is unavailable', async () => {
    const proxyBody = { error: 'Too many requests', error_code: 'RATE_LIMITED' };
    mockGetAdminOverview.mockResolvedValue({ summary: { totalInteractions: 42 } });
    mockGetNovaFinOpsLimitPressure.mockRejectedValue(
      new NovaFinOpsLimitPressureError(429, proxyBody),
    );
    mockGetRetentionOverview.mockResolvedValue({ lastStatus: 'success' });
    const res = createResponse();

    await getAnalyticsOverview({ query: {}, get: jest.fn() }, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      summary: { totalInteractions: 42 },
      limitPressure: null,
      retention: { lastStatus: 'success' },
    });
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      '[AdminController.getAnalyticsOverview] Limit pressure unavailable',
    );
  });

  it('keeps local analytics available when retention status is unavailable', async () => {
    mockGetAdminOverview.mockResolvedValue({ summary: { totalInteractions: 42 } });
    mockGetNovaFinOpsLimitPressure.mockResolvedValue({ state: 'normal' });
    mockGetRetentionOverview.mockRejectedValue(new Error('retention unavailable'));
    const res = createResponse();

    await getAnalyticsOverview({ query: {}, get: jest.fn() }, res);

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      summary: { totalInteractions: 42 },
      limitPressure: { state: 'normal' },
      retention: null,
    });
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      '[AdminController.getAnalyticsOverview] Retention status unavailable',
    );
  });

  it('keeps local analytics available when OpenID proxy-token preparation fails', async () => {
    mockGetAdminOverview.mockResolvedValue({ summary: { totalInteractions: 42 } });
    mockGenerateToken.mockRejectedValue(new Error('token generation failed'));
    mockGetRetentionOverview.mockResolvedValue({ lastStatus: 'success' });
    const res = createResponse();

    await getAnalyticsOverview(
      { authStrategy: 'openidJwt', query: {}, user: { id: 'admin-1' }, get: jest.fn() },
      res,
    );

    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({
      summary: { totalInteractions: 42 },
      limitPressure: null,
      retention: { lastStatus: 'success' },
    });
    expect(mockGetNovaFinOpsLimitPressure).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      '[AdminController.getAnalyticsOverview] Limit pressure unavailable',
    );
  });

  it('reports Mongo aggregation timeouts as gateway timeouts', async () => {
    const failure = new Error('operation exceeded time limit');
    failure.codeName = 'MaxTimeMSExpired';
    mockGetAdminOverview.mockRejectedValue(failure);
    mockGetNovaFinOpsLimitPressure.mockResolvedValue({ state: 'normal' });
    mockGetRetentionOverview.mockResolvedValue({});
    const res = createResponse();

    await getAnalyticsOverview({ query: {}, get: jest.fn() }, res);

    expect(res.statusCode).toBe(504);
    expect(res.body).toEqual({ message: 'Error fetching analytics overview' });
    expect(logger.warn).toHaveBeenCalledWith(
      '[AdminController.getAnalyticsOverview] Analytics query timed out',
      {
        code: undefined,
        codeName: 'MaxTimeMSExpired',
      },
    );
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('reports a client disconnect as an abort rather than a server error', async () => {
    const abort = new Error('This operation was aborted');
    abort.name = 'AbortError';
    mockGetAdminOverview.mockRejectedValue(abort);
    mockGetNovaFinOpsLimitPressure.mockResolvedValue({ state: 'normal' });
    mockGetRetentionOverview.mockResolvedValue({});
    const res = createResponse();

    await getAnalyticsOverview({ query: {}, get: jest.fn() }, res);

    expect(res.statusCode).toBe(499);
    expect(res.body).toBeNull();
    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      '[AdminController.getAnalyticsOverview] Request aborted by the client',
    );
  });
});
