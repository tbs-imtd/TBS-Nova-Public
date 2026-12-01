const { logger } = require('@librechat/data-schemas');
const { MonthlyUsage } = require('~/db/models');

const FINOPS_MONTHLY_USAGE_INDEX_NAME = 'finops_month_user';
const FINOPS_MONTHLY_USAGE_INDEX_KEYS = Object.freeze({ month: 1, user: 1 });

const isMissingCollectionError = (error) =>
  error?.code === 26 || error?.codeName === 'NamespaceNotFound';

const isMatchingIndex = (index) => {
  const key = index.key ?? {};
  return key.month === 1 && key.user === 1 && Object.keys(key).length === 2;
};

const ensureFinOpsMonthlyUsageIndex = async () => {
  let indexes;
  try {
    indexes = await MonthlyUsage.collection.indexes();
  } catch (error) {
    if (!isMissingCollectionError(error)) {
      throw error;
    }
    indexes = [];
  }

  if (indexes.some(isMatchingIndex)) {
    logger.info('[FinOps] Monthly usage month-leading index is present');
    return;
  }

  await MonthlyUsage.collection.createIndex(FINOPS_MONTHLY_USAGE_INDEX_KEYS, {
    name: FINOPS_MONTHLY_USAGE_INDEX_NAME,
  });
  logger.info('[FinOps] Created monthly usage month-leading index');
};

module.exports = {
  FINOPS_MONTHLY_USAGE_INDEX_KEYS,
  FINOPS_MONTHLY_USAGE_INDEX_NAME,
  ensureFinOpsMonthlyUsageIndex,
};
