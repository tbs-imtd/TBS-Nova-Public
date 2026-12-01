const { ensureMonthlyUsageRecord } = require('~/models/MonthlyUsage');

async function balanceController(req, res) {
  const { record, quota } = await ensureMonthlyUsageRecord(req.user.id);
  const usage = record?.usage ?? 0;
  const remaining = Math.max(0, quota - usage);
  const usagePercentage = quota > 0 ? (usage / quota) * 100 : 0;

  res.status(200).json({
    usage,
    quota,
    remaining,
    usagePercentage,
  });
}

module.exports = balanceController;
