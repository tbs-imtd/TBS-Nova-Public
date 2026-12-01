const { cleanupNotificationMediaGarbage } = require('@librechat/api');
const { Notification } = require('~/db/models');
const { Types } = require('mongoose');
const {
  notificationMediaListSchema,
  isNotificationMediaPublishable,
  isNotificationMediaDraftValid,
} = require('librechat-data-provider');
const { logger } = require('@librechat/data-schemas');
const NotificationModel = require('~/models/Notification');

const mediaError = (res) =>
  res.status(400).json({
    error_code: 'INVALID_NOTIFICATION_MEDIA',
    message:
      'Provide valid media and complete English/French descriptions, captions and text alternatives.',
    messageFr:
      'Fournissez des médias valides et des descriptions, sous-titres et équivalents textuels complets en français et en anglais.',
  });
const parseMedia = (body) => {
  if (body?.autoShow !== undefined && typeof body.autoShow !== 'boolean') {
    return null;
  }
  const parsed = notificationMediaListSchema.safeParse(body?.media ?? []);
  return parsed.success ? parsed.data : null;
};

const VALID_STATUSES = new Set(['draft', 'published', 'archived']);
const VALID_TYPES = new Set(['general', 'release_note']);
const NOTIFICATION_SOURCE_ADMIN = 'admin';
const NOTIFICATION_DELIVERY_BROADCAST = 'broadcast';

const normalizeText = (value) => (typeof value === 'string' ? value.trim() : '');

const parseLimit = (value, fallback) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.floor(parsed);
};

const parseExpiresAt = (value, { allowUndefined = false } = {}) => {
  if (value === undefined) {
    return allowUndefined ? { provided: false } : { provided: true, value: null };
  }

  if (value === null || value === '') {
    return { provided: true, value: null };
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return { provided: true, error: 'expiresAt must be a valid date' };
  }

  return { provided: true, value: parsed };
};

const parseScheduledFor = (value, { allowUndefined = false } = {}) => {
  if (value === undefined) {
    return allowUndefined ? { provided: false } : { provided: true, value: null };
  }

  if (value === null || value === '') {
    return { provided: true, value: null };
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return { provided: true, error: 'scheduledFor must be a valid date' };
  }

  return { provided: true, value: parsed };
};

const parseNotificationType = (value, { allowUndefined = false } = {}) => {
  if (value === undefined) {
    return allowUndefined ? { provided: false } : { provided: true, value: 'general' };
  }

  const normalized = normalizeText(value);
  if (!VALID_TYPES.has(normalized)) {
    return { provided: true, error: 'Invalid notification type' };
  }

  return { provided: true, value: normalized };
};

const parseVersion = (value, { allowUndefined = false } = {}) => {
  if (value === undefined) {
    return allowUndefined ? { provided: false } : { provided: true, value: null };
  }

  if (value === null) {
    return { provided: true, value: null };
  }

  if (typeof value !== 'string') {
    return { provided: true, error: 'version must be a string' };
  }

  return { provided: true, value: normalizeText(value) || null };
};

const getActorId = (req) => {
  const rawId = req.user?._id ?? req.user?.id ?? null;
  if (!rawId) {
    return null;
  }
  if (rawId instanceof Types.ObjectId) {
    return rawId;
  }
  if (!Types.ObjectId.isValid(rawId)) {
    return null;
  }
  return new Types.ObjectId(rawId);
};

const hasPublishContent = (notification) =>
  [notification?.titleEn, notification?.titleFr, notification?.bodyEn, notification?.bodyFr].every(
    (value) => normalizeText(value).length > 0,
  );
const hasReleaseVersion = (notification) => normalizeText(notification?.version).length > 0;

const getAdminNotifications = async (req, res) => {
  try {
    const status = typeof req.query?.status === 'string' ? req.query.status.trim() : '';
    if (status && !VALID_STATUSES.has(status)) {
      return res.status(400).json({ message: 'Invalid notification status' });
    }

    const type = parseNotificationType(req.query?.type, { allowUndefined: true });
    if (type.error) {
      return res.status(400).json({ message: type.error });
    }

    const result = await NotificationModel.listAdminNotifications({
      status: status || undefined,
      search: typeof req.query?.search === 'string' ? req.query.search : undefined,
      limit: parseLimit(req.query?.limit, 25),
      cursor: typeof req.query?.cursor === 'string' ? req.query.cursor : undefined,
      type: type.value,
    });

    return res.status(200).json(result);
  } catch (error) {
    logger.error('[NotificationAdminController.getAdminNotifications] Error:', error);
    return res.status(500).json({ message: 'Error fetching notifications' });
  }
};

const createAdminNotification = async (req, res) => {
  try {
    const expiresAt = parseExpiresAt(req.body?.expiresAt);
    const scheduledFor = parseScheduledFor(req.body?.scheduledFor);
    const type = parseNotificationType(req.body?.type);
    const version = parseVersion(req.body?.version);
    if (expiresAt.error) {
      return res.status(400).json({ message: expiresAt.error });
    }
    if (scheduledFor.error) {
      return res.status(400).json({ message: scheduledFor.error });
    }
    if (type.error) {
      return res.status(400).json({ message: type.error });
    }
    if (version.error) {
      return res.status(400).json({ message: version.error });
    }

    const media = parseMedia(req.body);
    if (!media || media.length || (req.body?.autoShow === true && type.value !== 'release_note')) {
      return mediaError(res);
    }
    if (
      !isNotificationMediaDraftValid({
        bodyEn: normalizeText(req.body?.bodyEn),
        bodyFr: normalizeText(req.body?.bodyFr),
        media,
      })
    ) {
      return mediaError(res);
    }
    const actorId = getActorId(req);
    const created = await NotificationModel.createNotification({
      status: 'draft',
      autoShow: req.body?.autoShow === true,
      media,
      type: type.value,
      source: NOTIFICATION_SOURCE_ADMIN,
      delivery: NOTIFICATION_DELIVERY_BROADCAST,
      version: type.value === 'release_note' ? version.value : null,
      titleEn: normalizeText(req.body?.titleEn),
      titleFr: normalizeText(req.body?.titleFr),
      bodyEn: normalizeText(req.body?.bodyEn),
      bodyFr: normalizeText(req.body?.bodyFr),
      publishedAt: null,
      scheduledFor: scheduledFor.value ?? null,
      expiresAt: expiresAt.value ?? null,
      createdBy: actorId,
      updatedBy: actorId,
    });

    return res.status(201).json(created);
  } catch (error) {
    logger.error('[NotificationAdminController.createAdminNotification] Error:', error);
    return res.status(500).json({ message: 'Error creating notification' });
  }
};

const updateAdminNotification = async (req, res) => {
  try {
    const expiresAt = parseExpiresAt(req.body?.expiresAt, { allowUndefined: true });
    const scheduledFor = parseScheduledFor(req.body?.scheduledFor, { allowUndefined: true });
    const type = parseNotificationType(req.body?.type, { allowUndefined: true });
    const version = parseVersion(req.body?.version, { allowUndefined: true });
    if (expiresAt.error) {
      return res.status(400).json({ message: expiresAt.error });
    }
    if (scheduledFor.error) {
      return res.status(400).json({ message: scheduledFor.error });
    }
    if (type.error) {
      return res.status(400).json({ message: type.error });
    }
    if (version.error) {
      return res.status(400).json({ message: version.error });
    }

    const media = parseMedia(req.body);
    if (!media) {
      return mediaError(res);
    }
    const update = {};
    if (req.body?.media !== undefined) {
      update.media = media;
    }
    if (req.body?.autoShow !== undefined) {
      update.autoShow = req.body.autoShow;
    }
    if (type.provided) {
      update.type = type.value;
      if (type.value === 'general') {
        update.version = null;
      }
    }
    if (type.value === 'release_note' && version.provided) {
      update.version = version.value;
    }
    if (!type.provided && version.provided) {
      update.version = version.value;
    }
    if (Object.prototype.hasOwnProperty.call(req.body ?? {}, 'titleEn')) {
      update.titleEn = normalizeText(req.body?.titleEn);
    }
    if (Object.prototype.hasOwnProperty.call(req.body ?? {}, 'titleFr')) {
      update.titleFr = normalizeText(req.body?.titleFr);
    }
    if (Object.prototype.hasOwnProperty.call(req.body ?? {}, 'bodyEn')) {
      update.bodyEn = normalizeText(req.body?.bodyEn);
    }
    if (Object.prototype.hasOwnProperty.call(req.body ?? {}, 'bodyFr')) {
      update.bodyFr = normalizeText(req.body?.bodyFr);
    }
    if (expiresAt.provided) {
      update.expiresAt = expiresAt.value ?? null;
    }
    if (scheduledFor.provided) {
      update.scheduledFor = scheduledFor.value ?? null;
    }

    if (Object.keys(update).length === 0) {
      return res.status(400).json({ message: 'No fields provided for update' });
    }

    update.updatedBy = getActorId(req);
    const existing = await NotificationModel.findAdminNotificationById(req.params?.notificationId);
    if (!existing) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    const candidate = { ...existing, ...update };
    const files = new Map((existing.mediaFiles ?? []).map((file) => [file.id, file]));
    if (
      !isNotificationMediaDraftValid(candidate) ||
      (candidate.type !== 'release_note' && (candidate.autoShow || candidate.media?.length)) ||
      (candidate.media ?? []).some((item) =>
        [item.en, item.fr].some((variant) => variant?.fileId && !files.has(variant.fileId)),
      ) ||
      (candidate.status === 'published' && !isNotificationMediaPublishable(candidate))
    ) {
      return mediaError(res);
    }
    if (candidate.status === 'published') {
      update.publishedMediaFileIds = [
        ...new Set([
          ...(existing.publishedMediaFileIds ?? []),
          ...(candidate.media ?? []).flatMap((item) =>
            [item.en?.fileId, item.fr?.fileId].filter(Boolean),
          ),
        ]),
      ];
    }
    const updated = await NotificationModel.updateNotification(
      req.params?.notificationId,
      update,
      existing.updatedAt,
    );

    if (!updated) {
      return res.status(409).json({
        error_code: 'NOTIFICATION_CONFLICT',
        message: 'The notification changed. Reload it and try again.',
        messageFr: 'La notification a changé. Rechargez-la et réessayez.',
      });
    }
    await cleanupNotificationMediaGarbage(
      existing._id.toString(),
      existing.mediaGarbage ?? [],
      async (ids) => {
        await Notification.updateOne(
          { _id: existing._id },
          { $pull: { mediaGarbage: { $in: ids } } },
        );
      },
    );
    return res.status(200).json(updated);
  } catch (error) {
    logger.error('[NotificationAdminController.updateAdminNotification] Error:', error);
    return res.status(500).json({ message: 'Error updating notification' });
  }
};

const publishAdminNotification = async (req, res) => {
  try {
    const existing = await NotificationModel.findAdminNotificationById(req.params?.notificationId);
    if (!existing) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    if (existing.status === 'archived') {
      return res.status(400).json({ message: 'Archived notifications cannot be published' });
    }

    if (
      (existing.type !== 'release_note' && (existing.autoShow || existing.media?.length)) ||
      !isNotificationMediaPublishable(existing)
    ) {
      return mediaError(res);
    }

    if (!hasPublishContent(existing)) {
      return res.status(400).json({
        message: 'English and French titles and bodies are required before publishing',
      });
    }

    if (existing.type === 'release_note' && !hasReleaseVersion(existing)) {
      return res.status(400).json({ message: 'Release notes require a version before publishing' });
    }

    if (existing.expiresAt != null && new Date(existing.expiresAt) <= new Date()) {
      return res.status(400).json({ message: 'expiresAt must be in the future when publishing' });
    }

    const updated = await NotificationModel.updateNotification(
      req.params?.notificationId,
      {
        status: 'published',
        media: existing.media ?? [],
        publishedMediaFileIds: [
          ...new Set([
            ...(existing.publishedMediaFileIds ?? []),
            ...(existing.media ?? []).flatMap((item) =>
              [item.en?.fileId, item.fr?.fileId].filter(Boolean),
            ),
          ]),
        ],
        publishedAt: existing.publishedAt ?? new Date(),
        updatedBy: getActorId(req),
      },
      existing.updatedAt,
    );

    if (!updated) {
      return res.status(409).json({
        error_code: 'NOTIFICATION_CONFLICT',
        message: 'The notification changed. Reload it and try again.',
        messageFr: 'La notification a changé. Rechargez-la et réessayez.',
      });
    }

    return res.status(200).json({ notification: updated });
  } catch (error) {
    logger.error('[NotificationAdminController.publishAdminNotification] Error:', error);
    return res.status(500).json({ message: 'Error publishing notification' });
  }
};

const archiveAdminNotification = async (req, res) => {
  try {
    const existing = await NotificationModel.findAdminNotificationById(req.params?.notificationId);
    if (!existing) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    const updated = await NotificationModel.updateNotification(req.params?.notificationId, {
      status: 'archived',
      updatedBy: getActorId(req),
    });

    return res.status(200).json({ notification: updated });
  } catch (error) {
    logger.error('[NotificationAdminController.archiveAdminNotification] Error:', error);
    return res.status(500).json({ message: 'Error archiving notification' });
  }
};

module.exports = {
  archiveAdminNotification,
  createAdminNotification,
  getAdminNotifications,
  publishAdminNotification,
  updateAdminNotification,
};
