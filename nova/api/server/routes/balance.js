const express = require('express');
const router = express.Router();
const controller = require('../controllers/Balance');
const usageBreakdownController = require('../controllers/UsageBreakdown');
const usageLimitAdjustmentController = require('../controllers/UsageLimitAdjustment');
const { messageIpLimiter, messageUserLimiter, requireJwtAuth } = require('../middleware/');

router.get('/', requireJwtAuth, messageIpLimiter, messageUserLimiter, controller);
router.get(
  '/usage-breakdown',
  requireJwtAuth,
  messageIpLimiter,
  messageUserLimiter,
  usageBreakdownController,
);
router.post(
  '/limit-increase',
  requireJwtAuth,
  messageIpLimiter,
  messageUserLimiter,
  usageLimitAdjustmentController,
);

module.exports = router;
