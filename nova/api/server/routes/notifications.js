const express = require('express');
const {
  checkAdmin,
  requireJwtAuth,
  createNotificationMediaLimiter,
  createNotificationMediaAttemptLimiter,
} = require('~/server/middleware');
const NotificationsController = require('~/server/controllers/NotificationsController');

const {
  createNotificationMediaRouter,
  createAutomaticReleaseService,
  createAutomaticReleaseRouter,
} = require('@librechat/api');
const NotificationModel = require('~/models/Notification');
const { Notification, NotificationReleaseState } = require('~/db/models');

const router = express.Router();
router.use(
  '/media',
  createNotificationMediaRouter({
    authenticate: requireJwtAuth,
    attemptLimit: createNotificationMediaAttemptLimiter(),
    rateLimit: createNotificationMediaLimiter(),
    checkAdmin,
    loadUser: (id) => require('~/models').getUserById(id, '-password -totpSecret -backupCodes'),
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
router.get('/capabilities', (_req, res) => res.json({ version: 1, media: true, automatic: true }));
router.use(
  '/automatic',
  createAutomaticReleaseRouter(
    createAutomaticReleaseService({
      states: NotificationReleaseState,
      latest: async (userId) => {
        const records = await NotificationModel.listPublishedNotifications({
          userId,
          type: 'release_note',
          limit: 1,
          autoShow: true,
        });
        return records.notifications[0] ?? null;
      },
      visible: async (userId, id) => {
        const record = await Notification.findOne({
          $and: [
            { _id: id },
            NotificationModel.buildVisibleFilter(),
            NotificationModel.buildPublishedAudienceFilter(
              new (require('mongoose').Types.ObjectId)(userId),
            ),
          ],
        }).lean();
        return record ? NotificationModel.formatNotification(record) : null;
      },
    }),
  ),
);

router.get('/unread-count', NotificationsController.getUnreadCount);
router.get('/', NotificationsController.getNotifications);
router.post('/read-all', NotificationsController.markAllRead);
router.post('/:notificationId/read', NotificationsController.markRead);

module.exports = router;
