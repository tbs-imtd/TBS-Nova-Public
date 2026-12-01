const fs = require('fs/promises');
const path = require('path');
const handlebars = require('handlebars');
const { createAdminEmailRunner, renderAdminEmailBodyHtml } = require('@librechat/api');
const { AdminEmail, User } = require('~/db/models');
const { trackAuditEvent } = require('./AuditService');
const { createBulkEmailSender, isEmailConfigured } = require('~/server/utils/bulkEmailSender');
const { getPublicAppUrl, NOVA_LOGO_PATH } = require('~/server/utils/emailAssets');

const readInt = (key, fallback, max, allowZero = false) => {
  const value = Number(process.env[key]);
  return Number.isInteger(value) && value >= (allowZero ? 0 : 1) && process.env[key]?.trim()
    ? Math.min(value, max)
    : fallback;
};
const concurrency = readInt('ADMIN_EMAIL_SEND_CONCURRENCY', 2, 10);
let templatePromise;
let logoPromise;
const renderDocument = async (
  { subject, body },
  { preview = false, unsubscribeUrl = null } = {},
) => {
  templatePromise ??= fs
    .readFile(path.join(__dirname, '../utils/emails/adminMessage.handlebars'), 'utf8')
    .then((source) => handlebars.compile(source))
    .catch((error) => {
      templatePromise = null;
      throw error;
    });
  if (preview) {
    logoPromise ??= fs
      .readFile(NOVA_LOGO_PATH)
      .then((bytes) => `data:image/png;base64,${bytes.toString('base64')}`)
      .catch((error) => {
        logoPromise = null;
        throw error;
      });
  }
  const [template, bodyHtml, logoSrc] = await Promise.all([
    templatePromise,
    renderAdminEmailBodyHtml(body),
    preview ? logoPromise : 'cid:nova-star-white.png',
  ]);
  return template({ subject, bodyHtml, logoSrc, appUrl: getPublicAppUrl(), unsubscribeUrl });
};

const auditSettled = (job) =>
  trackAuditEvent(null, {
    eventName: 'audit.admin.email_settled',
    category: 'admin',
    outcome:
      job.status === 'failed' || job.status === 'completed_with_errors' ? 'failure' : 'success',
    actorId: job.createdBy.toString(),
    actorRole: job.createdByRole,
    authProvider: job.createdByProvider,
    correlationId: job.auditCorrelationId || job._id.toString(),
    route: '/api/admin/email',
    metadata: {
      emailId: job._id.toString(),
      status: job.status,
      recipientCount: job.recipientCount,
      sentCount: job.sentCount,
      failedCount: job.failedCount,
      durationMs: job.startedAt
        ? Math.max(0, new Date(job.completedAt) - new Date(job.startedAt))
        : 0,
    },
  });
const runner = createAdminEmailRunner({
  AdminEmail,
  User,
  renderDocument,
  isEmailConfigured,
  createSender: () => createBulkEmailSender({ maxConnections: concurrency }),
  concurrency,
  batchSize: readInt('ADMIN_EMAIL_BATCH_SIZE', 25, 100),
  maxMessagesPerMinute: readInt('ADMIN_EMAIL_MAX_MESSAGES_PER_MINUTE', 300, 6000, true),
  onJobSettled: auditSettled,
});
const sendTest = async (content, user) => {
  const html = await renderDocument(content);
  const sender = createBulkEmailSender({ maxConnections: 1 });
  try {
    await sender.send({
      to: {
        name: (user.name || user.username || '').replace(/[\r\n"<>]/g, ''),
        address: user.email,
      },
      subject: content.subject,
      html,
      text: content.body,
    });
  } finally {
    await sender.close();
  }
};
module.exports = { runner, renderDocument, sendTest, isEmailConfigured, auditSettled };
