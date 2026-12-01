const createTTSLimiters = require('./ttsLimiters');
const createSTTLimiters = require('./sttLimiters');

const loginLimiter = require('./loginLimiter');
const importLimiters = require('./importLimiters');
const uploadLimiters = require('./uploadLimiters');
const forkLimiters = require('./forkLimiters');
const registerLimiter = require('./registerLimiter');
const toolCallLimiter = require('./toolCallLimiter');
const messageLimiters = require('./messageLimiters');
const promptUsageLimiter = require('./promptUsageLimiter');
const learningEventLimiter = require('./learningEventLimiter');
const learningProgressLimiter = require('./learningProgressLimiter');
const contextProjectionLimiter = require('./contextProjectionLimiter');
const verifyEmailLimiter = require('./verifyEmailLimiter');
const resetPasswordLimiter = require('./resetPasswordLimiter');
const twoFactorTempLimiter = require('./twoFactorTempLimiter');
const {
  createNotificationMediaLimiter,
  createNotificationMediaAttemptLimiter,
} = require('./notificationMediaLimiter');

module.exports = {
  ...uploadLimiters,
  ...importLimiters,
  ...messageLimiters,
  ...forkLimiters,
  ...promptUsageLimiter,
  ...learningEventLimiter,
  ...learningProgressLimiter,
  loginLimiter,
  registerLimiter,
  toolCallLimiter,
  contextProjectionLimiter,
  createTTSLimiters,
  createSTTLimiters,
  verifyEmailLimiter,
  resetPasswordLimiter,
  twoFactorTempLimiter,
  createNotificationMediaLimiter,
  createNotificationMediaAttemptLimiter,
};
