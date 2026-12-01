const express = require('express');
const {
  checkAdmin,
  requireJwtAuth,
  createNotificationMediaLimiter,
  createNotificationMediaAttemptLimiter,
} = require('~/server/middleware');
const NotificationsController = require('~/server/controllers/NotificationsController');

const { createNotificationMediaRouter } = require('@librechat/api');
const NotificationModel = require('~/models/Notification');
const { Notification } = require('~/db/models');

const router = express.Router();
router.use(
  '/media',
  createNotificationMediaRouter({
    authenticate: requireJwtAuth,
    attemptLimit: createNotificationMediaAttemptLimiter(),
    rateLimit: createNotificationMediaLimiter(),
    loadUser: (id) => require('~/models').getUserById(id, '-password -totpSecret -backupCodes'),
    checkAdmin,
    load: async (req, id, preview) => {
      const filter = preview
        ? {
            _id: id,
            type: 'release_note',
            $or: [{ source: 'admin' }, { source: null }, { source: { $exists: false } }],
          }
        : {
            $and: [
              { _id: id },
              NotificationModel.buildVisibleFilter(),
              NotificationModel.buildPublishedAudienceFilter(req.user._id),
            ],
          };
      const record = await Notification.findOne(filter).lean();
      return record
        ? {
            ...NotificationModel.formatNotification(record),
            publishedMediaFileIds: record.publishedMediaFileIds ?? [],
          }
        : null;
    },
  }),
);

router.use(requireJwtAuth);

router.get('/unread-count', NotificationsController.getUnreadCount);
router.get('/', NotificationsController.getNotifications);
router.post('/:notificationId/read', NotificationsController.markRead);

module.exports = router;
