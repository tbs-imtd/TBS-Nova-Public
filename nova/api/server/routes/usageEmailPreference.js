const express = require('express');
const rateLimit = require('express-rate-limit');
const {
  getUsageEmailPreference,
  setUsageEmailPreference,
  unsubscribeUsageEmails,
  limiterCache,
} = require('@librechat/api');
const {
  usageEmailPreferenceSchema,
  usageEmailUnsubscribeSchema,
} = require('librechat-data-provider');
const { logger } = require('@librechat/data-schemas');
const { User, UsageEmailUnsubscribe } = require('~/db/models');
const requireJwtAuth = require('~/server/middleware/requireJwtAuth');
const { trackAuditEvent } = require('~/server/services/AuditService');
const removePorts = require('~/server/utils/removePorts');

const router = express.Router();
const models = { User, UsageEmailUnsubscribe };
const handle = (fn) => async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    await fn(req, res);
  } catch {
    logger.error('[UsageEmailPreference] Request failed');
    res.status(503).json({ code: 'USAGE_EMAIL_UNAVAILABLE' });
  }
};
const identity = (req) => ({ userId: req.user.id, tenantId: req.user.tenantId ?? null });
router.get(
  '/',
  requireJwtAuth,
  handle(async (req, res) => {
    const preference = await getUsageEmailPreference(User, identity(req));
    if (!preference) return res.status(404).json({ code: 'USER_NOT_FOUND' });
    res.json(preference);
  }),
);
router.patch(
  '/',
  requireJwtAuth,
  handle(async (req, res) => {
    const parsed = usageEmailPreferenceSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ code: 'INVALID_USAGE_EMAIL_PREFERENCE' });
    const preference = await setUsageEmailPreference(User, identity(req), parsed.data.enabled);
    if (!preference) return res.status(404).json({ code: 'USER_NOT_FOUND' });
    try {
      await trackAuditEvent(req, {
        eventName: 'audit.user.usage_email_preference_updated',
        category: 'settings',
        outcome: 'success',
        metadata: { enabled: preference.enabled },
      });
    } catch {
      logger.error('[UsageEmailPreference] Audit failed');
    }
    res.json(preference);
  }),
);
router.post(
  '/unsubscribe',
  rateLimit({
    windowMs: 5 * 60 * 1000,
    max: 30,
    keyGenerator: removePorts,
    store: limiterCache('usage_email_unsubscribe'),
    handler: (_req, res) => res.status(429).json({ code: 'USAGE_EMAIL_RATE_LIMITED' }),
  }),
  handle(async (req, res) => {
    const parsed = usageEmailUnsubscribeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ code: 'INVALID_USAGE_EMAIL_LINK' });
    const updated = await unsubscribeUsageEmails(models, parsed.data.token);
    if (!updated) return res.status(400).json({ code: 'INVALID_USAGE_EMAIL_LINK' });
    // Anonymous capability requests must never log their body, token, or recipient identity.
    try {
      await trackAuditEvent(req, {
        eventName: 'audit.user.usage_email_unsubscribed',
        category: 'settings',
        outcome: 'success',
        metadata: { enabled: false, source: 'email_link' },
      });
    } catch {
      logger.error('[UsageEmailPreference] Audit failed');
    }
    res.json({ enabled: false });
  }),
);
module.exports = router;
