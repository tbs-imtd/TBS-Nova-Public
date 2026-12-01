const { logger } = require('@librechat/data-schemas');
const {
  ensureMonthlyUsageRecord,
  getUsagePeriodStart,
  getMonthlyUsageBreakdown,
} = require('~/models/MonthlyUsage');

async function usageBreakdownController(req, res) {
  try {
    const { record } = await ensureMonthlyUsageRecord(req.user.id);
    const breakdown = await getMonthlyUsageBreakdown({
      userId: req.user.id,
      periodStart: getUsagePeriodStart(record),
      currentUsage: record?.usage ?? 0,
    });
    return res.status(200).json(breakdown);
  } catch (error) {
    logger.error('[UsageBreakdown] Failed to build user usage breakdown', {
      userId: req.user.id,
      error,
    });
    return res.status(500).json({ code: 'usage_breakdown_failed' });
  }
}

module.exports = usageBreakdownController;
