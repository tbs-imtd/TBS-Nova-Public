const express = require('express');
const { logger } = require('@librechat/data-schemas');
const {
  adminEmailPreviewRequestSchema,
  adminEmailTestRequestSchema,
  adminEmailSendRequestSchema,
  adminUsageEmailUpdateSchema,
} = require('librechat-data-provider');
const {
  AdminEmailError,
  createAdminEmail,
  listAdminEmails,
  getAdminEmailDetail,
  cancelAdminEmail,
  countAdminEmailRecipients,
  searchAdminEmailUsers,
  getAdminUsageEmailSettings,
  saveAdminUsageEmailSettings,
} = require('@librechat/api');
const {
  AdminEmail,
  User,
  AdminUsageEmailSettings,
  AdminUsageEmailDelivery,
} = require('~/db/models');
const {
  runner,
  renderDocument,
  sendTest,
  isEmailConfigured,
  auditSettled,
} = require('~/server/services/AdminEmailService');
const { trackAuditEvent, ensureCorrelationId } = require('~/server/services/AuditService');
const {
  adminEmailSendLimiter,
  adminEmailTestLimiter,
} = require('~/server/middleware/limiters/adminEmailLimiter');

const router = express.Router();
const handle = (fn) => async (req, res) => {
  try {
    return await fn(req, res);
  } catch (error) {
    if (error instanceof AdminEmailError) {
      return res.status(error.status).json({ code: error.code });
    }
    logger.error('[AdminEmail] Request failed');
    return res.status(503).json({ code: 'ADMIN_EMAIL_UNAVAILABLE' });
  }
};
const parse = (schema, value) => {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new AdminEmailError('INVALID_ADMIN_EMAIL_REQUEST', 400);
  }
  return result.data;
};
const requireConfigured = () => {
  if (!isEmailConfigured()) {
    throw new AdminEmailError('ADMIN_EMAIL_NOT_CONFIGURED', 503);
  }
};
const safeAudit = async (fn) => {
  try {
    await fn();
  } catch {
    logger.error('[AdminEmail] Audit event failed');
  }
};
router.get('/config', (_req, res) => res.json({ configured: isEmailConfigured() }));
const usageEmailModels = { AdminUsageEmailSettings, AdminUsageEmailDelivery };
router.get(
  '/usage-notification',
  handle(async (_req, res) => res.json(await getAdminUsageEmailSettings(usageEmailModels))),
);
router.put(
  '/usage-notification',
  handle(async (req, res) => {
    const { settings } = parse(adminUsageEmailUpdateSchema, req.body);
    const result = await saveAdminUsageEmailSettings(
      usageEmailModels,
      settings,
      req.user._id ?? req.user.id,
    );
    await safeAudit(() =>
      trackAuditEvent(req, {
        eventName: 'audit.admin.usage_email_configured',
        category: 'admin',
        outcome: 'success',
        metadata: {
          enabled: settings.enabled,
          autoResetEnabled: settings.autoResetEnabled,
          thresholdPercent: settings.thresholdPercent,
        },
      }),
    );
    res.json(result);
  }),
);
router.get(
  '/users/search',
  handle(async (req, res) => res.json(await searchAdminEmailUsers(User, req.query))),
);
router.get(
  '/recipients/count',
  handle(async (req, res) => res.json(await countAdminEmailRecipients(User, req.query))),
);
router.get(
  '/',
  handle(async (req, res) => res.json(await listAdminEmails(AdminEmail, req.query))),
);
router.post(
  '/preview',
  handle(async (req, res) => {
    const { content } = parse(adminEmailPreviewRequestSchema, req.body);
    res.json({ html: await renderDocument(content, { preview: true }) });
  }),
);
router.post(
  '/test',
  adminEmailTestLimiter,
  handle(async (req, res) => {
    const { content } = parse(adminEmailTestRequestSchema, req.body);
    requireConfigured();
    if (!req.user.email) {
      throw new AdminEmailError('ADMIN_EMAIL_TEST_NO_ADDRESS', 400);
    }
    try {
      await sendTest(content, req.user);
    } catch {
      logger.warn('[AdminEmail] Test delivery failed');
      throw new AdminEmailError('ADMIN_EMAIL_TEST_FAILED', 502);
    }
    res.json({ sent: true });
  }),
);
router.post(
  '/',
  adminEmailSendLimiter,
  handle(async (req, res) => {
    const input = parse(adminEmailSendRequestSchema, req.body);
    requireConfigured();
    ensureCorrelationId(req);
    const { record, summary } = await createAdminEmail({ AdminEmail, User }, input, {
      userId: req.user._id ?? req.user.id,
      name: req.user.name,
      username: req.user.username,
      role: req.user.role,
      provider: req.user.provider,
      auditCorrelationId: req.auditCorrelationId,
    });
    await safeAudit(() =>
      trackAuditEvent(req, {
        eventName: 'audit.admin.email_queued',
        category: 'admin',
        outcome: 'success',
        metadata: {
          emailId: record._id.toString(),
          audienceType: input.audience.type,
          role: input.audience.type === 'role' ? input.audience.role : undefined,
          accountType:
            input.audience.type === 'accountType' ? input.audience.accountType : undefined,
          selectedUserCount:
            input.audience.type === 'users' ? input.audience.userIds.length : undefined,
          recipientCount: summary.recipientCount,
        },
      }),
    );
    runner.kick();
    res.status(202).json({ email: summary });
  }),
);
router.get(
  '/:emailId',
  handle(async (req, res) =>
    res.json({ email: await getAdminEmailDetail(AdminEmail, req.params.emailId) }),
  ),
);
router.post(
  '/:emailId/cancel',
  handle(async (req, res) => {
    const email = await cancelAdminEmail(AdminEmail, req.params.emailId);
    if (email.status === 'cancelled') {
      await safeAudit(async () => {
        const job = await AdminEmail.findById(email.id).lean();
        if (job) {
          auditSettled(job);
        }
      });
    }
    res.json({ email });
  }),
);
module.exports = router;
