const express = require('express');
const { createOnboardingTourHandlers } = require('@librechat/api');
const { clientSettingsAuditRequestSchema } = require('@librechat/data-schemas');
const {
  updateFavoritesController,
  getFavoritesController,
} = require('~/server/controllers/FavoritesController');
const { updateUserPreferencesController } = require('~/server/controllers/UserController');
const { trackAuditEvent } = require('~/server/services/AuditService');
const { getAppConfig } = require('~/server/services/Config/app');
const {
  getSkillStatesController,
  updateSkillStatesController,
} = require('~/server/controllers/SkillStatesController');
const { requireJwtAuth } = require('~/server/middleware');
const { getOnboardingTourReceipts, acknowledgeOnboardingTour } = require('~/models');

const router = express.Router();
const onboardingTourHandlers = createOnboardingTourHandlers({
  getAppConfig,
  getOnboardingTourReceipts,
  acknowledgeOnboardingTour,
});

router.get('/favorites', requireJwtAuth, getFavoritesController);
router.post('/favorites', requireJwtAuth, updateFavoritesController);
router.patch('/preferences', requireJwtAuth, updateUserPreferencesController);
router.get('/onboarding-tours', requireJwtAuth, onboardingTourHandlers.getState);
router.put('/onboarding-tours/receipt', requireJwtAuth, onboardingTourHandlers.acknowledge);
router.get('/onboarding-tour', requireJwtAuth, onboardingTourHandlers.getState);
router.put('/onboarding-tour/receipt', requireJwtAuth, onboardingTourHandlers.acknowledge);
router.post('/audit', requireJwtAuth, async (req, res) => {
  const parsed = clientSettingsAuditRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      message: 'Invalid settings audit payload',
      errors: parsed.error.flatten(),
    });
  }

  const { settingKey, oldValue, newValue, settingsView, source } = parsed.data;

  await trackAuditEvent(req, {
    eventName: 'audit.user.settings_updated',
    category: 'settings',
    outcome: 'success',
    metadata: {
      settingKey,
      oldValue,
      newValue,
      settingsView,
      source,
    },
  });

  return res.status(204).send();
});
router.get('/skills/active', requireJwtAuth, getSkillStatesController);
router.post('/skills/active', requireJwtAuth, updateSkillStatesController);

module.exports = router;
