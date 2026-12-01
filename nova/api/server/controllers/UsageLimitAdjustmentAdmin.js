const { logger } = require('@librechat/data-schemas');
const {
  usageLimitAdjustmentConfigUpdateSchema,
  usageLimitAdjustmentIdSchema,
  usageLimitAdjustmentListQuerySchema,
} = require('librechat-data-provider');
const { UsageLimitAdjustment, User } = require('~/db/models');
const {
  getUsageLimitAdjustmentConfig,
  upsertUsageLimitAdjustmentConfig,
} = require('~/server/services/UsageLimitAdjustmentConfigService');

const USER_FIELDS = 'name email';

const toIsoString = (value) =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const formatUser = (userId, user) => {
  const id = userId?.toString?.() ?? '';
  return {
    id,
    name: typeof user?.name === 'string' ? user.name : null,
    email: typeof user?.email === 'string' ? user.email : null,
  };
};

const formatSummary = (adjustment, user) => ({
  id: adjustment._id.toString(),
  user: formatUser(adjustment.user, user),
  resetUsage: adjustment.resetUsage,
  upgradeToPro: adjustment.upgradeToPro,
  outcome: adjustment.outcome,
  createdAt: toIsoString(adjustment.createdAt),
  appliedAt: adjustment.appliedAt ? toIsoString(adjustment.appliedAt) : null,
});

const formatDetail = (adjustment, user) => ({
  ...formatSummary(adjustment, user),
  justification: adjustment.justification,
  previousAccountType: adjustment.previousAccountType,
  newAccountType: adjustment.newAccountType ?? null,
  previousUsage: adjustment.previousUsage,
  newUsage: adjustment.newUsage ?? null,
  previousQuota: adjustment.previousQuota ?? null,
  newQuota: adjustment.newQuota ?? null,
  failureCode: adjustment.failureCode ?? null,
  updatedAt: toIsoString(adjustment.updatedAt),
});

const getUsageLimitAdjustmentConfigController = async (_req, res) => {
  try {
    return res.status(200).json(await getUsageLimitAdjustmentConfig());
  } catch (error) {
    logger.error('[UsageLimitAdjustmentAdmin] Failed to read config', { error });
    return res.status(500).json({ code: 'usage_limit_adjustment_config_read_failed' });
  }
};

const updateUsageLimitAdjustmentConfigController = async (req, res) => {
  const parsed = usageLimitAdjustmentConfigUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'invalid_usage_limit_adjustment_config' });
  }

  try {
    const config = await upsertUsageLimitAdjustmentConfig({
      ...parsed.data,
      updatedBy: req.user.id,
    });
    return res.status(200).json(config);
  } catch (error) {
    logger.error('[UsageLimitAdjustmentAdmin] Failed to update config', { error });
    return res.status(500).json({ code: 'usage_limit_adjustment_config_update_failed' });
  }
};

const getUsageLimitAdjustments = async (req, res) => {
  const parsed = usageLimitAdjustmentListQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ code: 'invalid_usage_limit_adjustment_query' });
  }

  const { cursor, limit, outcome, action } = parsed.data;
  const query = {
    ...(cursor ? { _id: { $lt: cursor } } : {}),
    ...(outcome ? { outcome } : {}),
    ...(action === 'reset_usage' ? { resetUsage: true } : {}),
    ...(action === 'upgrade_to_pro' ? { upgradeToPro: true } : {}),
  };

  try {
    const records = await UsageLimitAdjustment.find(query)
      .sort({ _id: -1 })
      .limit(limit + 1)
      .lean();
    const hasNextPage = records.length > limit;
    const page = hasNextPage ? records.slice(0, limit) : records;
    const userIds = [...new Set(page.map((record) => record.user.toString()))];
    const users = await User.find({ _id: { $in: userIds } })
      .select(USER_FIELDS)
      .lean();
    const usersById = new Map(users.map((user) => [user._id.toString(), user]));

    return res.status(200).json({
      requests: page.map((record) => formatSummary(record, usersById.get(record.user.toString()))),
      nextCursor: hasNextPage ? page[page.length - 1]._id.toString() : null,
    });
  } catch (error) {
    logger.error('[UsageLimitAdjustmentAdmin] Failed to list requests', { error });
    return res.status(500).json({ code: 'usage_limit_adjustment_list_failed' });
  }
};

const getUsageLimitAdjustment = async (req, res) => {
  const parsedId = usageLimitAdjustmentIdSchema.safeParse(req.params.requestId);
  if (!parsedId.success) {
    return res.status(400).json({ code: 'invalid_usage_limit_adjustment_id' });
  }

  try {
    const adjustment = await UsageLimitAdjustment.findById(parsedId.data).lean();
    if (!adjustment) {
      return res.status(404).json({ code: 'usage_limit_adjustment_not_found' });
    }
    const user = await User.findById(adjustment.user).select(USER_FIELDS).lean();

    return res.status(200).json({ request: formatDetail(adjustment, user) });
  } catch (error) {
    logger.error('[UsageLimitAdjustmentAdmin] Failed to read request', {
      requestId: parsedId.data,
      error,
    });
    return res.status(500).json({ code: 'usage_limit_adjustment_read_failed' });
  }
};

module.exports = {
  getUsageLimitAdjustmentConfig: getUsageLimitAdjustmentConfigController,
  getUsageLimitAdjustment,
  getUsageLimitAdjustments,
  updateUsageLimitAdjustmentConfig: updateUsageLimitAdjustmentConfigController,
};
