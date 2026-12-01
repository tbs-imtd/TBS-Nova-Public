const { logger } = require('@librechat/data-schemas');
const { Transaction } = require('~/db/models');

const FINOPS_TRANSACTION_INDEX_NAME = 'finops_createdAt_tokenType';
const FINOPS_TRANSACTION_INDEX_KEYS = Object.freeze({ createdAt: 1, tokenType: 1 });

const isMissingCollectionError = (error) =>
  error?.code === 26 || error?.codeName === 'NamespaceNotFound';

const isMatchingIndex = (index) => {
  const key = index.key ?? {};
  return key.createdAt === 1 && key.tokenType === 1 && Object.keys(key).length === 2;
};

const ensureFinOpsTransactionIndex = async () => {
  let indexes;
  try {
    indexes = await Transaction.collection.indexes();
  } catch (error) {
    if (!isMissingCollectionError(error)) {
      throw error;
    }
    indexes = [];
  }

  if (indexes.some(isMatchingIndex)) {
    logger.info('[FinOps] Transaction date-range index is present');
    return;
  }

  await Transaction.collection.createIndex(FINOPS_TRANSACTION_INDEX_KEYS, {
    name: FINOPS_TRANSACTION_INDEX_NAME,
  });
  logger.info('[FinOps] Created transaction date-range index');
};

module.exports = {
  FINOPS_TRANSACTION_INDEX_KEYS,
  FINOPS_TRANSACTION_INDEX_NAME,
  ensureFinOpsTransactionIndex,
};
