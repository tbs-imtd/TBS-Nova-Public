const { logger } = require('@librechat/data-schemas');
const { usageLimitAdjustmentRequestSchema } = require('librechat-data-provider');
const {
  UsageLimitAdjustmentError,
  applyUsageLimitAdjustment,
} = require('~/models/UsageLimitAdjustment');
const { toBalanceResponse } = require('./Balance');

async function usageLimitAdjustmentController(req, res) {
  const parsed = usageLimitAdjustmentRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'invalid_limit_adjustment' });
  }

  try {
    const result = await applyUsageLimitAdjustment({
      userId: req.user.id,
      req,
      ...parsed.data,
    });

    return res.status(200).json({
      accountType: result.accountType,
      balance: toBalanceResponse(result.balance),
    });
  } catch (error) {
    if (error instanceof UsageLimitAdjustmentError) {
      return res.status(error.status).json({ code: error.code });
    }

    logger.error('[UsageLimitAdjustment] Failed to apply self-service adjustment', {
      userId: req.user.id,
      error,
    });
    return res.status(500).json({ code: 'limit_adjustment_failed' });
  }
}

module.exports = usageLimitAdjustmentController;
