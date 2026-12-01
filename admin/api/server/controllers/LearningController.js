const { logger } = require('@librechat/data-schemas');
const LearningEvent = require('~/models/LearningEvent');

const ALLOWED_AUDIENCES = new Set(['beginner', 'intermediate', 'pro']);
const EVENT_NAME_PATTERN = /^[a-z0-9_:-]{2,64}$/;
const MODULE_ID_PATTERN = /^[a-z0-9-]{2,80}$/;
const SOURCE_PATTERN = /^[a-z0-9_:-]{2,64}$/;

const sanitizeMetadata = (value) => {
  if (value == null) {
    return {};
  }

  if (typeof value !== 'object' || Array.isArray(value)) {
    return null;
  }

  const encodedLength = Buffer.byteLength(JSON.stringify(value), 'utf8');
  if (encodedLength > 4000) {
    return null;
  }

  return value;
};

const recordLearningEvent = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const eventName = typeof req.body?.eventName === 'string' ? req.body.eventName.trim() : '';
    const moduleId = typeof req.body?.moduleId === 'string' ? req.body.moduleId.trim() : '';
    const audience = typeof req.body?.audience === 'string' ? req.body.audience.trim() : '';
    const source = typeof req.body?.source === 'string' ? req.body.source.trim() : 'learning_hub';
    const locale = typeof req.body?.locale === 'string' ? req.body.locale.trim() : '';
    const metadata = sanitizeMetadata(req.body?.metadata);

    if (!EVENT_NAME_PATTERN.test(eventName)) {
      return res.status(400).json({ message: 'Invalid eventName' });
    }

    if (moduleId !== '' && !MODULE_ID_PATTERN.test(moduleId)) {
      return res.status(400).json({ message: 'Invalid moduleId' });
    }

    if (audience !== '' && !ALLOWED_AUDIENCES.has(audience)) {
      return res.status(400).json({ message: 'Invalid audience' });
    }

    if (!SOURCE_PATTERN.test(source)) {
      return res.status(400).json({ message: 'Invalid source' });
    }

    if (locale.length > 16) {
      return res.status(400).json({ message: 'Invalid locale' });
    }

    if (metadata == null) {
      return res.status(400).json({ message: 'Invalid metadata' });
    }

    const event = await LearningEvent.create({
      user: userId,
      eventName,
      moduleId: moduleId || null,
      audience: audience || null,
      source,
      locale: locale || null,
      metadata,
    });

    return res.status(201).json({
      success: true,
      eventId: event._id.toString(),
    });
  } catch (error) {
    logger.error('[LearningController.recordLearningEvent] Error recording learning event:', error);
    return res.status(500).json({ message: 'Error recording learning event' });
  }
};

const getAdminLearningSummary = async (req, res) => {
  try {
    const parsedDays = Number.parseInt(req.query?.days, 10);
    const windowDays = Number.isFinite(parsedDays) ? Math.min(Math.max(parsedDays, 1), 365) : 30;

    const sinceDate = new Date(Date.now() - windowDays * 24 * 60 * 60 * 1000);
    const matchStage = {
      source: 'learning_hub',
      createdAt: { $gte: sinceDate },
    };

    const [totalEvents, uniqueUsersAgg, byEvent, byModule, byAudience, daily] = await Promise.all([
      LearningEvent.countDocuments(matchStage),
      LearningEvent.aggregate([
        { $match: matchStage },
        { $group: { _id: '$user' } },
        { $count: 'total' },
      ]),
      LearningEvent.aggregate([
        { $match: matchStage },
        { $group: { _id: '$eventName', count: { $sum: 1 } } },
        { $project: { _id: 0, key: '$_id', count: 1 } },
        { $sort: { count: -1, key: 1 } },
      ]),
      LearningEvent.aggregate([
        { $match: { ...matchStage, moduleId: { $ne: null } } },
        { $group: { _id: '$moduleId', count: { $sum: 1 } } },
        { $project: { _id: 0, key: '$_id', count: 1 } },
        { $sort: { count: -1, key: 1 } },
      ]),
      LearningEvent.aggregate([
        { $match: { ...matchStage, audience: { $ne: null } } },
        { $group: { _id: '$audience', count: { $sum: 1 } } },
        { $project: { _id: 0, key: '$_id', count: 1 } },
        { $sort: { count: -1, key: 1 } },
      ]),
      LearningEvent.aggregate([
        { $match: matchStage },
        {
          $group: {
            _id: {
              $dateToString: {
                format: '%Y-%m-%d',
                date: '$createdAt',
              },
            },
            count: { $sum: 1 },
          },
        },
        { $project: { _id: 0, date: '$_id', count: 1 } },
        { $sort: { date: 1 } },
      ]),
    ]);

    return res.status(200).json({
      windowDays,
      since: sinceDate.toISOString(),
      totals: {
        events: totalEvents,
        uniqueUsers: uniqueUsersAgg[0]?.total ?? 0,
      },
      byEvent,
      byModule,
      byAudience,
      daily,
    });
  } catch (error) {
    logger.error(
      '[LearningController.getAdminLearningSummary] Error fetching learning summary:',
      error,
    );
    return res.status(500).json({ message: 'Error fetching learning summary' });
  }
};

module.exports = {
  recordLearningEvent,
  getAdminLearningSummary,
};
