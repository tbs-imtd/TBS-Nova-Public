const { logger } = require('@librechat/data-schemas');
const sendEmail = require('~/server/utils/sendEmail');
const { getPublicAppUrl, buildNovaLogoAttachment } = require('~/server/utils/emailAssets');
const NotificationModel = require('~/models/Notification');

const USAGE_RESET_EMAIL_SUBJECT =
  'Your TBS Nova token usage has been reset / Votre utilisation des crédits SCT Nova a été réinitialisée';

const getGreetingName = (name) => {
  const value = String(name ?? '').trim();
  if (!value || value.includes('@')) {
    return '';
  }

  return value.split(/\s+/)[0];
};

const buildUsageResetNotificationContent = () => ({
  titleEn: 'Your token usage has been reset',
  titleFr: 'Votre utilisation des crédits a été réinitialisée',
  bodyEn: 'We have reset your token usage so you can keep using TBS Nova without interruption.',
  bodyFr:
    'Nous avons réinitialisé votre utilisation des crédits afin que vous puissiez continuer à utiliser SCT Nova sans interruption.',
});

const buildUsageResetEmailPayload = (user) => ({
  name: user.name || user.username || user.email,
  greetingName: getGreetingName(user.name || user.username),
  supportEmail: String(process.env.EMAIL_FROM ?? '').trim(),
  appUrl: getPublicAppUrl(),
});

/**
 * Notifies a user that an admin reset their usage (in-app + email).
 * Failures are logged and do not throw so the reset itself can succeed.
 *
 * @param {object} params
 * @param {object} params.user - Target user lean document
 * @param {object} params.actor - Admin user performing the reset
 */
const notifyUserOfUsageReset = async ({ user, actor }) => {
  if (!user?._id) {
    return;
  }

  const publishedAt = new Date();
  const actorObjectId = actor?._id ?? null;
  const { titleEn, titleFr, bodyEn, bodyFr } = buildUsageResetNotificationContent();

  try {
    await NotificationModel.createNotifications([
      {
        status: 'published',
        type: 'general',
        source: 'admin',
        delivery: 'recipient',
        titleEn,
        titleFr,
        bodyEn,
        bodyFr,
        recipientUserId: user._id,
        eventKey: `usage_reset:${user._id}:${publishedAt.getTime()}`,
        resourceType: 'user',
        resourceId: user._id,
        actorUserId: actorObjectId,
        actionPath: null,
        publishedAt,
        expiresAt: null,
        createdBy: actorObjectId,
        updatedBy: actorObjectId,
      },
    ]);
  } catch (error) {
    logger.error('[notifyUserOfUsageReset] Failed to create in-app notification', error);
  }

  if (!user.email) {
    return;
  }

  try {
    await sendEmail({
      email: user.email,
      subject: USAGE_RESET_EMAIL_SUBJECT,
      payload: buildUsageResetEmailPayload(user),
      template: 'usageReset.handlebars',
      attachments: [buildNovaLogoAttachment()],
      throwError: false,
    });
  } catch (error) {
    logger.error('[notifyUserOfUsageReset] Failed to send email', error);
  }
};

module.exports = {
  USAGE_RESET_EMAIL_SUBJECT,
  getGreetingName,
  getPublicAppUrl,
  buildUsageResetNotificationContent,
  notifyUserOfUsageReset,
};
