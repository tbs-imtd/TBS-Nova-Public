const rateLimit = require('express-rate-limit');
const { limiterCache } = require('@librechat/api');

const { LEARNING_PROGRESS_MAX = 60, LEARNING_PROGRESS_WINDOW = 1 } = process.env;

const windowMs = (Number.parseInt(LEARNING_PROGRESS_WINDOW, 10) || 1) * 60 * 1000;
const max = Number.parseInt(LEARNING_PROGRESS_MAX, 10) || 60;

const learningProgressLimiter = rateLimit({
  windowMs,
  max,
  handler: (_req, res) => {
    res.status(429).json({ message: 'Too many learning progress requests. Try again later' });
  },
  keyGenerator: (req) => req.user?.id,
  store: limiterCache('learning_progress_limiter'),
});

module.exports = { learningProgressLimiter };
