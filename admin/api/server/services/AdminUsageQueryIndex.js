const { logger } = require('@librechat/data-schemas');
const { Transaction } = require('~/db/models');

const ADMIN_USAGE_TRANSACTION_INDEX_NAME = 'admin_usage_user_createdAt';
const ADMIN_USAGE_TRANSACTION_INDEX_KEYS = Object.freeze({ user: 1, createdAt: -1 });

const isMissingCollectionError = (error) =>
  error?.code === 26 || error?.codeName === 'NamespaceNotFound';

const isMatchingIndex = (index) => {
  const key = index.key ?? {};
  return key.user === 1 && key.createdAt === -1 && Object.keys(key).length === 2;
};

const ensureAdminUsageTransactionIndex = async () => {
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
    logger.info('[Admin Usage] User activity index is present');
    return;
  }

  await Transaction.collection.createIndex(ADMIN_USAGE_TRANSACTION_INDEX_KEYS, {
    name: ADMIN_USAGE_TRANSACTION_INDEX_NAME,
  });
  logger.info('[Admin Usage] Created user activity index');
};

module.exports = {
  ADMIN_USAGE_TRANSACTION_INDEX_KEYS,
  ADMIN_USAGE_TRANSACTION_INDEX_NAME,
  ensureAdminUsageTransactionIndex,
};
