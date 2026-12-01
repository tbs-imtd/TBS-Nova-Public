const rateLimit = require('express-rate-limit');
const { limiterCache } = require('@librechat/api');

const { LEARNING_EVENT_MAX = 120, LEARNING_EVENT_WINDOW = 1 } = process.env;

const windowMs = (Number.parseInt(LEARNING_EVENT_WINDOW, 10) || 1) * 60 * 1000;
const max = Number.parseInt(LEARNING_EVENT_MAX, 10) || 120;

const learningEventLimiter = rateLimit({
  windowMs,
  max,
  handler: (_req, res) => {
    res.status(429).json({ message: 'Too many learning event requests. Try again later' });
  },
  keyGenerator: (req) => req.user?.id,
  store: limiterCache('learning_event_limiter'),
});

module.exports = { learningEventLimiter };
