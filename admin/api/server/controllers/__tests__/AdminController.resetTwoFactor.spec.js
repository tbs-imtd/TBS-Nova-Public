jest.mock('@librechat/data-schemas', () => ({
  logger: { error: jest.fn(), info: jest.fn(), debug: jest.fn(), warn: jest.fn() },
}));

jest.mock('@librechat/api', () => ({
  isEnabled: jest.fn(),
  keyvMongo: {},
}));

const mockFindById = jest.fn();
const mockUserFind = jest.fn();
const mockMonthlyUsageFind = jest.fn();
const mockUpdateUser = jest.fn();
const mockResetUsage = jest.fn();
const mockNotifyUserOfUsageReset = jest.fn();

jest.mock('~/db/models', () => ({
  User: {
    findById: (...args) => mockFindById(...args),
    find: (...args) => mockUserFind(...args),
  },
  Transaction: {},
  MonthlyUsage: { find: (...args) => mockMonthlyUsageFind(...args) },
  Group: {},
  Conversation: {},
  Agent: {},
}));

jest.mock('~/models', () => ({
  deleteAllUserSessions: jest.fn(),
  updateUser: (...args) => mockUpdateUser(...args),
}));

jest.mock('~/models/MonthlyUsage', () => ({
  getCurrentMonth: jest.fn(() => '2026-07'),
  getQuotaForAccountType: jest.fn(() => 10_000_000),
  getMonthGrossUsage: jest.fn(),
  getResetHistory: jest.fn(),
  resetUsage: (...args) => mockResetUsage(...args),
  setCustomQuota: jest.fn(),
}));

jest.mock('~/server/services/AuditService', () => ({
  trackAuditEvent: jest.fn(),
}));

jest.mock('~/server/services/UsageResetNotifyService', () => ({
  notifyUserOfUsageReset: (...args) => mockNotifyUserOfUsageReset(...args),
}));

jest.mock('~/server/services/StandardChatRetentionService', () => ({
  getRetentionOverview: jest.fn(),
}));

jest.mock('~/server/services/PermissionService', () => ({
  ensureGroupPrincipalExists: jest.fn(),
}));

jest.mock('~/server/services/GraphApiService', () => ({
  entraIdPrincipalFeatureEnabled: jest.fn(() => false),
  searchEntraIdPrincipals: jest.fn(),
}));

jest.mock('~/cache', () => ({
  getLogStores: jest.fn(),
}));

const { resetAllUsage, resetUserTwoFactor } = require('~/server/controllers/AdminController');

const createListQuery = (result) => {
  const query = {
    select: jest.fn(),
    sort: jest.fn(),
    limit: jest.fn(),
    lean: jest.fn().mockResolvedValue(result),
  };
  query.select.mockReturnValue(query);
  query.sort.mockReturnValue(query);
  query.limit.mockReturnValue(query);
  return query;
};

describe('AdminController.resetUserTwoFactor', () => {
  const res = () => {
    const response = {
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
    };
    return response;
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('rejects non-local providers', async () => {
    mockFindById.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        _id: 'user-1',
        provider: 'openid',
        twoFactorEnabled: true,
      }),
    });

    const response = res();
    await resetUserTwoFactor({ params: { userId: 'user-1' } }, response);

    expect(response.statusCode).toBe(400);
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it('rejects local users without 2FA enabled', async () => {
    mockFindById.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        _id: 'user-1',
        provider: 'local',
        twoFactorEnabled: false,
      }),
    });

    const response = res();
    await resetUserTwoFactor({ params: { userId: 'user-1' } }, response);

    expect(response.statusCode).toBe(400);
    expect(mockUpdateUser).not.toHaveBeenCalled();
  });

  it('resets 2FA for local users with 2FA enabled', async () => {
    mockFindById.mockReturnValue({
      lean: jest.fn().mockResolvedValue({
        _id: 'user-1',
        provider: 'local',
        twoFactorEnabled: true,
      }),
    });
    mockUpdateUser.mockResolvedValue({});

    const response = res();
    await resetUserTwoFactor({ params: { userId: 'user-1' } }, response);

    expect(response.statusCode).toBe(200);
    expect(mockUpdateUser).toHaveBeenCalledWith('user-1', {
      totpSecret: null,
      backupCodes: [],
      twoFactorEnabled: false,
    });
  });
});

describe('AdminController.resetAllUsage', () => {
  const createResponse = () => {
    const response = {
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
    };
    return response;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockResetUsage.mockImplementation((userId) =>
      Promise.resolve({
        previousUsage: Number(String(userId).split('-')[1]) * 100,
        monthGrossBeforeReset: 1000,
        month: '2026-07',
      }),
    );
    mockNotifyUserOfUsageReset.mockResolvedValue(undefined);
  });

  it('processes reset-all records in bounded pages', async () => {
    const firstBatch = Array.from({ length: 10 }, (_, index) => ({
      _id: `record-${String(index + 1).padStart(2, '0')}`,
      user: `user-${index + 1}`,
    }));
    const secondBatch = [{ _id: 'record-11', user: 'user-11' }];
    mockMonthlyUsageFind
      .mockReturnValueOnce(createListQuery(firstBatch))
      .mockReturnValueOnce(createListQuery(secondBatch));
    mockUserFind
      .mockReturnValueOnce({
        lean: jest
          .fn()
          .mockResolvedValue(
            firstBatch.map((record) => ({ _id: record.user, email: `${record.user}@example.com` })),
          ),
      })
      .mockReturnValueOnce({
        lean: jest
          .fn()
          .mockResolvedValue([{ _id: secondBatch[0].user, email: 'user-11@example.com' }]),
      });

    const response = createResponse();
    await resetAllUsage(
      {
        user: { id: 'admin-1', email: 'admin@example.com', name: 'Admin' },
      },
      response,
    );

    expect(mockMonthlyUsageFind).toHaveBeenNthCalledWith(1, { month: '2026-07' });
    expect(mockMonthlyUsageFind).toHaveBeenNthCalledWith(2, {
      month: '2026-07',
      _id: { $gt: 'record-10' },
    });
    expect(mockResetUsage).toHaveBeenCalledTimes(11);
    expect(mockNotifyUserOfUsageReset).toHaveBeenCalledTimes(11);
    expect(response.statusCode).toBe(200);
    expect(response.body).toEqual({
      message: 'Successfully reset usage for 11 users',
      usersAffected: 11,
    });
  });
});
