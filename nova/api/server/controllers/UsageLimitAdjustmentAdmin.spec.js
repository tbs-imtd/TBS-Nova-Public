const mockFind = jest.fn();
const mockFindById = jest.fn();
const mockFindUsers = jest.fn();
const mockFindUserById = jest.fn();
const mockGetConfig = jest.fn();
const mockUpsertConfig = jest.fn();

jest.mock('~/db/models', () => ({
  UsageLimitAdjustment: {
    find: (...args) => mockFind(...args),
    findById: (...args) => mockFindById(...args),
  },
  User: {
    find: (...args) => mockFindUsers(...args),
    findById: (...args) => mockFindUserById(...args),
  },
}));
jest.mock('~/server/services/UsageLimitAdjustmentConfigService', () => ({
  getUsageLimitAdjustmentConfig: (...args) => mockGetConfig(...args),
  upsertUsageLimitAdjustmentConfig: (...args) => mockUpsertConfig(...args),
}));

const {
  getUsageLimitAdjustmentConfig,
  getUsageLimitAdjustment,
  getUsageLimitAdjustments,
  updateUsageLimitAdjustmentConfig,
} = require('./UsageLimitAdjustmentAdmin');

const createResponse = () => ({
  status: jest.fn().mockReturnThis(),
  json: jest.fn().mockReturnThis(),
});

const createRecord = (id, overrides = {}) => ({
  _id: { toString: () => id },
  user: { toString: () => '66d0d8747dff861c321bf456' },
  resetUsage: true,
  upgradeToPro: false,
  justification: 'Need capacity for an urgent briefing.',
  outcome: 'applied',
  previousAccountType: 'Plus',
  newAccountType: 'Plus',
  previousUsage: 100,
  newUsage: 0,
  previousQuota: 500,
  newQuota: 500,
  appliedAt: new Date('2026-08-28T12:00:01.000Z'),
  createdAt: new Date('2026-08-28T12:00:00.000Z'),
  updatedAt: new Date('2026-08-28T12:00:01.000Z'),
  ...overrides,
});

const mockListQuery = (records) => {
  const lean = jest.fn().mockResolvedValue(records);
  const limit = jest.fn(() => ({ lean }));
  const sort = jest.fn(() => ({ limit }));
  mockFind.mockReturnValue({ sort });
  return { limit };
};

const mockUserQuery = (method, users) => {
  const lean = jest.fn().mockResolvedValue(users);
  const select = jest.fn(() => ({ lean }));
  method.mockReturnValue({ select });
};

describe('UsageLimitAdjustmentAdminController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns a bounded filtered page without justifications', async () => {
    const firstId = '66d0d8747dff861c321bf123';
    const secondId = '66d0d8747dff861c321bf122';
    const { limit } = mockListQuery([createRecord(firstId), createRecord(secondId)]);
    mockUserQuery(mockFindUsers, [
      {
        _id: { toString: () => '66d0d8747dff861c321bf456' },
        name: 'Example User',
        email: 'user@example.gc.ca',
      },
    ]);
    const res = createResponse();

    await getUsageLimitAdjustments(
      { query: { limit: '1', outcome: 'applied', action: 'reset_usage' } },
      res,
    );

    expect(mockFind).toHaveBeenCalledWith({ outcome: 'applied', resetUsage: true });
    expect(limit).toHaveBeenCalledWith(2);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      requests: [
        expect.objectContaining({
          id: firstId,
          user: {
            id: '66d0d8747dff861c321bf456',
            name: 'Example User',
            email: 'user@example.gc.ca',
          },
        }),
      ],
      nextCursor: firstId,
    });
    expect(res.json.mock.calls[0][0].requests[0]).not.toHaveProperty('justification');
  });

  it('returns the complete request detail', async () => {
    const id = '66d0d8747dff861c321bf123';
    const lean = jest.fn().mockResolvedValue(createRecord(id));
    mockFindById.mockReturnValue({ lean });
    mockUserQuery(mockFindUserById, {
      _id: { toString: () => '66d0d8747dff861c321bf456' },
      name: 'Example User',
      email: 'user@example.gc.ca',
    });
    const res = createResponse();

    await getUsageLimitAdjustment({ params: { requestId: id } }, res);

    expect(mockFindById).toHaveBeenCalledWith(id);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      request: expect.objectContaining({
        id,
        justification: 'Need capacity for an urgent briefing.',
        previousUsage: 100,
        newUsage: 0,
      }),
    });
  });

  it('rejects malformed request identifiers before querying MongoDB', async () => {
    const res = createResponse();

    await getUsageLimitAdjustment({ params: { requestId: 'invalid' } }, res);

    expect(mockFindById).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('reads and updates the monthly reset configuration', async () => {
    const config = {
      maxUsageResetsPerMonth: 3,
      updatedAt: '2026-09-02T12:00:00.000Z',
      updatedBy: '66d0d8747dff861c321bf999',
    };
    mockGetConfig.mockResolvedValue(config);
    mockUpsertConfig.mockResolvedValue(config);
    const getResponse = createResponse();
    const updateResponse = createResponse();

    await getUsageLimitAdjustmentConfig({}, getResponse);
    await updateUsageLimitAdjustmentConfig(
      {
        body: { maxUsageResetsPerMonth: 3 },
        user: { id: '66d0d8747dff861c321bf999' },
      },
      updateResponse,
    );

    expect(getResponse.json).toHaveBeenCalledWith(config);
    expect(mockUpsertConfig).toHaveBeenCalledWith({
      maxUsageResetsPerMonth: 3,
      updatedBy: '66d0d8747dff861c321bf999',
    });
    expect(updateResponse.json).toHaveBeenCalledWith(config);
  });

  it('rejects an invalid monthly reset configuration', async () => {
    const res = createResponse();

    await updateUsageLimitAdjustmentConfig(
      { body: { maxUsageResetsPerMonth: 0 }, user: { id: 'admin-1' } },
      res,
    );

    expect(mockUpsertConfig).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({ code: 'invalid_usage_limit_adjustment_config' });
  });
});
