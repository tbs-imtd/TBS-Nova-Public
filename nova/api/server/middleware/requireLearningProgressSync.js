const { isEnabled } = require('@librechat/api');

const requireLearningProgressSync = (_req, res, next) => {
  if (!isEnabled(process.env.LEARNING_PROGRESS_SYNC)) {
    return res.status(503).json({
      message: 'Learning progress synchronization is disabled',
      code: 'LEARNING_PROGRESS_SYNC_DISABLED',
    });
  }
  next();
};

module.exports = requireLearningProgressSync;
