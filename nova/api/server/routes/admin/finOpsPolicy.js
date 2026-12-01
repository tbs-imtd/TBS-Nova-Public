const express = require('express');
const mongoose = require('mongoose');
const {
  createFinOpsLimitPressureHandler,
  createFinOpsLimitPressureRosterHandler,
  createFinOpsLimitPressureService,
  createFinOpsPolicyLifecycleHandlers,
  validateFinOpsPolicyDraft,
} = require('@librechat/api');
const { FinOpsPolicy, MonthlyUsage, User } = require('~/db/models');
const { getCurrentMonth, getQuotaForAccountType } = require('~/models/MonthlyUsage');
const { requireJwtAuth, checkAdmin } = require('~/server/middleware');
const { CREDITS_PER_CAD } = require('~/models/currency');

const router = express.Router();
const limitPressure = createFinOpsLimitPressureService({
  FinOpsPolicy,
  MonthlyUsage,
  User,
  creditsPerCad: CREDITS_PER_CAD,
  legacyPlusQuotaCredits: getQuotaForAccountType('Plus'),
  legacyProQuotaCredits: getQuotaForAccountType('Pro'),
  getMonth: getCurrentMonth,
});
const lifecycle = createFinOpsPolicyLifecycleHandlers({
  mongoose,
  FinOpsPolicy,
  onPolicyChanged: limitPressure.invalidateCache,
});

router.use(requireJwtAuth, checkAdmin);
router.get('/limit-pressure', createFinOpsLimitPressureHandler(limitPressure));
router.get('/limit-pressure/users', createFinOpsLimitPressureRosterHandler(limitPressure));
router.post('/validate', validateFinOpsPolicyDraft);
router.get('/state', lifecycle.getState);
router.put('/draft', lifecycle.saveDraft);
router.delete('/draft', lifecycle.discardDraft);
router.post('/publish', lifecycle.publish);
router.get('/history', lifecycle.getHistory);
router.post('/rollback', lifecycle.rollback);

module.exports = router;
