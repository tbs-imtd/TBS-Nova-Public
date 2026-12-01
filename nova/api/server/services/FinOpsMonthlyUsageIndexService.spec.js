const { MonthlyUsage } = require('~/db/models');
const {
  FINOPS_MONTHLY_USAGE_INDEX_KEYS,
  FINOPS_MONTHLY_USAGE_INDEX_NAME,
  ensureFinOpsMonthlyUsageIndex,
} = require('./FinOpsMonthlyUsageIndexService');

jest.mock('@librechat/data-schemas', () => ({ logger: { info: jest.fn() } }));
jest.mock('~/db/models', () => ({
  MonthlyUsage: {
    collection: {
      indexes: jest.fn(),
      createIndex: jest.fn(),
    },
  },
}));

describe('FinOps monthly usage index', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    MonthlyUsage.collection.createIndex.mockResolvedValue(FINOPS_MONTHLY_USAGE_INDEX_NAME);
  });

  it('creates the month-leading index when it is absent', async () => {
    MonthlyUsage.collection.indexes.mockResolvedValue([{ name: '_id_', key: { _id: 1 } }]);

    await ensureFinOpsMonthlyUsageIndex();

    expect(MonthlyUsage.collection.createIndex).toHaveBeenCalledWith(
      FINOPS_MONTHLY_USAGE_INDEX_KEYS,
      { name: FINOPS_MONTHLY_USAGE_INDEX_NAME },
    );
  });

  it('does not duplicate an equivalent index with another name', async () => {
    MonthlyUsage.collection.indexes.mockResolvedValue([
      { name: 'month_1_user_1', key: { month: 1, user: 1 } },
    ]);

    await ensureFinOpsMonthlyUsageIndex();

    expect(MonthlyUsage.collection.createIndex).not.toHaveBeenCalled();
  });

  it('creates the index when the collection does not exist yet', async () => {
    MonthlyUsage.collection.indexes.mockRejectedValue({ code: 26 });

    await ensureFinOpsMonthlyUsageIndex();

    expect(MonthlyUsage.collection.createIndex).toHaveBeenCalledTimes(1);
  });

  it('does not hide index-inspection failures', async () => {
    MonthlyUsage.collection.indexes.mockRejectedValue(new Error('permission denied'));

    await expect(ensureFinOpsMonthlyUsageIndex()).rejects.toThrow('permission denied');
    expect(MonthlyUsage.collection.createIndex).not.toHaveBeenCalled();
  });
});
