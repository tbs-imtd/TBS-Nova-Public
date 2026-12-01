const { logger } = require('@librechat/data-schemas');
const { Transaction } = require('~/db/models');

const ADMIN_OVERVIEW_TRANSACTION_INDEX_NAME = 'admin_overview_tenant_tokenType_createdAt';
const ADMIN_OVERVIEW_TRANSACTION_INDEX_KEYS = Object.freeze({
  tenantId: 1,
  tokenType: 1,
  createdAt: 1,
});

const isMissingCollectionError = (error) =>
  error?.code === 26 || error?.codeName === 'NamespaceNotFound';

const isMatchingIndex = (index) => {
  const key = index.key ?? {};
  return (
    key.tenantId === 1 &&
    key.tokenType === 1 &&
    key.createdAt === 1 &&
    Object.keys(key).length === 3
  );
};

const ensureAdminOverviewTransactionIndex = async () => {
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
    logger.info('[AdminOverview] Tenant usage index is present');
    return;
  }

  await Transaction.collection.createIndex(ADMIN_OVERVIEW_TRANSACTION_INDEX_KEYS, {
    name: ADMIN_OVERVIEW_TRANSACTION_INDEX_NAME,
  });
  logger.info('[AdminOverview] Created tenant usage index');
};

module.exports = {
  ADMIN_OVERVIEW_TRANSACTION_INDEX_KEYS,
  ADMIN_OVERVIEW_TRANSACTION_INDEX_NAME,
  ensureAdminOverviewTransactionIndex,
};
