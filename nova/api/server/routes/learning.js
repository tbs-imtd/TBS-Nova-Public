const express = require('express');
const { SystemCapabilities } = require('@librechat/data-schemas');
const LearningController = require('~/server/controllers/LearningController');
const LearningProgressController = require('~/server/controllers/LearningProgressController');
const { learningEventLimiter } = require('~/server/middleware/limiters/learningEventLimiter');
const { learningProgressLimiter } = require('~/server/middleware/limiters/learningProgressLimiter');
const requireLearningProgressSync = require('~/server/middleware/requireLearningProgressSync');
const { requireCapability } = require('~/server/middleware/roles/capabilities');
const { requireJwtAuth } = require('~/server/middleware');

const router = express.Router();
const requireAdminAccess = requireCapability(SystemCapabilities.ACCESS_ADMIN);
const requireUsageRead = requireCapability(SystemCapabilities.READ_USAGE);

router.use(requireJwtAuth);
router.post('/events', learningEventLimiter, LearningController.recordLearningEvent);
router.get('/progress', LearningProgressController.getLearningProgress);
router.put(
  '/progress',
  requireLearningProgressSync,
  learningProgressLimiter,
  LearningProgressController.syncLegacyLearningProgress,
);
router.post(
  '/progress/operations',
  requireLearningProgressSync,
  learningProgressLimiter,
  LearningProgressController.applyLearningProgressOperations,
);
router.post(
  '/progress/reset',
  requireLearningProgressSync,
  learningProgressLimiter,
  LearningProgressController.resetLearningProgress,
);
router.post(
  '/progress/migrate-v1',
  requireLearningProgressSync,
  learningProgressLimiter,
  LearningProgressController.migrateLearningProgressV1,
);
router.get(
  '/summary',
  requireAdminAccess,
  requireUsageRead,
  LearningController.getAdminLearningSummary,
);

module.exports = router;
