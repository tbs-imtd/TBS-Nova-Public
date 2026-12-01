const { Transaction } = require('~/db/models');
const {
  ADMIN_OVERVIEW_TRANSACTION_INDEX_KEYS,
  ADMIN_OVERVIEW_TRANSACTION_INDEX_NAME,
  ensureAdminOverviewTransactionIndex,
} = require('../AdminOverviewTransactionIndex');

jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn() },
}));

jest.mock('~/db/models', () => ({
  Transaction: {
    collection: {
      indexes: jest.fn(),
      createIndex: jest.fn(),
    },
  },
}));

describe('AdminOverviewTransactionIndex', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Transaction.collection.createIndex.mockResolvedValue(ADMIN_OVERVIEW_TRANSACTION_INDEX_NAME);
  });

  it('creates the tenant usage index when it is missing', async () => {
    Transaction.collection.indexes.mockResolvedValue([{ name: '_id_', key: { _id: 1 } }]);

    await ensureAdminOverviewTransactionIndex();

    expect(Transaction.collection.createIndex).toHaveBeenCalledWith(
      ADMIN_OVERVIEW_TRANSACTION_INDEX_KEYS,
      { name: ADMIN_OVERVIEW_TRANSACTION_INDEX_NAME },
    );
  });

  it('leaves an equivalent index unchanged even when the name differs', async () => {
    Transaction.collection.indexes.mockResolvedValue([
      {
        name: 'equivalent_index',
        key: { tenantId: 1, tokenType: 1, createdAt: 1 },
      },
    ]);

    await ensureAdminOverviewTransactionIndex();

    expect(Transaction.collection.createIndex).not.toHaveBeenCalled();
  });

  it('creates the index before the transactions collection exists', async () => {
    Transaction.collection.indexes.mockRejectedValue({
      code: 26,
      codeName: 'NamespaceNotFound',
    });

    await ensureAdminOverviewTransactionIndex();

    expect(Transaction.collection.createIndex).toHaveBeenCalledTimes(1);
  });

  it('fails closed when index verification fails', async () => {
    Transaction.collection.indexes.mockRejectedValue(new Error('permission denied'));

    await expect(ensureAdminOverviewTransactionIndex()).rejects.toThrow('permission denied');
    expect(Transaction.collection.createIndex).not.toHaveBeenCalled();
  });
});
