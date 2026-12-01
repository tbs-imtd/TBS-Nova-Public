const rateLimit = require('express-rate-limit');
const { limiterCache } = require('@librechat/api');

const sendRateLimitError = (_req, res) => {
  res.status(429).json({
    error_code: 'MEDIA_RATE_LIMITED',
    message: 'Too many media requests. Try again later.',
    messageFr: 'Trop de demandes de médias. Réessayez plus tard.',
  });
};

/** Runs after either bearer or media-cookie authentication, sharing quotas across replicas. */
const createNotificationMediaLimiter = () =>
  rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => req.user.id,
    store: limiterCache('notification_media_limiter'),
    handler: sendRateLimitError,
  });

/** Bound failed/in-flight requests before token verification or user database lookup. */
const createNotificationMediaAttemptLimiter = () =>
  rateLimit({
    windowMs: 60 * 1000,
    limit: 1000,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    store: limiterCache('notification_media_attempt_limiter'),
    handler: sendRateLimitError,
  });

module.exports = { createNotificationMediaLimiter, createNotificationMediaAttemptLimiter };
