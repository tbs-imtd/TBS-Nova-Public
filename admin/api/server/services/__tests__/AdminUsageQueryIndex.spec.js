const { Transaction } = require('~/db/models');
const {
  ADMIN_USAGE_TRANSACTION_INDEX_KEYS,
  ADMIN_USAGE_TRANSACTION_INDEX_NAME,
  ensureAdminUsageTransactionIndex,
} = require('../AdminUsageQueryIndex');

jest.mock('@librechat/data-schemas', () => ({ logger: { info: jest.fn() } }));
jest.mock('~/db/models', () => ({
  Transaction: {
    collection: {
      indexes: jest.fn(),
      createIndex: jest.fn(),
    },
  },
}));

describe('Admin Usage transaction index', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Transaction.collection.createIndex.mockResolvedValue(ADMIN_USAGE_TRANSACTION_INDEX_NAME);
  });

  it('creates the user activity index when absent', async () => {
    Transaction.collection.indexes.mockResolvedValue([{ name: '_id_', key: { _id: 1 } }]);

    await ensureAdminUsageTransactionIndex();

    expect(Transaction.collection.createIndex).toHaveBeenCalledWith(
      ADMIN_USAGE_TRANSACTION_INDEX_KEYS,
      { name: ADMIN_USAGE_TRANSACTION_INDEX_NAME },
    );
  });

  it('accepts an equivalent existing index', async () => {
    Transaction.collection.indexes.mockResolvedValue([
      { name: 'user_1_createdAt_-1', key: { user: 1, createdAt: -1 } },
    ]);

    await ensureAdminUsageTransactionIndex();

    expect(Transaction.collection.createIndex).not.toHaveBeenCalled();
  });

  it('creates the index for a missing collection', async () => {
    Transaction.collection.indexes.mockRejectedValue({ codeName: 'NamespaceNotFound' });

    await ensureAdminUsageTransactionIndex();

    expect(Transaction.collection.createIndex).toHaveBeenCalledTimes(1);
  });

  it('surfaces inspection failures', async () => {
    Transaction.collection.indexes.mockRejectedValue(new Error('permission denied'));

    await expect(ensureAdminUsageTransactionIndex()).rejects.toThrow('permission denied');
    expect(Transaction.collection.createIndex).not.toHaveBeenCalled();
  });
});
