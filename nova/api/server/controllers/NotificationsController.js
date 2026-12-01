const { logger } = require('@librechat/data-schemas');
const NotificationModel = require('~/models/Notification');

const VALID_TYPES = new Set(['general', 'release_note']);

const parseLimit = (value, fallback) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.floor(parsed);
};

const parseType = (value) => {
  if (typeof value !== 'string') {
    return undefined;
  }

  const normalized = value.trim();
  if (!normalized) {
    return undefined;
  }

  return VALID_TYPES.has(normalized) ? normalized : null;
};

const getNotifications = async (req, res) => {
  try {
    const type = parseType(req.query?.type);
    if (type === null) {
      return res.status(400).json({ message: 'Invalid notification type' });
    }

    const result = await NotificationModel.listPublishedNotifications({
      userId: req.user?._id ?? req.user?.id,
      limit: parseLimit(req.query?.limit, 20),
      cursor: typeof req.query?.cursor === 'string' ? req.query.cursor : undefined,
      type: type ?? undefined,
    });

    return res.status(200).json(result);
  } catch (error) {
    logger.error('[NotificationsController.getNotifications] Error:', error);
    return res.status(500).json({ message: 'Error fetching notifications' });
  }
};

const getUnreadCount = async (req, res) => {
  try {
    const count = await NotificationModel.countUnreadNotifications(req.user?._id ?? req.user?.id);
    return res.status(200).json({ count });
  } catch (error) {
    logger.error('[NotificationsController.getUnreadCount] Error:', error);
    return res.status(500).json({ message: 'Error fetching unread notification count' });
  }
};

const markRead = async (req, res) => {
  try {
    const result = await NotificationModel.markNotificationRead({
      notificationId: req.params?.notificationId,
      userId: req.user?._id ?? req.user?.id,
    });

    if (!result) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    return res.status(200).json(result);
  } catch (error) {
    logger.error('[NotificationsController.markRead] Error:', error);
    return res.status(500).json({ message: 'Error marking notification as read' });
  }
};

const markAllRead = async (req, res) => {
  try {
    const result = await NotificationModel.markAllNotificationsRead(req.user?._id ?? req.user?.id);
    return res.status(200).json(result);
  } catch (error) {
    logger.error('[NotificationsController.markAllRead] Error:', error);
    return res.status(500).json({ message: 'Error marking all notifications as read' });
  }
};

module.exports = {
  getNotifications,
  getUnreadCount,
  markAllRead,
  markRead,
};
