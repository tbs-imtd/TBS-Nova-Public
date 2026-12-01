const { DEFAULT_MAX_USAGE_RESETS_PER_MONTH } = require('librechat-data-provider');
const { getMonthlyUsageSummary } = require('~/models/MonthlyUsage');
const {
  getUsageLimitAdjustmentConfig,
} = require('~/server/services/UsageLimitAdjustmentConfigService');

function toBalanceResponse(summary) {
  const usageResetCount = summary.selfServiceResetCount ?? 0;
  const usageResetLimit = summary.usageResetLimit ?? DEFAULT_MAX_USAGE_RESETS_PER_MONTH;
  return {
    usage: summary.usage,
    quota: summary.quota,
    remaining: summary.remaining,
    usagePercentage: summary.usagePercentage,
    usageResetCount,
    usageResetLimit,
    canResetUsage: usageResetCount < usageResetLimit,
    isUnlimited: summary.quota == null,
    source: summary.source,
    policyVersion: summary.policyVersion,
    currency: summary.currency,
    enforcementMode: summary.enforcementMode,
    envelopeScope: summary.envelopeScope,
  };
}

async function balanceController(req, res) {
  const [summary, config] = await Promise.all([
    getMonthlyUsageSummary({ userId: req.user.id, req }),
    getUsageLimitAdjustmentConfig(),
  ]);

  res.status(200).json(
    toBalanceResponse({
      ...summary,
      usageResetLimit: config.maxUsageResetsPerMonth,
    }),
  );
}

module.exports = balanceController;
module.exports.toBalanceResponse = toBalanceResponse;
