const express = require('express');
const {
  requireJwtAuth,
  checkAdmin,
  createNotificationMediaLimiter,
  createNotificationMediaAttemptLimiter,
} = require('~/server/middleware');
const NotificationAdminController = require('~/server/controllers/NotificationAdminController');

const {
  createNotificationMediaUploadHandler,
  createNotificationMediaDeleteHandler,
} = require('@librechat/api');
const NotificationModel = require('~/models/Notification');
const { Notification } = require('~/db/models');
const { trackFileEvent } = require('~/server/services/AuditService');

const router = express.Router();

router.use('/:notificationId/media', createNotificationMediaAttemptLimiter());
router.use(requireJwtAuth);
router.use('/:notificationId/media', createNotificationMediaLimiter());
router.use(checkAdmin);

router.delete(
  '/:notificationId/media/:fileId',
  createNotificationMediaDeleteHandler({
    remove: async (id, fileId) => {
      const record = await Notification.findOneAndUpdate(
        {
          _id: id,
          $or: [
            {
              status: 'draft',
              publishedAt: null,
              'mediaFiles.id': fileId,
              $nor: [{ 'media.en.fileId': fileId }, { 'media.fr.fileId': fileId }],
            },
            { mediaGarbage: fileId },
          ],
        },
        { $pull: { mediaFiles: { id: fileId } }, $addToSet: { mediaGarbage: fileId } },
      );
      return record != null;
    },
    finish: async (id, fileId) => {
      await Notification.updateOne({ _id: id }, { $pull: { mediaGarbage: fileId } });
    },
  }),
);

router.post(
  '/:notificationId/media',
  createNotificationMediaUploadHandler({
    load: async (id) => {
      const record = await NotificationModel.findAdminNotificationById(id);
      return record && (record.mediaGarbage?.length ?? 0) < 20
        ? NotificationModel.formatNotification(record)
        : null;
    },
    orphan: async (id, fileId) => {
      const result = await Notification.updateOne(
        { _id: id, 'mediaFiles.id': { $ne: fileId }, publishedMediaFileIds: { $ne: fileId } },
        { $addToSet: { mediaGarbage: fileId } },
      );
      return result.matchedCount === 1;
    },
    audit: (req, outcome, file) =>
      trackFileEvent(req, {
        eventName: outcome === 'success' ? 'audit.file.uploaded' : 'audit.file.rejected',
        outcome,
        fileId: file?.id,
        bytes: file?.bytes,
        type: file?.mimeType,
        contextSurface: 'release_notification',
      }),
    add: async (id, file) => {
      const result = await Notification.updateOne(
        {
          _id: id,
          type: 'release_note',
          status: { $ne: 'archived' },
          mediaGarbage: { $ne: file.id },
          $expr: { $lt: [{ $size: { $ifNull: ['$mediaFiles', []] } }, 20] },
        },
        { $push: { mediaFiles: file } },
      );
      return result.modifiedCount === 1;
    },
  }),
);

router.get('/', NotificationAdminController.getAdminNotifications);
router.post('/', NotificationAdminController.createAdminNotification);
router.put('/:notificationId', NotificationAdminController.updateAdminNotification);
router.post('/:notificationId/publish', NotificationAdminController.publishAdminNotification);
router.post('/:notificationId/archive', NotificationAdminController.archiveAdminNotification);

module.exports = router;
