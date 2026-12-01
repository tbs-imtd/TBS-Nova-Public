const rateLimit = require('express-rate-limit');
const { limiterCache } = require('@librechat/api');
const positiveInt = (key, fallback, max) => {
  const value = Number(process.env[key]);
  return Number.isInteger(value) && value > 0 ? Math.min(value, max) : fallback;
};
const createLimiter = (key, fallback, prefix) =>
  rateLimit({
    windowMs: positiveInt('ADMIN_EMAIL_SEND_USER_WINDOW', 60, 1440) * 60_000,
    limit: positiveInt(key, fallback, 1000),
    keyGenerator: (req) => (req.user._id ?? req.user.id).toString(),
    store: limiterCache(prefix),
    handler: (_req, res) => res.status(429).json({ code: 'ADMIN_EMAIL_RATE_LIMITED' }),
  });
module.exports = {
  adminEmailSendLimiter: createLimiter('ADMIN_EMAIL_SEND_USER_MAX', 5, 'admin_email_send_limiter'),
  adminEmailTestLimiter: createLimiter('ADMIN_EMAIL_TEST_USER_MAX', 20, 'admin_email_test_limiter'),
};
