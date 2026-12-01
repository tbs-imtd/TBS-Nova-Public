const { Transaction } = require('~/db/models');
const {
  FINOPS_TRANSACTION_INDEX_KEYS,
  FINOPS_TRANSACTION_INDEX_NAME,
  ensureFinOpsTransactionIndex,
} = require('../FinOpsTransactionIndex');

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

describe('FinOpsTransactionIndex', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Transaction.collection.createIndex.mockResolvedValue(FINOPS_TRANSACTION_INDEX_NAME);
  });

  it('creates the date-range index when it is missing', async () => {
    Transaction.collection.indexes.mockResolvedValue([{ name: '_id_', key: { _id: 1 } }]);

    await ensureFinOpsTransactionIndex();

    expect(Transaction.collection.createIndex).toHaveBeenCalledWith(FINOPS_TRANSACTION_INDEX_KEYS, {
      name: FINOPS_TRANSACTION_INDEX_NAME,
    });
  });

  it('creates the date-range index when the collection does not exist yet', async () => {
    Transaction.collection.indexes.mockRejectedValue({
      code: 26,
      codeName: 'NamespaceNotFound',
    });

    await ensureFinOpsTransactionIndex();

    expect(Transaction.collection.createIndex).toHaveBeenCalledTimes(1);
  });

  it('leaves an equivalent index unchanged even when the name differs', async () => {
    Transaction.collection.indexes.mockResolvedValue([
      { name: 'createdAt_1_tokenType_1', key: { createdAt: 1, tokenType: 1 } },
    ]);

    await ensureFinOpsTransactionIndex();

    expect(Transaction.collection.createIndex).not.toHaveBeenCalled();
  });

  it('fails closed when the database cannot verify the index', async () => {
    Transaction.collection.indexes.mockRejectedValue(new Error('permission denied'));

    await expect(ensureFinOpsTransactionIndex()).rejects.toThrow('permission denied');
    expect(Transaction.collection.createIndex).not.toHaveBeenCalled();
  });
});
