const { Types } = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const { Notification, NotificationRead } = require('~/db/models');

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;
const NOTIFICATION_TYPE_GENERAL = 'general';
const NOTIFICATION_TYPE_RELEASE_NOTE = 'release_note';
const NOTIFICATION_SOURCE_ADMIN = 'admin';
const NOTIFICATION_DELIVERY_BROADCAST = 'broadcast';
const NOTIFICATION_DELIVERY_RECIPIENT = 'recipient';

const clampLimit = (value, fallback = DEFAULT_LIMIT) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return fallback;
  }
  return Math.min(Math.floor(parsed), MAX_LIMIT);
};

const toObjectId = (value) => {
  if (!value) {
    return null;
  }
  if (value instanceof Types.ObjectId) {
    return value;
  }
  if (!Types.ObjectId.isValid(value)) {
    return null;
  }
  return new Types.ObjectId(value);
};

const encodeCursor = (dateValue, id) =>
  Buffer.from(
    JSON.stringify({
      date: new Date(dateValue).toISOString(),
      _id: id.toString(),
    }),
  ).toString('base64');

const decodeCursor = (cursor) => {
  if (!cursor) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64').toString('utf8'));
    const date = new Date(parsed?.date);
    const id = toObjectId(parsed?._id);
    if (Number.isNaN(date.getTime()) || !id) {
      return null;
    }
    return { date, id };
  } catch (error) {
    logger.warn('[NotificationModel.decodeCursor] Invalid cursor:', error.message);
    return null;
  }
};

const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const formatId = (value) => {
  if (value == null) {
    return null;
  }
  return typeof value === 'string' ? value : value.toString();
};

const formatDate = (value) => {
  if (value == null) {
    return null;
  }
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
};

const formatNotification = (notification, readState) => ({
  id: formatId(notification?._id ?? notification?.id),
  status: notification?.status ?? 'draft',
  type: notification?.type ?? NOTIFICATION_TYPE_GENERAL,
  source: notification?.source ?? NOTIFICATION_SOURCE_ADMIN,
  delivery: notification?.delivery ?? NOTIFICATION_DELIVERY_BROADCAST,
  version: notification?.version ?? null,
  autoShow: notification?.autoShow === true,
  media: notification?.media ?? [],
  mediaFiles: notification?.mediaFiles ?? [],
  titleEn: notification?.titleEn ?? '',
  titleFr: notification?.titleFr ?? '',
  bodyEn: notification?.bodyEn ?? '',
  bodyFr: notification?.bodyFr ?? '',
  recipientUserId: formatId(notification?.recipientUserId),
  eventKey: notification?.eventKey ?? null,
  resourceType: notification?.resourceType ?? null,
  resourceId: formatId(notification?.resourceId),
  actorUserId: formatId(notification?.actorUserId),
  actionPath: notification?.actionPath ?? null,
  publishedAt: formatDate(notification?.publishedAt),
  scheduledFor: formatDate(notification?.scheduledFor),
  expiresAt: formatDate(notification?.expiresAt),
  createdBy: formatId(notification?.createdBy),
  updatedBy: formatId(notification?.updatedBy),
  createdAt: formatDate(notification?.createdAt),
  updatedAt: formatDate(notification?.updatedAt),
  isRead: Boolean(readState?.isRead),
  readAt: formatDate(readState?.readAt),
});

const buildVisibleFilter = (now = new Date()) => ({
  status: 'published',
  publishedAt: { $ne: null, $lte: now },
  $and: [
    { $or: [{ scheduledFor: null }, { scheduledFor: { $lte: now } }] },
    { $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
  ],
});

const buildTypeFilter = (type) => {
  if (!type) {
    return null;
  }

  if (type === NOTIFICATION_TYPE_RELEASE_NOTE) {
    return { type: NOTIFICATION_TYPE_RELEASE_NOTE };
  }

  return {
    $or: [{ type: NOTIFICATION_TYPE_GENERAL }, { type: { $exists: false } }, { type: null }],
  };
};

const buildDescendingCursorCondition = (field, cursor) => {
  const decoded = decodeCursor(cursor);
  if (!decoded) {
    return null;
  }

  return {
    $or: [{ [field]: { $lt: decoded.date } }, { [field]: decoded.date, _id: { $lt: decoded.id } }],
  };
};

const buildBroadcastDeliveryFilter = () => ({
  $or: [
    { delivery: NOTIFICATION_DELIVERY_BROADCAST },
    { delivery: { $exists: false } },
    { delivery: null },
  ],
});

const buildPublishedAudienceFilter = (userObjectId) => {
  const broadcastFilter = buildBroadcastDeliveryFilter();
  if (!userObjectId) {
    return broadcastFilter;
  }

  return {
    $or: [
      {
        delivery: NOTIFICATION_DELIVERY_RECIPIENT,
        recipientUserId: userObjectId,
      },
      broadcastFilter,
    ],
  };
};

const buildUnreadNotificationsPipeline = (userObjectId, now) => [
  {
    $match: {
      $and: [buildVisibleFilter(now), buildPublishedAudienceFilter(userObjectId)],
    },
  },
  {
    $lookup: {
      from: NotificationRead.collection.name,
      let: { notificationId: '$_id' },
      pipeline: [
        {
          $match: {
            $expr: {
              $and: [
                { $eq: ['$notificationId', '$$notificationId'] },
                { $eq: ['$userId', userObjectId] },
              ],
            },
          },
        },
        { $limit: 1 },
      ],
      as: 'readRecords',
    },
  },
  {
    $match: {
      'readRecords.0': { $exists: false },
    },
  },
];

const buildAdminSourceFilter = () => ({
  $or: [{ source: NOTIFICATION_SOURCE_ADMIN }, { source: { $exists: false } }, { source: null }],
});

let releaseIndexPromise;
const ensureReleaseIndex = () => {
  releaseIndexPromise ??= Notification.collection
    .createIndex({
      status: 1,
      type: 1,
      autoShow: 1,
      publishedAt: -1,
      _id: -1,
    })
    .catch((error) => {
      releaseIndexPromise = undefined;
      throw error;
    });
  return releaseIndexPromise;
};

const listPublishedNotifications = async ({ userId, limit, cursor, type, autoShow }) => {
  const userObjectId = toObjectId(userId);
  if (!userObjectId) {
    return { notifications: [], nextCursor: null };
  }

  if (autoShow === true) {
    await ensureReleaseIndex();
  }
  const normalizedLimit = clampLimit(limit, DEFAULT_LIMIT);
  const now = new Date();
  const filters = [buildVisibleFilter(now), buildPublishedAudienceFilter(userObjectId)];
  if (autoShow === true) {
    filters.push({ autoShow: true });
  }
  const typeFilter = buildTypeFilter(type);
  if (typeFilter) {
    filters.push(typeFilter);
  }
  const cursorCondition = buildDescendingCursorCondition('publishedAt', cursor);
  if (cursorCondition) {
    filters.push(cursorCondition);
  }

  const pipeline = [
    { $match: filters.length === 1 ? filters[0] : { $and: filters } },
    { $sort: { publishedAt: -1, _id: -1 } },
    { $limit: normalizedLimit + 1 },
    {
      $lookup: {
        from: NotificationRead.collection.name,
        let: { notificationId: '$_id' },
        pipeline: [
          {
            $match: {
              $expr: {
                $and: [
                  { $eq: ['$notificationId', '$$notificationId'] },
                  { $eq: ['$userId', userObjectId] },
                ],
              },
            },
          },
          { $sort: { readAt: -1, _id: -1 } },
          { $limit: 1 },
        ],
        as: 'readRecords',
      },
    },
  ];

  const results = await Notification.aggregate(pipeline);
  const hasNextPage = results.length > normalizedLimit;
  const notifications = hasNextPage ? results.slice(0, normalizedLimit) : results;
  const lastNotification = notifications[notifications.length - 1];

  return {
    notifications: notifications.map((notification) =>
      formatNotification(notification, {
        isRead: (notification.readRecords?.length ?? 0) > 0,
        readAt: notification.readRecords?.[0]?.readAt ?? null,
      }),
    ),
    nextCursor:
      hasNextPage && lastNotification
        ? encodeCursor(lastNotification.publishedAt, lastNotification._id)
        : null,
  };
};

const countUnreadNotifications = async (userId) => {
  const userObjectId = toObjectId(userId);
  if (!userObjectId) {
    return 0;
  }

  const now = new Date();
  const results = await Notification.aggregate([
    ...buildUnreadNotificationsPipeline(userObjectId, now),
    { $count: 'count' },
  ]);

  return Number(results[0]?.count ?? 0);
};

const markAllNotificationsRead = async (userId) => {
  const userObjectId = toObjectId(userId);
  const readAt = new Date();
  if (!userObjectId) {
    return { markedCount: 0, readAt: formatDate(readAt) };
  }

  const unreadNotifications = await Notification.aggregate([
    ...buildUnreadNotificationsPipeline(userObjectId, readAt),
    { $project: { _id: 1 } },
  ]);

  if (unreadNotifications.length === 0) {
    return { markedCount: 0, readAt: formatDate(readAt) };
  }

  const result = await NotificationRead.bulkWrite(
    unreadNotifications.map((notification) => ({
      updateOne: {
        filter: {
          notificationId: notification._id,
          userId: userObjectId,
        },
        update: {
          $setOnInsert: {
            notificationId: notification._id,
            userId: userObjectId,
            readAt,
          },
        },
        upsert: true,
      },
    })),
    { ordered: false },
  );

  return {
    markedCount: Number(result.upsertedCount ?? 0),
    readAt: formatDate(readAt),
  };
};

const markNotificationRead = async ({ notificationId, userId }) => {
  const notificationObjectId = toObjectId(notificationId);
  const userObjectId = toObjectId(userId);
  if (!notificationObjectId || !userObjectId) {
    return null;
  }

  const visibleNotification = await Notification.findOne({
    $and: [
      { _id: notificationObjectId },
      buildVisibleFilter(new Date()),
      buildPublishedAudienceFilter(userObjectId),
    ],
  })
    .select('_id')
    .lean();

  if (!visibleNotification) {
    return null;
  }

  const readRecord = await NotificationRead.findOneAndUpdate(
    {
      notificationId: notificationObjectId,
      userId: userObjectId,
    },
    {
      $set: {
        readAt: new Date(),
      },
    },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
      runValidators: true,
    },
  )
    .select('notificationId readAt')
    .lean();

  return {
    notificationId: formatId(readRecord?.notificationId ?? notificationObjectId),
    readAt: formatDate(readRecord?.readAt ?? new Date()),
  };
};

const listAdminNotifications = async ({ status, search, limit, cursor, type }) => {
  const normalizedLimit = clampLimit(limit, 25);
  const filters = [buildAdminSourceFilter()];
  const statusFilter = {};

  if (status) {
    statusFilter.status = status;
    filters.push(statusFilter);
  }

  const normalizedSearch = typeof search === 'string' ? search.trim() : '';
  if (normalizedSearch) {
    const pattern = new RegExp(escapeRegex(normalizedSearch), 'i');
    filters.push({
      $or: [{ titleEn: pattern }, { titleFr: pattern }, { bodyEn: pattern }, { bodyFr: pattern }],
    });
  }

  const typeFilter = buildTypeFilter(type);
  if (typeFilter) {
    filters.push(typeFilter);
  }

  const cursorCondition = buildDescendingCursorCondition('updatedAt', cursor);
  if (cursorCondition != null) {
    filters.push(cursorCondition);
  }

  let finalQuery = {};
  if (filters.length === 1) {
    finalQuery = filters[0];
  } else if (filters.length > 1) {
    finalQuery = { $and: filters };
  }

  const records = await Notification.find(finalQuery)
    .sort({ updatedAt: -1, _id: -1 })
    .limit(normalizedLimit + 1)
    .lean();

  const hasNextPage = records.length > normalizedLimit;
  const notifications = hasNextPage ? records.slice(0, normalizedLimit) : records;
  const lastNotification = notifications[notifications.length - 1];

  return {
    notifications: notifications.map((notification) => formatNotification(notification)),
    nextCursor:
      hasNextPage && lastNotification
        ? encodeCursor(lastNotification.updatedAt, lastNotification._id)
        : null,
  };
};

const findNotificationById = async (notificationId) => {
  const notificationObjectId = toObjectId(notificationId);
  if (!notificationObjectId) {
    return null;
  }

  return Notification.findById(notificationObjectId).lean();
};

const findAdminNotificationById = async (notificationId) => {
  const notificationObjectId = toObjectId(notificationId);
  if (!notificationObjectId) {
    return null;
  }

  return Notification.findOne({
    _id: notificationObjectId,
    ...buildAdminSourceFilter(),
  }).lean();
};

const createNotification = async (payload) => {
  const created = await Notification.create({
    source: NOTIFICATION_SOURCE_ADMIN,
    delivery: NOTIFICATION_DELIVERY_BROADCAST,
    ...payload,
  });
  return formatNotification(created.toObject());
};

const createNotifications = async (payloads) => {
  if (!Array.isArray(payloads) || payloads.length === 0) {
    return [];
  }

  const created = await Notification.insertMany(payloads, { ordered: false });
  return created.map((notification) => formatNotification(notification.toObject()));
};

const updateNotification = async (notificationId, update, expectedUpdatedAt) => {
  const notificationObjectId = toObjectId(notificationId);
  if (!notificationObjectId) {
    return null;
  }

  const filter = { _id: notificationObjectId };
  if (expectedUpdatedAt) {
    filter.updatedAt = expectedUpdatedAt;
  }
  if (Array.isArray(update.media)) {
    const fileIds = [
      ...new Set(
        update.media.flatMap((item) => [item.en?.fileId, item.fr?.fileId].filter(Boolean)),
      ),
    ];
    if (fileIds.length) {
      filter['mediaFiles.id'] = { $all: fileIds };
    }
  }
  const updated = await Notification.findOneAndUpdate(
    filter,
    {
      $set: update,
    },
    {
      new: true,
      runValidators: true,
    },
  ).lean();

  return updated ? formatNotification(updated) : null;
};

module.exports = {
  formatNotification,
  buildVisibleFilter,
  buildPublishedAudienceFilter,
  createNotification,
  createNotifications,
  countUnreadNotifications,
  findAdminNotificationById,
  findNotificationById,
  listAdminNotifications,
  listPublishedNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  updateNotification,
};
