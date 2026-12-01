const mongoose = require('mongoose');
const { createAdminUsageEmailRunner, issueUsageEmailUnsubscribe } = require('@librechat/api');
const {
  finOpsPolicySettingsSchema,
  usageLimitAdjustmentConfigUpdateSchema,
  DEFAULT_MAX_USAGE_RESETS_PER_MONTH,
} = require('librechat-data-provider');
const {
  User,
  UsageEmailUnsubscribe,
  MonthlyUsage,
  AdminUsageEmailSettings,
  AdminUsageEmailDelivery,
} = require('~/db/models');
const { getPublicAppUrl } = require('~/server/utils/emailAssets');
const { CREDITS_PER_CAD } = require('~/models/currency');
const { getQuotaForAccountType } = require('~/models/MonthlyUsage');
const { createBulkEmailSender } = require('~/server/utils/bulkEmailSender');
const { renderDocument, isEmailConfigured } = require('./AdminEmailService');
const { trackAuditEvent } = require('./AuditService');

// Nova owns this instance-wide policy. Read its validated settings without registering a
// second writable model; never fall back to legacy quotas after an invalid policy read.
const loadPublishedPolicy = async () => {
  const policy = await mongoose.connection
    .collection('finopspolicies')
    .findOne(
      { 'scope.kind': 'global', 'scope.key': 'global', status: 'published' },
      { projection: { settings: 1 } },
    );
  return policy ? finOpsPolicySettingsSchema.parse(policy.settings) : null;
};

// This is the same global configuration read by Nova's self-service reset path.
const loadResetLimit = async () => {
  const config = await mongoose.connection
    .collection('usagelimitadjustmentconfigs')
    .findOne({ singletonKey: 'default' }, { projection: { maxUsageResetsPerMonth: 1 } });
  if (!config) return DEFAULT_MAX_USAGE_RESETS_PER_MONTH;
  return usageLimitAdjustmentConfigUpdateSchema.parse(config).maxUsageResetsPerMonth;
};

const runner = createAdminUsageEmailRunner({
  User,
  MonthlyUsage,
  AdminUsageEmailSettings,
  AdminUsageEmailDelivery,
  loadPublishedPolicy,
  loadResetLimit,
  creditsPerCAD: CREDITS_PER_CAD,
  legacyQuota: getQuotaForAccountType,
  renderDocument,
  createUnsubscribeUrl: (userId, tenantId) =>
    issueUsageEmailUnsubscribe(
      { User, UsageEmailUnsubscribe },
      { userId, tenantId },
      getPublicAppUrl(),
    ),
  isEmailConfigured,
  createSender: () => createBulkEmailSender({ maxConnections: 1 }),
  onDelivery: (delivery, actorId) =>
    trackAuditEvent(null, {
      eventName: 'audit.admin.usage_email_settled',
      category: 'admin',
      outcome:
        delivery.status === 'sent' || delivery.status === 'suppressed' ? 'success' : 'failure',
      actorId: actorId.toString(),
      correlationId: delivery._id.toString(),
      route: '/api/admin/email/usage-notification',
      metadata: {
        deliveryId: delivery._id.toString(),
        status: delivery.status,
        month: delivery.month,
        resetApplied: delivery.resetAt != null,
      },
    }),
});

module.exports = { runner, loadPublishedPolicy, loadResetLimit };
