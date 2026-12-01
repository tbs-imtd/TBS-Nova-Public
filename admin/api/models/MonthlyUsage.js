const mongoose = require('mongoose');
const { MonthlyUsage, User, Transaction, UsageResetLog } = require('~/db/models');

const DEFAULT_PLUS_QUOTA = 10_000_000;
const DEFAULT_PRO_QUOTA = 50_000_000;

const getCurrentMonth = () => new Date().toISOString().slice(0, 7);

const toObjectId = (userId) => {
  if (userId instanceof mongoose.Types.ObjectId) {
    return userId;
  }
  return new mongoose.Types.ObjectId(userId);
};

const getMonthDateRange = (month = getCurrentMonth()) => {
  const [year, monthIndex] = month.split('-').map(Number);
  const start = new Date(Date.UTC(year, monthIndex - 1, 1));
  const end = new Date(Date.UTC(year, monthIndex, 1));
  return { start, end };
};

const getQuotaForAccountType = (accountType) => {
  const plusQuota = parseInt(process.env.QUOTA_PLUS || `${DEFAULT_PLUS_QUOTA}`, 10);
  const proQuota = parseInt(process.env.QUOTA_PRO || `${DEFAULT_PRO_QUOTA}`, 10);
  return accountType === 'Pro' ? proQuota : plusQuota;
};

const getUserAccountType = async (userId) => {
  const user = await User.findById(userId, 'accountType').lean();
  return user?.accountType ?? 'Plus';
};

const getMonthGrossUsage = async (userId, month = getCurrentMonth(), options = {}) => {
  const { start, end } = getMonthDateRange(month);
  const aggregation = Transaction.aggregate([
    {
      $match: {
        user: toObjectId(userId),
        createdAt: { $gte: start, $lt: end },
        tokenValue: { $lt: 0 },
      },
    },
    {
      $group: {
        _id: null,
        total: { $sum: { $abs: '$tokenValue' } },
      },
    },
  ]);
  const [result] = options.session ? await aggregation.session(options.session) : await aggregation;

  return result?.total ?? 0;
};

const getUsageByModel = async (userId, month = getCurrentMonth()) => {
  const { start, end } = getMonthDateRange(month);
  const results = await Transaction.aggregate([
    {
      $match: {
        user: toObjectId(userId),
        createdAt: { $gte: start, $lt: end },
        tokenValue: { $lt: 0 },
        model: { $nin: [null, ''] },
      },
    },
    {
      $group: {
        _id: '$model',
        usage: { $sum: { $abs: '$tokenValue' } },
      },
    },
    { $sort: { usage: -1 } },
  ]);

  return results.map((entry) => ({
    model: entry._id,
    usage: entry.usage,
  }));
};

const ensureMonthlyUsageRecord = async (userId) => {
  const currentMonth = getCurrentMonth();
  let record = await MonthlyUsage.findOne({ user: userId, month: currentMonth }).lean();
  let quota;

  if (!record || record.customQuota == null) {
    const accountType = await getUserAccountType(userId);
    quota = getQuotaForAccountType(accountType);
  }

  if (!record) {
    record = await MonthlyUsage.findOneAndUpdate(
      { user: userId, month: currentMonth },
      {
        $setOnInsert: {
          usage: 0,
          customQuota: quota,
          lastResetDate: new Date(),
          resetCount: 0,
        },
      },
      { upsert: true, new: true },
    ).lean();
  } else if (record.customQuota == null && quota != null) {
    record = await MonthlyUsage.findOneAndUpdate(
      { user: userId, month: currentMonth },
      { $set: { customQuota: quota } },
      { new: true },
    ).lean();
  }

  return {
    record,
    quota: record?.customQuota ?? quota ?? 0,
  };
};

const checkUsage = async ({ userId, amount }) => {
  const { record, quota } = await ensureMonthlyUsageRecord(userId);
  const currentUsage = record?.usage ?? 0;
  const newUsage = currentUsage + amount;
  return {
    canSpend: newUsage <= quota,
    currentUsage,
    newUsage,
    remaining: Math.max(0, quota - newUsage),
    quota,
  };
};

const incrementUsage = async ({ userId, amount }) => {
  const currentMonth = getCurrentMonth();
  const { quota } = await ensureMonthlyUsageRecord(userId);

  const updatedRecord = await MonthlyUsage.findOneAndUpdate(
    { user: userId, month: currentMonth },
    { $inc: { usage: amount } },
    { new: true },
  ).lean();

  return {
    record: updatedRecord,
    quota,
  };
};

/**
 * @param {string|import('mongoose').Types.ObjectId} userId
 * @param {{ resetBy?: { _id?: string|import('mongoose').Types.ObjectId, email?: string, name?: string } }} [options]
 */
const resetUsage = async (userId, options = {}) => {
  const currentMonth = getCurrentMonth();
  const session = await mongoose.startSession();
  const resetBy = options.resetBy;
  let previousUsage = 0;
  let monthGrossBeforeReset = 0;
  let updatedRecord;

  try {
    await session.withTransaction(async () => {
      const existing = await MonthlyUsage.findOne({
        user: userId,
        month: currentMonth,
      })
        .session(session)
        .lean();
      previousUsage = existing?.usage ?? 0;
      monthGrossBeforeReset = await getMonthGrossUsage(userId, currentMonth, { session });

      if (resetBy?._id) {
        await UsageResetLog.create(
          [
            {
              user: userId,
              month: currentMonth,
              previousUsage,
              monthGrossBeforeReset,
              resetBy: resetBy._id,
              resetByEmail: resetBy.email ?? '',
              resetByName: resetBy.name ?? '',
            },
          ],
          { session },
        );
      }

      updatedRecord = await MonthlyUsage.findOneAndUpdate(
        { user: userId, month: currentMonth },
        {
          $set: { usage: 0, lastResetDate: new Date() },
          $inc: { resetCount: 1 },
          $setOnInsert: { customQuota: null },
        },
        { upsert: true, new: true, session },
      ).lean();
    });
  } finally {
    await session.endSession();
  }

  return {
    record: updatedRecord,
    previousUsage,
    monthGrossBeforeReset,
    month: currentMonth,
  };
};

const getResetHistory = async (userId, { limit = 20 } = {}) => {
  return UsageResetLog.find({ user: userId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .select('month previousUsage monthGrossBeforeReset resetByEmail resetByName createdAt resetBy')
    .lean();
};

const setCustomQuota = async (userId, quota) => {
  const currentMonth = getCurrentMonth();
  return await MonthlyUsage.findOneAndUpdate(
    { user: userId, month: currentMonth },
    {
      $set: { customQuota: quota },
      $setOnInsert: { usage: 0, lastResetDate: new Date(), resetCount: 0 },
    },
    { upsert: true, new: true },
  ).lean();
};

module.exports = {
  getCurrentMonth,
  getMonthDateRange,
  getQuotaForAccountType,
  getMonthGrossUsage,
  getUsageByModel,
  ensureMonthlyUsageRecord,
  checkUsage,
  incrementUsage,
  resetUsage,
  getResetHistory,
  setCustomQuota,
};
