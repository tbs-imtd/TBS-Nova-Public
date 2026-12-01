const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const { isEnabled, keyvMongo } = require('@librechat/api');
const { Keyv } = require('keyv');
const { PrincipalType, ViolationTypes } = require('librechat-data-provider');
const { deleteAllUserSessions, generateToken, updateUser } = require('~/models');
const { getLogStores } = require('~/cache');
const { User, Transaction, MonthlyUsage, Group } = require('~/db/models');
const { ensureGroupPrincipalExists } = require('~/server/services/PermissionService');
const {
  entraIdPrincipalFeatureEnabled,
  searchEntraIdPrincipals,
} = require('~/server/services/GraphApiService');
const {
  getCurrentMonth,
  getQuotaForAccountType,
  getMonthGrossUsage,
  getUsageByModel,
  getResetHistory,
  resetUsage,
  setCustomQuota,
} = require('~/models/MonthlyUsage');
const { getRetentionOverview } = require('~/server/services/StandardChatRetentionService');
const { trackAuditEvent } = require('~/server/services/AuditService');
const { notifyUserOfUsageReset } = require('~/server/services/UsageResetNotifyService');
const { getFinOpsWorkspace } = require('~/server/services/FinOpsService');
const { getAdminOverview } = require('~/server/services/AdminOverviewService');
const {
  NovaFinOpsLimitPressureError,
  getNovaFinOpsLimitPressure,
} = require('~/server/services/NovaFinOpsLimitPressureService');
const { getAdminUsageLimits } = require('~/server/services/AdminUsageLimitsService');
const { prepareNovaProxyAuth } = require('~/server/utils/novaProxyAuth');

const RESET_ALL_USAGE_BATCH_SIZE = 10;

/** A closed browser connection aborts the request signal; that is not a server fault. */
const isRequestAbort = (error) => error?.name === 'AbortError' || error?.code === 'ABORT_ERR';
const isMongoTimeout = (error) =>
  error?.code === 50 ||
  error?.codeName === 'MaxTimeMSExpired' ||
  error?.codeName === 'ExceededTimeLimit';

const buildResetByActor = (req) => ({
  _id: req.user?.id ?? req.user?._id,
  email: req.user?.email ?? '',
  name: req.user?.name ?? req.user?.username ?? '',
});

const auditUsageReset = (req, { targetUserId, previousUsage, monthGrossBeforeReset, month }) => {
  trackAuditEvent(req, {
    eventName: 'audit.admin.usage_reset',
    category: 'admin',
    outcome: 'success',
    markHandled: true,
    metadata: {
      action: 'usage_reset',
      targetUserId: String(targetUserId),
      previousUsage,
      monthGrossBeforeReset,
      month,
    },
  });
};

const buildSearchQuery = (search) => {
  if (typeof search !== 'string' || search.trim() === '') {
    return {};
  }

  return {
    $or: [
      { email: { $regex: search, $options: 'i' } },
      { name: { $regex: search, $options: 'i' } },
      { username: { $regex: search, $options: 'i' } },
    ],
  };
};

const parseBoolean = (value) => {
  if (value === true || value === 'true') {
    return true;
  }
  if (value === false || value === 'false') {
    return false;
  }
  return undefined;
};

const buildFilterQuery = (query) => {
  const filters = {};
  const provider = typeof query.provider === 'string' ? query.provider.trim() : '';
  const role = typeof query.role === 'string' ? query.role.trim().toUpperCase() : '';
  const accountType = typeof query.accountType === 'string' ? query.accountType.trim() : '';
  const emailVerified = parseBoolean(query.emailVerified);

  if (provider) {
    filters.provider = provider;
  }
  if (role) {
    filters.role = role;
  }
  if (accountType) {
    filters.accountType = accountType;
  }
  if (typeof emailVerified === 'boolean') {
    filters.emailVerified = emailVerified;
  }

  return filters;
};

const getEntraAuthContext = (req) => {
  if (!entraIdPrincipalFeatureEnabled(req.user)) {
    return null;
  }

  const authHeader = req.headers.authorization;
  const accessToken =
    authHeader && authHeader.startsWith('Bearer ') ? authHeader.substring(7) : null;

  if (!accessToken || !req.user?.openidId) {
    return null;
  }

  return {
    accessToken,
    sub: req.user.openidId,
  };
};

const resolveGroupMemberFilter = async (groupId) => {
  if (typeof groupId !== 'string' || groupId.trim() === '') {
    return null;
  }

  const normalized = groupId.trim();
  const groupQuery = [{ idOnTheSource: normalized }];
  if (mongoose.isValidObjectId(normalized)) {
    groupQuery.push({ _id: normalized });
  }

  const group = await Group.findOne({ $or: groupQuery }, 'memberIds').lean();
  const memberIds = Array.isArray(group?.memberIds) ? group.memberIds.filter(Boolean) : [];
  if (memberIds.length === 0) {
    return { empty: true };
  }

  const objectIds = memberIds.filter((id) => mongoose.isValidObjectId(id));
  const groupFilter = {
    $or: [
      { idOnTheSource: { $in: memberIds } },
      ...(objectIds.length > 0 ? [{ _id: { $in: objectIds } }] : []),
    ],
  };

  return { filter: groupFilter };
};

const combineUsageData = ({ users, transactionTimeMap, monthlyUsageMap }) =>
  users.map((user) => {
    const userId = user._id.toString();
    const monthlyData = monthlyUsageMap[userId] || {};
    const monthlyUsage = monthlyData.usage ?? 0;
    const monthlyQuota =
      monthlyData.customQuota ?? getQuotaForAccountType(user.accountType ?? 'Plus');

    return {
      ...user,
      lastSeen: transactionTimeMap[userId] ?? null,
      monthlyUsage,
      monthlyQuota,
    };
  });

const getOverviewMetrics = async () => {
  const currentMonth = getCurrentMonth();
  const plusQuota = getQuotaForAccountType('Plus');
  const proQuota = getQuotaForAccountType('Pro');
  const usersCollection = User.collection?.name ?? 'users';

  const usageAgg = await MonthlyUsage.aggregate([
    { $match: { month: currentMonth } },
    {
      $lookup: {
        from: usersCollection,
        localField: 'user',
        foreignField: '_id',
        as: 'user',
      },
    },
    { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
    {
      $addFields: {
        effectiveQuota: {
          $ifNull: [
            '$customQuota',
            { $cond: [{ $eq: ['$user.accountType', 'Pro'] }, proQuota, plusQuota] },
          ],
        },
      },
    },
    {
      $group: {
        _id: null,
        totalUsage: { $sum: '$usage' },
        totalQuota: { $sum: '$effectiveQuota' },
        quotaBreaches: {
          $sum: {
            $cond: [{ $gt: ['$usage', '$effectiveQuota'] }, 1, 0],
          },
        },
      },
    },
  ]);

  const usageTotals = usageAgg[0] || { totalUsage: 0, totalQuota: 0, quotaBreaches: 0 };

  return {
    currentMonth,
    totals: usageTotals,
  };
};

const getUsers = async (req, res) => {
  try {
    const searchQuery = buildSearchQuery(req.query.search);
    const filters = buildFilterQuery(req.query);
    const groupFilterResult = await resolveGroupMemberFilter(req.query.groupId);
    const query = {
      ...filters,
      ...searchQuery,
    };
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.max(1, parseInt(req.query.limit, 10) || 50);
    if (groupFilterResult?.empty) {
      return res.status(200).json({
        users: [],
        pagination: {
          total: 0,
          page,
          limit,
          pages: 0,
        },
        accountTypeCounts: {},
      });
    }
    if (groupFilterResult?.filter) {
      if (query.$or) {
        query.$and = [{ $or: query.$or }, groupFilterResult.filter];
        delete query.$or;
      } else {
        Object.assign(query, groupFilterResult.filter);
      }
    }
    const allowedSortFields = new Set([
      'createdAt',
      'email',
      'name',
      'role',
      'lastSeen',
      'monthlyUsage',
      'monthlyQuota',
    ]);
    const sortField = allowedSortFields.has(req.query.sortField)
      ? req.query.sortField
      : 'createdAt';
    const sortDirection = req.query.sortDirection === 'asc' ? 1 : -1;
    const isSpecialSort =
      sortField === 'lastSeen' || sortField === 'monthlyUsage' || sortField === 'monthlyQuota';

    const totalUsers = await User.countDocuments(query);
    const currentMonth = getCurrentMonth();
    let usersWithActivity = [];

    if (totalUsers === 0) {
      return res.status(200).json({
        users: [],
        pagination: {
          total: 0,
          page,
          limit,
          pages: 0,
        },
        accountTypeCounts: {},
      });
    }

    if (isSpecialSort) {
      const startIndex = (page - 1) * limit;

      /**
       * For monthly usage/quota sorting, use a DB-side aggregate to avoid loading all users into memory.
       * For lastSeen sorting, fall back to the previous in-memory approach when a full merge is required.
       */
      if (sortField === 'monthlyUsage' || sortField === 'monthlyQuota') {
        const plusQuota = getQuotaForAccountType('Plus');
        const proQuota = getQuotaForAccountType('Pro');

        const monthlyUsagesCollection = MonthlyUsage.collection?.name ?? 'monthlyusages';

        const users = await User.aggregate([
          { $match: query },
          {
            $lookup: {
              from: monthlyUsagesCollection,
              localField: '_id',
              foreignField: 'user',
              as: 'monthlyUsages',
            },
          },
          {
            $addFields: {
              currentMonthUsage: {
                $arrayElemAt: [
                  {
                    $filter: {
                      input: '$monthlyUsages',
                      as: 'mu',
                      cond: { $eq: ['$$mu.month', currentMonth] },
                    },
                  },
                  0,
                ],
              },
            },
          },
          {
            $addFields: {
              monthlyUsage: { $ifNull: ['$currentMonthUsage.usage', 0] },
              monthlyQuota: {
                $ifNull: [
                  '$currentMonthUsage.customQuota',
                  { $cond: [{ $eq: ['$accountType', 'Pro'] }, proQuota, plusQuota] },
                ],
              },
            },
          },
          {
            $project: {
              email: 1,
              name: 1,
              role: 1,
              createdAt: 1,
              emailVerified: 1,
              accountType: 1,
              provider: 1,
              username: 1,
              idOnTheSource: 1,
              monthlyUsage: 1,
              monthlyQuota: 1,
            },
          },
          { $sort: { [sortField]: sortDirection, _id: 1 } },
          { $skip: startIndex },
          { $limit: limit },
        ]);

        if (users.length > 0) {
          const userIds = users.map((user) => user._id);
          const latestTransactions = await Transaction.aggregate([
            { $match: { user: { $in: userIds } } },
            { $sort: { createdAt: -1 } },
            {
              $group: {
                _id: '$user',
                latestTransactionTime: { $first: '$createdAt' },
              },
            },
          ]);

          const transactionTimeMap = {};
          latestTransactions.forEach((item) => {
            transactionTimeMap[item._id.toString()] = item.latestTransactionTime;
          });

          usersWithActivity = users.map((user) => ({
            ...user,
            lastSeen: transactionTimeMap[user._id.toString()] ?? null,
          }));
        } else {
          usersWithActivity = [];
        }
      } else if (sortField === 'lastSeen') {
        const plusQuota = getQuotaForAccountType('Plus');
        const proQuota = getQuotaForAccountType('Pro');
        const monthlyUsagesCollection = MonthlyUsage.collection?.name ?? 'monthlyusages';
        const transactionsCollection = Transaction.collection?.name ?? 'transactions';
        const nullLastSeenSentinel =
          sortDirection === 1 ? new Date('9999-12-31T23:59:59.999Z') : new Date(0);

        usersWithActivity = await User.aggregate([
          { $match: query },
          {
            $lookup: {
              from: transactionsCollection,
              let: { userId: '$_id' },
              pipeline: [
                { $match: { $expr: { $eq: ['$user', '$$userId'] } } },
                { $sort: { createdAt: -1 } },
                { $limit: 1 },
                { $project: { createdAt: 1 } },
              ],
              as: 'latestTransaction',
            },
          },
          {
            $lookup: {
              from: monthlyUsagesCollection,
              localField: '_id',
              foreignField: 'user',
              as: 'monthlyUsages',
            },
          },
          {
            $addFields: {
              lastSeen: { $arrayElemAt: ['$latestTransaction.createdAt', 0] },
              currentMonthUsage: {
                $arrayElemAt: [
                  {
                    $filter: {
                      input: '$monthlyUsages',
                      as: 'mu',
                      cond: { $eq: ['$$mu.month', currentMonth] },
                    },
                  },
                  0,
                ],
              },
            },
          },
          {
            $addFields: {
              monthlyUsage: { $ifNull: ['$currentMonthUsage.usage', 0] },
              monthlyQuota: {
                $ifNull: [
                  '$currentMonthUsage.customQuota',
                  { $cond: [{ $eq: ['$accountType', 'Pro'] }, proQuota, plusQuota] },
                ],
              },
              lastSeenSort: { $ifNull: ['$lastSeen', nullLastSeenSentinel] },
            },
          },
          { $sort: { lastSeenSort: sortDirection, _id: 1 } },
          { $skip: startIndex },
          { $limit: limit },
          {
            $project: {
              email: 1,
              name: 1,
              role: 1,
              createdAt: 1,
              emailVerified: 1,
              accountType: 1,
              provider: 1,
              username: 1,
              idOnTheSource: 1,
              monthlyUsage: 1,
              monthlyQuota: 1,
              lastSeen: 1,
            },
          },
        ]);
      } else {
        // Previous behavior for cases where a full merge is required (e.g. lastSeen sort with search filters).
        const allMatchingUsers = await User.find(query)
          .select(
            'email name role createdAt emailVerified accountType provider username idOnTheSource',
          )
          .lean();

        if (allMatchingUsers.length === 0) {
          usersWithActivity = [];
        } else {
          const userIds = allMatchingUsers.map((user) => user._id);

          const latestTransactions = await Transaction.aggregate([
            { $match: { user: { $in: userIds } } },
            { $sort: { createdAt: -1 } },
            {
              $group: {
                _id: '$user',
                latestTransactionTime: { $first: '$createdAt' },
              },
            },
          ]);

          const transactionTimeMap = {};
          latestTransactions.forEach((item) => {
            transactionTimeMap[item._id.toString()] = item.latestTransactionTime;
          });

          const monthlyUsages = await MonthlyUsage.find(
            { user: { $in: userIds }, month: currentMonth },
            'user usage customQuota',
          ).lean();

          const monthlyUsageMap = {};
          monthlyUsages.forEach((item) => {
            monthlyUsageMap[item.user.toString()] = {
              usage: item.usage ?? 0,
              customQuota: item.customQuota,
            };
          });

          usersWithActivity = combineUsageData({
            users: allMatchingUsers,
            transactionTimeMap,
            monthlyUsageMap,
          });

          usersWithActivity.sort((a, b) => {
            if (sortField === 'lastSeen') {
              const aValue = a.lastSeen;
              const bValue = b.lastSeen;

              if (aValue == null && bValue == null) {
                return 0;
              }
              if (aValue == null) {
                return 1;
              }
              if (bValue == null) {
                return -1;
              }

              const aTime = new Date(aValue).getTime();
              const bTime = new Date(bValue).getTime();
              return sortDirection === 1 ? aTime - bTime : bTime - aTime;
            }

            if (sortField === 'monthlyUsage') {
              const aValue = a.monthlyUsage ?? 0;
              const bValue = b.monthlyUsage ?? 0;
              return sortDirection === 1 ? aValue - bValue : bValue - aValue;
            }

            if (sortField === 'monthlyQuota') {
              const aValue = a.monthlyQuota ?? 0;
              const bValue = b.monthlyQuota ?? 0;
              return sortDirection === 1 ? aValue - bValue : bValue - aValue;
            }

            return 0;
          });

          usersWithActivity = usersWithActivity.slice(startIndex, startIndex + limit);
        }
      }
    } else {
      const sortObj = { [sortField]: sortDirection };
      const users = await User.find(query)
        .select(
          'email name role createdAt emailVerified accountType provider username idOnTheSource',
        )
        .sort(sortObj)
        .skip((page - 1) * limit)
        .limit(limit)
        .lean();

      if (users.length > 0) {
        const userIds = users.map((user) => user._id);
        const latestTransactions = await Transaction.aggregate([
          { $match: { user: { $in: userIds } } },
          { $sort: { createdAt: -1 } },
          {
            $group: {
              _id: '$user',
              latestTransactionTime: { $first: '$createdAt' },
            },
          },
        ]);

        const transactionTimeMap = {};
        latestTransactions.forEach((item) => {
          transactionTimeMap[item._id.toString()] = item.latestTransactionTime;
        });

        const monthlyUsages = await MonthlyUsage.find(
          { user: { $in: userIds }, month: currentMonth },
          'user usage customQuota',
        ).lean();

        const monthlyUsageMap = {};
        monthlyUsages.forEach((item) => {
          monthlyUsageMap[item.user.toString()] = {
            usage: item.usage ?? 0,
            customQuota: item.customQuota,
          };
        });

        usersWithActivity = combineUsageData({
          users,
          transactionTimeMap,
          monthlyUsageMap,
        });
      }
    }

    const accountTypeCounts = await User.aggregate([
      { $match: query },
      { $group: { _id: '$accountType', count: { $sum: 1 } } },
    ]);

    const formattedCounts = accountTypeCounts.reduce((acc, item) => {
      acc[item._id || 'N/A'] = item.count;
      return acc;
    }, {});

    return res.status(200).json({
      users: usersWithActivity,
      pagination: {
        total: totalUsers,
        page,
        limit,
        pages: Math.ceil(totalUsers / limit),
      },
      accountTypeCounts: formattedCounts,
    });
  } catch (error) {
    logger.error('[AdminController.getUsers] Error fetching users:', error);
    return res.status(500).json({ message: 'Error fetching users' });
  }
};

const resetUserUsage = async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await User.findById(
      userId,
      'accountType email name username preferredLanguage',
    ).lean();

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const resetBy = buildResetByActor(req);
    const {
      record: updatedRecord,
      previousUsage,
      monthGrossBeforeReset,
      month,
    } = await resetUsage(userId, { resetBy });
    const quota = updatedRecord?.customQuota ?? getQuotaForAccountType(user.accountType ?? 'Plus');

    auditUsageReset(req, {
      targetUserId: userId,
      previousUsage,
      monthGrossBeforeReset,
      month,
    });

    await notifyUserOfUsageReset({
      user,
      actor: resetBy,
      previousUsage,
    });

    return res.status(200).json({
      message: 'Usage reset successfully',
      usage: updatedRecord?.usage ?? 0,
      quota,
      resetCount: updatedRecord?.resetCount ?? 0,
      monthGrossUsage: monthGrossBeforeReset,
      previousUsage,
    });
  } catch (error) {
    logger.error('[AdminController.resetUserUsage] Error resetting usage:', error);
    return res.status(500).json({ message: 'Error resetting usage' });
  }
};

const resetAllUsage = async (req, res) => {
  try {
    const currentMonth = getCurrentMonth();
    const resetBy = buildResetByActor(req);
    let usersAffected = 0;
    let lastRecordId = null;

    while (true) {
      const filter = {
        month: currentMonth,
        ...(lastRecordId ? { _id: { $gt: lastRecordId } } : {}),
      };
      const records = await MonthlyUsage.find(filter)
        .select('_id user')
        .sort({ _id: 1 })
        .limit(RESET_ALL_USAGE_BATCH_SIZE)
        .lean();

      if (records.length === 0) {
        break;
      }

      const userIds = records.map((record) => record.user);
      const users = await User.find(
        { _id: { $in: userIds } },
        'email name username preferredLanguage',
      ).lean();
      const usersById = new Map(users.map((user) => [String(user._id), user]));
      const results = await Promise.allSettled(
        records.map(async (record) => {
          const userId = record.user;
          const { previousUsage, monthGrossBeforeReset, month } = await resetUsage(userId, {
            resetBy,
          });

          auditUsageReset(req, {
            targetUserId: userId,
            previousUsage,
            monthGrossBeforeReset,
            month,
          });

          const user = usersById.get(String(userId));
          if (user) {
            await notifyUserOfUsageReset({
              user,
              actor: resetBy,
              previousUsage,
            });
          }
        }),
      );

      for (let index = 0; index < results.length; index++) {
        const result = results[index];
        if (result.status === 'fulfilled') {
          usersAffected += 1;
          continue;
        }

        logger.error(
          `[AdminController.resetAllUsage] Failed for user ${records[index].user}:`,
          result.reason,
        );
      }

      if (records.length < RESET_ALL_USAGE_BATCH_SIZE) {
        break;
      }
      lastRecordId = records[records.length - 1]._id;
    }

    return res.status(200).json({
      message: `Successfully reset usage for ${usersAffected} users`,
      usersAffected,
    });
  } catch (error) {
    logger.error('[AdminController.resetAllUsage] Error resetting all usage:', error);
    return res.status(500).json({ message: 'Error resetting all usage' });
  }
};

const setUserCustomQuota = async (req, res) => {
  try {
    const { userId } = req.params;
    const quota = Number(req.body.quota);

    if (!Number.isFinite(quota) || quota < 0) {
      return res.status(400).json({ message: 'Invalid quota amount' });
    }

    const user = await User.findById(userId, '_id').lean();
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const updatedRecord = await setCustomQuota(userId, quota);
    return res.status(200).json({
      message: 'Custom quota set successfully',
      usage: updatedRecord?.usage ?? 0,
      quota: updatedRecord?.customQuota ?? quota,
    });
  } catch (error) {
    logger.error('[AdminController.setUserCustomQuota] Error setting custom quota:', error);
    return res.status(500).json({ message: 'Error setting custom quota' });
  }
};

const setUserAccountType = async (req, res) => {
  try {
    const { userId } = req.params;
    const accountTypeRaw = typeof req.body.accountType === 'string' ? req.body.accountType : '';
    const accountTypeNormalized = accountTypeRaw.trim().toLowerCase();

    let accountType;
    if (accountTypeNormalized === 'plus') {
      accountType = 'Plus';
    } else if (accountTypeNormalized === 'pro') {
      accountType = 'Pro';
    }

    if (!accountType) {
      return res.status(400).json({ message: 'Invalid account type. Must be Plus or Pro' });
    }

    const updatedUser = await User.findByIdAndUpdate(userId, { accountType }, { new: true }).lean();

    if (!updatedUser) {
      return res.status(404).json({ message: 'User not found' });
    }

    const quota = getQuotaForAccountType(accountType);
    await setCustomQuota(userId, quota);

    return res.status(200).json({
      message: 'Account type updated successfully',
      userId,
      accountType,
      quota,
      userEmail: updatedUser.email,
    });
  } catch (error) {
    logger.error('[AdminController.setUserAccountType] Error updating account type:', error);
    return res.status(500).json({ message: 'Error updating account type' });
  }
};

const revokeUserSessions = async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await User.findById(userId, '_id').lean();

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const result = await deleteAllUserSessions({ userId });
    return res.status(200).json({
      message: 'Sessions revoked successfully',
      sessionsDeleted: result?.deletedCount ?? 0,
    });
  } catch (error) {
    logger.error('[AdminController.revokeUserSessions] Error revoking sessions:', error);
    return res.status(500).json({ message: 'Error revoking sessions' });
  }
};

const resetUserTwoFactor = async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await User.findById(userId, '_id provider twoFactorEnabled').lean();

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.provider !== 'local') {
      return res.status(400).json({
        message: 'Two-factor reset applies only to local email/password accounts',
      });
    }

    if (!user.twoFactorEnabled) {
      return res.status(400).json({ message: 'Two-factor authentication is not enabled' });
    }

    await updateUser(userId, {
      totpSecret: null,
      backupCodes: [],
      twoFactorEnabled: false,
    });

    return res.status(200).json({ message: 'Two-factor authentication reset' });
  } catch (error) {
    logger.error('[AdminController.resetUserTwoFactor] Error resetting 2FA:', error);
    return res.status(500).json({ message: 'Error resetting two-factor authentication' });
  }
};

const banUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await User.findById(userId, '_id').lean();

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (!isEnabled(process.env.BAN_VIOLATIONS)) {
      return res.status(400).json({ message: 'Ban system is disabled' });
    }

    const banLogs = getLogStores(ViolationTypes.BAN);
    const defaultDuration = Number(banLogs?.opts?.ttl ?? 0);
    const requestedDuration = Number(req.body?.duration);
    const duration =
      Number.isFinite(requestedDuration) && requestedDuration > 0
        ? requestedDuration
        : defaultDuration;

    if (!Number.isFinite(duration) || duration <= 0) {
      return res.status(400).json({ message: 'Ban duration is not configured' });
    }

    const expiresAt = Date.now() + duration;
    await banLogs.set(userId, {
      type: ViolationTypes.BAN,
      violation_count: 1,
      duration,
      expiresAt,
    });

    await deleteAllUserSessions({ userId });

    return res.status(200).json({
      message: 'User banned',
      userId,
      duration,
      expiresAt,
    });
  } catch (error) {
    logger.error('[AdminController.banUser] Error banning user:', error);
    return res.status(500).json({ message: 'Error banning user' });
  }
};

const unbanUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await User.findById(userId, '_id').lean();

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const banLogs = getLogStores(ViolationTypes.BAN);
    await banLogs.delete(userId);

    const banCache = new Keyv({ store: keyvMongo, namespace: ViolationTypes.BAN, ttl: 0 });
    const useRedis = isEnabled(process.env.USE_REDIS);
    const userKey = useRedis ? `ban_cache:user:${userId}` : userId;
    await banCache.delete(userKey);

    return res.status(200).json({ message: 'User unbanned', userId });
  } catch (error) {
    logger.error('[AdminController.unbanUser] Error unbanning user:', error);
    return res.status(500).json({ message: 'Error unbanning user' });
  }
};

const getUser = async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await User.findById(userId)
      .select(
        'email name username role createdAt emailVerified accountType provider idOnTheSource twoFactorEnabled preferredLanguage',
      )
      .lean();

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const currentMonth = getCurrentMonth();
    const monthlyUsage = await MonthlyUsage.findOne(
      { user: user._id, month: currentMonth },
      'usage customQuota lastResetDate resetCount',
    ).lean();

    const latestTransaction = await Transaction.findOne({ user: user._id })
      .sort({ createdAt: -1 })
      .select('createdAt')
      .lean();

    const [monthGrossUsage, resetHistory, usageByModel] = await Promise.all([
      getMonthGrossUsage(user._id, currentMonth),
      getResetHistory(user._id, { limit: 20 }),
      getUsageByModel(user._id, currentMonth),
    ]);

    const monthlyUsageValue = monthlyUsage?.usage ?? 0;
    const monthlyQuotaValue =
      monthlyUsage?.customQuota ?? getQuotaForAccountType(user.accountType ?? 'Plus');

    return res.status(200).json({
      ...user,
      lastSeen: latestTransaction?.createdAt ?? null,
      lastResetDate: monthlyUsage?.lastResetDate ?? null,
      monthlyUsage: monthlyUsageValue,
      monthlyQuota: monthlyQuotaValue,
      resetCount: monthlyUsage?.resetCount ?? 0,
      monthGrossUsage,
      usageByModel,
      resetHistory: resetHistory.map((entry) => ({
        _id: entry._id,
        month: entry.month,
        previousUsage: entry.previousUsage,
        monthGrossBeforeReset: entry.monthGrossBeforeReset,
        resetBy: entry.resetBy,
        resetByEmail: entry.resetByEmail,
        resetByName: entry.resetByName,
        createdAt: entry.createdAt,
      })),
    });
  } catch (error) {
    logger.error('[AdminController.getUser] Error fetching user:', error);
    return res.status(500).json({ message: 'Error fetching user' });
  }
};

const getOverview = async (_req, res) => {
  try {
    const totalUsers = await User.countDocuments({});

    const activeSince = new Date();
    activeSince.setDate(activeSince.getDate() - 30);

    const activeAgg = await Transaction.aggregate([
      { $match: { createdAt: { $gte: activeSince } } },
      { $group: { _id: '$user' } },
      { $count: 'count' },
    ]);
    const activeUsers = activeAgg[0]?.count ?? 0;

    const [{ currentMonth, totals }, retention] = await Promise.all([
      getOverviewMetrics(),
      getRetentionOverview(),
    ]);

    return res.status(200).json({
      month: currentMonth,
      totalUsers,
      activeUsers,
      monthlyUsage: totals.totalUsage ?? 0,
      totalQuota: totals.totalQuota ?? 0,
      quotaBreaches: totals.quotaBreaches ?? 0,
      retention,
    });
  } catch (error) {
    logger.error('[AdminController.getOverview] Error fetching overview:', error);
    return res.status(500).json({ message: 'Error fetching overview' });
  }
};

const getUsageSummary = async (_req, res) => {
  try {
    const currentMonth = getCurrentMonth();
    const plusQuota = getQuotaForAccountType('Plus');
    const proQuota = getQuotaForAccountType('Pro');
    const monthlyUsagesCollection = MonthlyUsage.collection?.name ?? 'monthlyusages';
    const usersCollection = User.collection?.name ?? 'users';

    const totalsAgg = await MonthlyUsage.aggregate([
      { $match: { month: currentMonth } },
      {
        $lookup: {
          from: usersCollection,
          localField: 'user',
          foreignField: '_id',
          as: 'user',
        },
      },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
      {
        $addFields: {
          effectiveQuota: {
            $ifNull: [
              '$customQuota',
              { $cond: [{ $eq: ['$user.accountType', 'Pro'] }, proQuota, plusQuota] },
            ],
          },
        },
      },
      {
        $group: {
          _id: null,
          totalUsage: { $sum: '$usage' },
          totalQuota: { $sum: '$effectiveQuota' },
          quotaBreaches: {
            $sum: {
              $cond: [{ $gt: ['$usage', '$effectiveQuota'] }, 1, 0],
            },
          },
        },
      },
    ]);

    const totals = totalsAgg[0] || { totalUsage: 0, totalQuota: 0, quotaBreaches: 0 };

    const tiers = await User.aggregate([
      {
        $lookup: {
          from: monthlyUsagesCollection,
          localField: '_id',
          foreignField: 'user',
          as: 'monthlyUsages',
        },
      },
      {
        $addFields: {
          currentMonthUsage: {
            $arrayElemAt: [
              {
                $filter: {
                  input: '$monthlyUsages',
                  as: 'mu',
                  cond: { $eq: ['$$mu.month', currentMonth] },
                },
              },
              0,
            ],
          },
        },
      },
      {
        $addFields: {
          usage: { $ifNull: ['$currentMonthUsage.usage', 0] },
          quota: {
            $ifNull: [
              '$currentMonthUsage.customQuota',
              { $cond: [{ $eq: ['$accountType', 'Pro'] }, proQuota, plusQuota] },
            ],
          },
        },
      },
      {
        $group: {
          _id: '$accountType',
          users: { $sum: 1 },
          usage: { $sum: '$usage' },
          quota: { $sum: '$quota' },
        },
      },
      { $sort: { _id: 1 } },
    ]);

    const topUsers = await MonthlyUsage.aggregate([
      { $match: { month: currentMonth } },
      {
        $lookup: {
          from: usersCollection,
          localField: 'user',
          foreignField: '_id',
          as: 'user',
        },
      },
      { $unwind: '$user' },
      {
        $addFields: {
          quota: {
            $ifNull: [
              '$customQuota',
              { $cond: [{ $eq: ['$user.accountType', 'Pro'] }, proQuota, plusQuota] },
            ],
          },
        },
      },
      {
        $project: {
          userId: '$user._id',
          name: '$user.name',
          email: '$user.email',
          accountType: '$user.accountType',
          usage: '$usage',
          quota: '$quota',
        },
      },
      { $sort: { usage: -1 } },
      { $limit: 10 },
    ]);

    const overQuota = await MonthlyUsage.aggregate([
      { $match: { month: currentMonth } },
      {
        $lookup: {
          from: usersCollection,
          localField: 'user',
          foreignField: '_id',
          as: 'user',
        },
      },
      { $unwind: '$user' },
      {
        $addFields: {
          quota: {
            $ifNull: [
              '$customQuota',
              { $cond: [{ $eq: ['$user.accountType', 'Pro'] }, proQuota, plusQuota] },
            ],
          },
        },
      },
      { $match: { $expr: { $gt: ['$usage', '$quota'] } } },
      {
        $project: {
          userId: '$user._id',
          name: '$user.name',
          email: '$user.email',
          accountType: '$user.accountType',
          usage: '$usage',
          quota: '$quota',
        },
      },
      { $sort: { usage: -1 } },
      { $limit: 10 },
    ]);

    return res.status(200).json({
      month: currentMonth,
      totals,
      tiers: tiers.map((tier) => ({
        accountType: tier._id ?? 'Unknown',
        users: tier.users,
        usage: tier.usage,
        quota: tier.quota,
      })),
      topUsers,
      overQuota,
    });
  } catch (error) {
    logger.error('[AdminController.getUsageSummary] Error fetching usage summary:', error);
    return res.status(500).json({ message: 'Error fetching usage summary' });
  }
};

const searchEntraPrincipals = async (req, res) => {
  try {
    const query = typeof req.query.query === 'string' ? req.query.query.trim() : '';
    const type = typeof req.query.type === 'string' ? req.query.type.trim() : 'all';
    const limit = Math.min(Math.max(1, parseInt(req.query.limit, 10) || 10), 50);

    if (!query || query.length < 2) {
      return res.status(400).json({
        message: 'Query must be at least 2 characters long',
      });
    }

    if (!['all', 'users', 'groups'].includes(type)) {
      return res.status(400).json({
        message: 'Invalid type value',
      });
    }

    const authContext = getEntraAuthContext(req);
    if (!authContext) {
      return res.status(403).json({
        message: 'Entra ID directory access requires OpenID authentication and token reuse.',
      });
    }

    const results = await searchEntraIdPrincipals(
      authContext.accessToken,
      authContext.sub,
      query,
      type,
      limit,
    );

    return res.status(200).json({
      query,
      type,
      limit,
      results,
      count: results.length,
      sources: {
        entra: results.length,
      },
    });
  } catch (error) {
    logger.error(
      '[AdminController.searchEntraPrincipals] Error searching Entra principals:',
      error,
    );
    return res.status(500).json({ message: 'Error searching Entra principals' });
  }
};

const importEntraGroups = async (req, res) => {
  try {
    const requestedGroups = req.body?.groups;
    const groups = Array.isArray(requestedGroups)
      ? requestedGroups
      : [req.body?.group].filter(Boolean);

    if (!groups.length) {
      return res.status(400).json({ message: 'No groups provided' });
    }

    const authContext = getEntraAuthContext(req);
    if (!authContext) {
      return res.status(403).json({
        message: 'Entra ID directory access requires OpenID authentication and token reuse.',
      });
    }

    const imported = [];
    const failed = [];

    for (const group of groups) {
      if (
        group?.type !== PrincipalType.GROUP ||
        group?.source !== 'entra' ||
        !group?.idOnTheSource ||
        !group?.name
      ) {
        failed.push({
          idOnTheSource: group?.idOnTheSource,
          name: group?.name,
          error: 'Invalid group payload',
        });
        continue;
      }

      try {
        const groupId = await ensureGroupPrincipalExists(
          {
            type: PrincipalType.GROUP,
            source: 'entra',
            idOnTheSource: group.idOnTheSource,
            name: group.name,
            email: group.email,
            description: group.description,
          },
          authContext,
        );

        const groupDoc = await Group.findById(groupId)
          .select('name idOnTheSource memberIds')
          .lean();

        imported.push({
          id: groupId,
          name: groupDoc?.name ?? group.name,
          idOnTheSource: groupDoc?.idOnTheSource ?? group.idOnTheSource,
          memberCount: Array.isArray(groupDoc?.memberIds) ? groupDoc.memberIds.length : 0,
        });
      } catch (error) {
        failed.push({
          idOnTheSource: group?.idOnTheSource,
          name: group?.name,
          error: error.message,
        });
      }
    }

    return res.status(200).json({ imported, failed });
  } catch (error) {
    logger.error('[AdminController.importEntraGroups] Error importing Entra groups:', error);
    return res.status(500).json({ message: 'Error importing Entra groups' });
  }
};

const syncEntraGroupMembers = async (req, res) => {
  try {
    const { groupId } = req.params;

    if (!groupId) {
      return res.status(400).json({ message: 'Group ID is required' });
    }

    const authContext = getEntraAuthContext(req);
    if (!authContext) {
      return res.status(403).json({
        message: 'Entra ID directory access requires OpenID authentication and token reuse.',
      });
    }

    const query = [{ idOnTheSource: groupId }];
    if (mongoose.isValidObjectId(groupId)) {
      query.push({ _id: groupId });
    }

    const group = await Group.findOne({ $or: query })
      .select('name email description idOnTheSource source memberIds')
      .lean();

    if (!group) {
      return res.status(404).json({ message: 'Group not found' });
    }

    if (group.source !== 'entra' || !group.idOnTheSource) {
      return res.status(400).json({ message: 'Group is not an Entra-synced group' });
    }

    const updatedGroupId = await ensureGroupPrincipalExists(
      {
        type: PrincipalType.GROUP,
        source: 'entra',
        idOnTheSource: group.idOnTheSource,
        name: group.name,
        email: group.email,
        description: group.description,
      },
      authContext,
    );

    const updatedGroup = await Group.findById(updatedGroupId).select('memberIds').lean();

    return res.status(200).json({
      groupId: updatedGroupId,
      memberCount: Array.isArray(updatedGroup?.memberIds) ? updatedGroup.memberIds.length : 0,
    });
  } catch (error) {
    logger.error('[AdminController.syncEntraGroupMembers] Error syncing Entra group:', error);
    return res.status(500).json({ message: 'Error syncing Entra group' });
  }
};

/**
 * Bulk reset usage for multiple users
 * POST /api/admin/users/bulk/reset-usage
 * Body: { userIds: string[] }
 */
const bulkResetUsage = async (req, res) => {
  try {
    const { userIds } = req.body;

    if (!Array.isArray(userIds) || userIds.length === 0) {
      return res.status(400).json({ message: 'userIds array is required' });
    }

    if (userIds.length > 100) {
      return res.status(400).json({ message: 'Maximum 100 users per bulk operation' });
    }

    const resetBy = buildResetByActor(req);
    const results = {
      success: 0,
      failed: 0,
      errors: [],
    };

    for (const userId of userIds) {
      try {
        const user = await User.findById(userId, 'email name username preferredLanguage').lean();
        if (!user) {
          results.failed += 1;
          results.errors.push({ userId, error: 'User not found' });
          continue;
        }

        const { previousUsage, monthGrossBeforeReset, month } = await resetUsage(userId, {
          resetBy,
        });

        auditUsageReset(req, {
          targetUserId: userId,
          previousUsage,
          monthGrossBeforeReset,
          month,
        });

        await notifyUserOfUsageReset({
          user,
          actor: resetBy,
          previousUsage,
        });

        results.success += 1;
      } catch (error) {
        results.failed += 1;
        results.errors.push({ userId, error: error.message });
      }
    }

    logger.info(
      `[AdminController.bulkResetUsage] Bulk reset completed: ${results.success} success, ${results.failed} failed`,
    );

    return res.status(200).json({
      message: `Reset usage for ${results.success} users`,
      results,
    });
  } catch (error) {
    logger.error('[AdminController.bulkResetUsage] Error:', error);
    return res.status(500).json({ message: 'Error performing bulk reset' });
  }
};

/**
 * Bulk ban multiple users
 * POST /api/admin/users/bulk/ban
 * Body: { userIds: string[], duration?: number }
 */
const bulkBanUsers = async (req, res) => {
  try {
    const { userIds, duration } = req.body;

    if (!Array.isArray(userIds) || userIds.length === 0) {
      return res.status(400).json({ message: 'userIds array is required' });
    }

    if (userIds.length > 100) {
      return res.status(400).json({ message: 'Maximum 100 users per bulk operation' });
    }

    const expiresAt = duration ? new Date(Date.now() + duration * 60 * 1000) : null;
    const results = {
      success: 0,
      failed: 0,
      errors: [],
    };

    for (const userId of userIds) {
      try {
        const user = await User.findById(userId);
        if (!user) {
          results.failed++;
          results.errors.push({ userId, error: 'User not found' });
          continue;
        }

        if (user.role === 'ADMIN') {
          results.failed++;
          results.errors.push({ userId, error: 'Cannot ban admin users' });
          continue;
        }

        await updateUser(userId, {
          banned: true,
          banExpiresAt: expiresAt,
        });
        await deleteAllUserSessions(userId);
        results.success++;
      } catch (error) {
        results.failed++;
        results.errors.push({ userId, error: error.message });
      }
    }

    logger.info(
      `[AdminController.bulkBanUsers] Bulk ban completed: ${results.success} success, ${results.failed} failed`,
    );

    return res.status(200).json({
      message: `Banned ${results.success} users`,
      results,
    });
  } catch (error) {
    logger.error('[AdminController.bulkBanUsers] Error:', error);
    return res.status(500).json({ message: 'Error performing bulk ban' });
  }
};

/**
 * Bulk unban multiple users
 * POST /api/admin/users/bulk/unban
 * Body: { userIds: string[] }
 */
const bulkUnbanUsers = async (req, res) => {
  try {
    const { userIds } = req.body;

    if (!Array.isArray(userIds) || userIds.length === 0) {
      return res.status(400).json({ message: 'userIds array is required' });
    }

    if (userIds.length > 100) {
      return res.status(400).json({ message: 'Maximum 100 users per bulk operation' });
    }

    const results = {
      success: 0,
      failed: 0,
      errors: [],
    };

    for (const userId of userIds) {
      try {
        await updateUser(userId, {
          banned: false,
          banExpiresAt: null,
        });
        results.success++;
      } catch (error) {
        results.failed++;
        results.errors.push({ userId, error: error.message });
      }
    }

    logger.info(
      `[AdminController.bulkUnbanUsers] Bulk unban completed: ${results.success} success, ${results.failed} failed`,
    );

    return res.status(200).json({
      message: `Unbanned ${results.success} users`,
      results,
    });
  } catch (error) {
    logger.error('[AdminController.bulkUnbanUsers] Error:', error);
    return res.status(500).json({ message: 'Error performing bulk unban' });
  }
};

/**
 * Get all imported groups (groups synced from Entra)
 * GET /api/admin/groups
 */
const getImportedGroups = async (req, res) => {
  try {
    const groups = await Group.find({ source: 'entra' })
      .select('name description email memberIds idOnTheSource updatedAt createdAt')
      .sort({ name: 1 })
      .lean();

    return res.status(200).json({
      groups: groups.map((g) => ({
        _id: g._id,
        name: g.name,
        description: g.description,
        email: g.email,
        idOnTheSource: g.idOnTheSource,
        memberCount: Array.isArray(g.memberIds) ? g.memberIds.length : 0,
        lastSynced: g.updatedAt,
        createdAt: g.createdAt,
      })),
    });
  } catch (error) {
    logger.error('[AdminController.getImportedGroups] Error:', error);
    return res.status(500).json({ message: 'Error fetching imported groups' });
  }
};

/**
 * Get security overview metrics
 * GET /api/admin/security/overview
 *
 * Bans in LibreChat are stored in a Keyv cache (MongoDB 'logs' collection)
 * with namespace 'ban'. Keys are either user IDs or IP addresses.
 *
 * Note: 2FA/MFA is handled at the Entra ID level for enterprise users,
 * so we don't track it at the application level.
 */
const getSecurityOverview = async (_req, res) => {
  try {
    const totalUsers = await User.countDocuments({});

    // Query the logs collection for active bans (namespace: 'ban')
    // Keyv stores entries with key format: "keyv:ban:${userId}" and value containing expiresAt
    const db = mongoose.connection.db;
    const logsCollection = db.collection('logs');

    const now = Date.now();
    const banEntries = await logsCollection
      .find({
        key: { $regex: /^keyv:ban:/ },
      })
      .toArray();

    // Filter for active bans (not expired) and extract user IDs (not IPs)
    const activeBans = [];
    for (const entry of banEntries) {
      try {
        const value = typeof entry.value === 'string' ? JSON.parse(entry.value) : entry.value;
        // Check if ban is still active
        if (value && value.expiresAt && value.expiresAt > now) {
          // Extract the ID from the key (format: keyv:ban:userId)
          const id = entry.key.replace('keyv:ban:', '');
          // Skip IP addresses (contain dots or colons)
          if (!id.includes('.') && !id.includes(':')) {
            activeBans.push({
              odId: id,
              expiresAt: value.expiresAt,
              duration: value.duration,
              type: value.type,
            });
          }
        }
      } catch (_e) {
        // Skip malformed entries
      }
    }

    // Look up user details for banned user IDs
    const bannedUserIds = activeBans.map((b) => b.odId);
    const bannedUsersData =
      bannedUserIds.length > 0
        ? await User.find({ _id: { $in: bannedUserIds } })
            .select('name email username')
            .lean()
        : [];

    // Create a map for quick lookup
    const userMap = new Map(bannedUsersData.map((u) => [u._id.toString(), u]));

    // Build the banned users list with user details
    const bannedUsers = activeBans
      .map((ban) => {
        const user = userMap.get(ban.odId);
        if (!user) return null;
        return {
          _id: user._id,
          name: user.name,
          email: user.email,
          username: user.username,
          banExpires: new Date(ban.expiresAt).toISOString(),
          bannedAt: new Date(ban.expiresAt - ban.duration).toISOString(),
        };
      })
      .filter(Boolean)
      .slice(0, 100);

    return res.status(200).json({
      totalUsers,
      bannedUsersCount: bannedUsers.length,
      bannedUsers,
    });
  } catch (error) {
    logger.error('[AdminController.getSecurityOverview] Error:', error);
    return res.status(500).json({ message: 'Error fetching security overview' });
  }
};

/**
 * Get members of an imported group
 * GET /api/admin/groups/:groupId/members
 */
const getGroupMembers = async (req, res) => {
  try {
    const { groupId } = req.params;

    if (!groupId) {
      return res.status(400).json({ message: 'groupId is required' });
    }

    // Try to find by MongoDB _id or idOnTheSource
    const groupQuery = [{ idOnTheSource: groupId }];
    if (mongoose.isValidObjectId(groupId)) {
      groupQuery.push({ _id: groupId });
    }

    const group = await Group.findOne({ $or: groupQuery })
      .select('name description email memberIds idOnTheSource source updatedAt')
      .lean();

    if (!group) {
      return res.status(404).json({ message: 'Group not found' });
    }

    const memberIds = Array.isArray(group.memberIds) ? group.memberIds : [];

    // memberIds contain idOnTheSource values, find matching users
    const users = await User.find({
      idOnTheSource: { $in: memberIds },
    })
      .select('name email avatar idOnTheSource username')
      .lean();

    return res.status(200).json({
      group: {
        _id: group._id,
        name: group.name,
        description: group.description,
        email: group.email,
        idOnTheSource: group.idOnTheSource,
        lastSynced: group.updatedAt,
      },
      members: users.map((u) => ({
        _id: u._id,
        name: u.name,
        email: u.email,
        avatar: u.avatar,
        username: u.username,
      })),
      totalMembers: memberIds.length,
      resolvedMembers: users.length,
    });
  } catch (error) {
    logger.error('[AdminController.getGroupMembers] Error:', error);
    return res.status(500).json({ message: 'Error fetching group members' });
  }
};

/**
 * Get FinOps overview - financial metrics and cost breakdowns
 * GET /api/admin/finops/overview
 *
 * Converts token usage to CAD using model pricing rates.
 * tokenValue is stored in credits (1M credits = $1 CAD).
 */
const getFinOpsOverview = async (req, res) => {
  try {
    const workspace = await getFinOpsWorkspace(req.query, new Date(), req.adminRequestSignal);
    return res.status(200).json(workspace);
  } catch (error) {
    if (error instanceof RangeError) {
      return res.status(400).json({ message: error.message });
    }
    if (isRequestAbort(error)) {
      logger.warn('[AdminController.getFinOpsOverview] Request aborted by the client');
      return res.status(499).end();
    }
    logger.error('[AdminController.getFinOpsOverview] Error:', error);
    return res.status(500).json({ message: 'Error fetching FinOps overview' });
  }
};

const getOptionalOverviewData = async (operation, label) => {
  try {
    return await operation();
  } catch {
    logger.warn(`[AdminController.getAnalyticsOverview] ${label} unavailable`);
    return null;
  }
};

const getAggregateAnalyticsOverview = async (req, res) => {
  try {
    const [overview, limitPressure, retention] = await Promise.all([
      getAdminOverview(req.query, new Date(), req.adminRequestSignal),
      getOptionalOverviewData(async () => {
        await prepareNovaProxyAuth(req, generateToken);
        return getNovaFinOpsLimitPressure(req);
      }, 'Limit pressure'),
      getOptionalOverviewData(() => getRetentionOverview(), 'Retention status'),
    ]);
    return res.status(200).json({ ...overview, limitPressure, retention });
  } catch (error) {
    if (error instanceof RangeError) {
      return res.status(400).json({ message: error.message });
    }
    if (isRequestAbort(error)) {
      logger.warn('[AdminController.getAnalyticsOverview] Request aborted by the client');
      return res.status(499).end();
    }
    if (isMongoTimeout(error)) {
      logger.warn('[AdminController.getAnalyticsOverview] Analytics query timed out', {
        code: error.code,
        codeName: error.codeName,
      });
      return res.status(504).json({ message: 'Error fetching analytics overview' });
    }
    logger.error('[AdminController.getAnalyticsOverview] Error fetching analytics', error);
    return res.status(500).json({ message: 'Error fetching analytics overview' });
  }
};

const getUsageLimits = async (req, res) => {
  try {
    return res.status(200).json(await getAdminUsageLimits(req, req.query));
  } catch (error) {
    if (error?.name === 'ZodError') {
      return res.status(400).json({ message: 'Invalid usage limits request' });
    }
    if (error instanceof NovaFinOpsLimitPressureError) {
      return res.status(error.statusCode).json(error.body);
    }
    logger.error('[AdminController.getUsageLimits] Error fetching usage limits', error);
    return res.status(500).json({ message: 'Error fetching usage limits' });
  }
};

module.exports = {
  getUsers,
  getUser,
  revokeUserSessions,
  resetUserTwoFactor,
  banUser,
  unbanUser,
  resetUsage: resetUserUsage,
  resetAllUsage,
  setCustomQuota: setUserCustomQuota,
  setUserAccountType,
  getOverview,
  getUsageSummary,
  getUsageLimits,
  getAnalyticsOverview: getAggregateAnalyticsOverview,
  searchEntraPrincipals,
  importEntraGroups,
  syncEntraGroupMembers,
  bulkResetUsage,
  bulkBanUsers,
  bulkUnbanUsers,
  getImportedGroups,
  getGroupMembers,
  getSecurityOverview,
  getFinOpsOverview,
};
