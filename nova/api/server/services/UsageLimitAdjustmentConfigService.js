const { DEFAULT_MAX_USAGE_RESETS_PER_MONTH } = require('librechat-data-provider');
const UsageLimitAdjustmentConfig = require('~/models/UsageLimitAdjustmentConfig');

const formatConfig = (doc) => ({
  maxUsageResetsPerMonth: doc?.maxUsageResetsPerMonth ?? DEFAULT_MAX_USAGE_RESETS_PER_MONTH,
  updatedAt: doc?.updatedAt?.toISOString?.() ?? null,
  updatedBy: doc?.updatedBy ? String(doc.updatedBy) : null,
});

const getUsageLimitAdjustmentConfig = async () => {
  const doc = await UsageLimitAdjustmentConfig.findOne({ singletonKey: 'default' }).lean();
  return formatConfig(doc);
};

const upsertUsageLimitAdjustmentConfig = async ({ maxUsageResetsPerMonth, updatedBy }) => {
  const updated = await UsageLimitAdjustmentConfig.findOneAndUpdate(
    { singletonKey: 'default' },
    {
      $set: { maxUsageResetsPerMonth, updatedBy },
      $setOnInsert: { singletonKey: 'default' },
    },
    { new: true, upsert: true, runValidators: true },
  ).lean();

  return formatConfig(updated);
};

module.exports = {
  getUsageLimitAdjustmentConfig,
  upsertUsageLimitAdjustmentConfig,
};
