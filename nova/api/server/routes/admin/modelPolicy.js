const express = require('express');
const mongoose = require('mongoose');
const {
  createModelPolicyLifecycleHandlers,
  getDeploymentModelCatalogue,
  validateDeploymentModelPolicyDraft,
} = require('@librechat/api');
const { ModelPolicy } = require('~/db/models');
const { requireJwtAuth, checkAdmin } = require('~/server/middleware');
const configMiddleware = require('~/server/middleware/config/app');
const {
  getGuardrailReviewerOptions,
} = require('~/server/controllers/GuardrailReviewerOptionsController');
const { cachePublishedGlobalModelPolicy } = require('~/server/services/ModelPolicyService');

const router = express.Router();
const lifecycle = createModelPolicyLifecycleHandlers({
  mongoose,
  ModelPolicy,
  onPublishedPolicyChanged: cachePublishedGlobalModelPolicy,
});

router.use(requireJwtAuth, checkAdmin, configMiddleware);
router.get('/catalogue', getDeploymentModelCatalogue);
router.get('/guardrail-reviewer-options', getGuardrailReviewerOptions);
router.post('/validate', validateDeploymentModelPolicyDraft);
router.get('/state', lifecycle.getState);
router.put('/draft', lifecycle.saveDraft);
router.delete('/draft', lifecycle.discardDraft);
router.post('/publish', lifecycle.publish);
router.get('/history', lifecycle.getHistory);
router.post('/rollback', lifecycle.rollback);

module.exports = router;
