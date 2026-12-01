const express = require('express');
const { requireJwtAuth, checkAdmin } = require('~/server/middleware');
const {
  getUsageLimitAdjustmentConfig,
  getUsageLimitAdjustment,
  getUsageLimitAdjustments,
  updateUsageLimitAdjustmentConfig,
} = require('~/server/controllers/UsageLimitAdjustmentAdmin');

const router = express.Router();

router.use(requireJwtAuth, checkAdmin);
router.get('/config', getUsageLimitAdjustmentConfig);
router.put('/config', updateUsageLimitAdjustmentConfig);
router.get('/', getUsageLimitAdjustments);
router.get('/:requestId', getUsageLimitAdjustment);

module.exports = router;
