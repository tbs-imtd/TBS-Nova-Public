const mongoose = require('mongoose');
const {
  addNovaCalendarDays,
  adminUsageLimitsResponseSchema,
  getNovaBusinessDateKey,
  getNovaBusinessDayEnd,
  getNovaBusinessDayProgress,
  getNovaBusinessDayStart,
  getNovaBusinessMonth,
  getNovaMonthEndDate,
  isNovaBusinessDay,
} = require('librechat-data-provider');
const { Transaction, UsageResetLog } = require('~/db/models');
const {
  getNovaFinOpsLimitPressureRoster,
} = require('~/server/services/NovaFinOpsLimitPressureService');

const AGGREGATE_MAX_TIME_MS = 6_000;
const NOVA_TIME_ZONE = 'America/Toronto';

const getUtilizationPercent = (usageCredits, budgetCredits) => {
  if (budgetCredits == null) {
    return null;
  }
  if (budgetCredits === 0) {
    return 100;
  }
  return (usageCredits / budgetCredits) * 100;
};

const getPaceStatus = (utilizationPercent) => {
  if (utilizationPercent == null) {
    return 'unlimited';
  }
  if (utilizationPercent >= 100) {
    return 'at_risk';
  }
  if (utilizationPercent >= 80) {
    return 'watch';
  }
  return 'on_track';
};

const getBusinessProgress = (now) => {
  const month = getNovaBusinessMonth(now);
  const currentDayProgress = getNovaBusinessDayProgress(now);
  const todayEligible = isNovaBusinessDay(month.currentDate);
  const businessDaysElapsed = Math.max(
    0,
    month.businessDaysElapsed - (todayEligible ? 1 : 0) + currentDayProgress,
  );
  return {
    ...month,
    businessDaysElapsed,
    businessDaysRemaining: Math.max(0, month.businessDaysInMonth - businessDaysElapsed),
  };
};

const projectUsage = (usageCredits, progress) => {
  if (progress.businessDaysElapsed <= 0) {
    return usageCredits;
  }
  return Math.max(
    usageCredits,
    (usageCredits / progress.businessDaysElapsed) * progress.businessDaysInMonth,
  );
};

const getCumulativeUsage = ({ isFuture, scale, point, currentDate, organizationUsage }) => {
  if (isFuture) {
    return organizationUsage;
  }
  if (scale > 0) {
    return point.cumulativeUsageCredits * scale;
  }
  return point.date === currentDate ? organizationUsage : 0;
};

const getMonthRange = (month) => {
  const monthStart = `${month}-01`;
  const monthEnd = getNovaMonthEndDate(monthStart);
  return {
    monthStart,
    monthEnd,
    start: getNovaBusinessDayStart(monthStart),
    end: getNovaBusinessDayEnd(monthEnd),
  };
};

const getRecordedUsageByDate = async (month, signal) => {
  const range = getMonthRange(month);
  const aggregateOptions = {
    allowDiskUse: true,
    maxTimeMS: AGGREGATE_MAX_TIME_MS,
    ...(signal ? { signal } : {}),
  };
  const [usageRows, resetRows] = await Promise.all([
    Transaction.aggregate(
      [
        { $match: { createdAt: { $gte: range.start, $lte: range.end }, tokenValue: { $lt: 0 } } },
        {
          $group: {
            _id: {
              $dateToString: {
                date: '$createdAt',
                format: '%Y-%m-%d',
                timezone: NOVA_TIME_ZONE,
              },
            },
            usageCredits: { $sum: { $abs: '$tokenValue' } },
          },
        },
      ],
      aggregateOptions,
    ),
    UsageResetLog.aggregate(
      [
        { $match: { month } },
        {
          $group: {
            _id: {
              $dateToString: {
                date: '$createdAt',
                format: '%Y-%m-%d',
                timezone: NOVA_TIME_ZONE,
              },
            },
            resetCredits: { $sum: '$previousUsage' },
          },
        },
      ],
      aggregateOptions,
    ),
  ]);

  return {
    range,
    usageByDate: new Map(usageRows.map((row) => [row._id, Math.max(0, row.usageCredits ?? 0)])),
    resetByDate: new Map(resetRows.map((row) => [row._id, Math.max(0, row.resetCredits ?? 0)])),
  };
};

const buildTrend = async (month, organization, now, progress, signal) => {
  const { range, usageByDate, resetByDate } = await getRecordedUsageByDate(month, signal);
  const currentDate = getNovaBusinessDateKey(now);
  const rawPoints = [];
  let cumulative = 0;
  let date = range.monthStart;

  while (date <= range.monthEnd) {
    const isFuture = date > currentDate;
    const dailyUsage = isFuture ? 0 : (usageByDate.get(date) ?? 0);
    const resetUsage = isFuture ? 0 : (resetByDate.get(date) ?? 0);
    cumulative = Math.max(0, cumulative + dailyUsage - resetUsage);
    rawPoints.push({ date, dailyUsageCredits: dailyUsage, cumulativeUsageCredits: cumulative });
    date = addNovaCalendarDays(date, 1);
  }

  const currentPoint = rawPoints.findLast((point) => point.date <= currentDate);
  const scale = currentPoint?.cumulativeUsageCredits
    ? organization.usageCredits / currentPoint.cumulativeUsageCredits
    : 0;
  let businessDays = 0;
  return rawPoints.map((point) => {
    if (isNovaBusinessDay(point.date)) {
      businessDays += 1;
    }
    const isFuture = point.date > currentDate;
    const cumulativeUsageCredits = getCumulativeUsage({
      isFuture,
      scale,
      point,
      currentDate,
      organizationUsage: organization.usageCredits,
    });
    const safePaceCredits =
      organization.budgetCredits == null
        ? null
        : (organization.budgetCredits * businessDays) / progress.businessDaysInMonth;
    return {
      date: point.date,
      dailyUsageCredits: isFuture || scale <= 0 ? 0 : point.dailyUsageCredits * scale,
      cumulativeUsageCredits,
      safePaceCredits,
    };
  });
};

const getLastActiveByUser = async (users, signal) => {
  const userIds = users
    .filter((user) => mongoose.isValidObjectId(user.userId))
    .map((user) => new mongoose.Types.ObjectId(user.userId));
  if (userIds.length === 0) {
    return new Map();
  }

  const rows = await Transaction.aggregate(
    [
      { $match: { user: { $in: userIds } } },
      { $sort: { user: 1, createdAt: -1 } },
      { $group: { _id: '$user', lastActiveAt: { $first: '$createdAt' } } },
    ],
    {
      allowDiskUse: true,
      maxTimeMS: AGGREGATE_MAX_TIME_MS,
      ...(signal ? { signal } : {}),
    },
  );
  return new Map(rows.map((row) => [String(row._id), row.lastActiveAt.toISOString()]));
};

const getAdminUsageLimits = async (req, query, options = {}) => {
  const now = options.now?.() ?? new Date();
  const progress = getBusinessProgress(now);
  const rosterPromise = getNovaFinOpsLimitPressureRoster(req, query);
  const roster = await rosterPromise;
  const signal = req.adminRequestSignal;
  const [trend, lastActiveByUser] = await Promise.all([
    buildTrend(roster.month, roster.organization, now, progress, signal),
    getLastActiveByUser(roster.users, signal),
  ]);
  const projectedUsageCredits = projectUsage(roster.organization.usageCredits, progress);
  const projectedUtilizationPercent = getUtilizationPercent(
    projectedUsageCredits,
    roster.organization.budgetCredits,
  );
  const users = roster.users.map((user) => {
    const projectedUserUsage = projectUsage(user.usageCredits, progress);
    return {
      ...user,
      projectedUsageCredits: projectedUserUsage,
      projectedUtilizationPercent: getUtilizationPercent(projectedUserUsage, user.budgetCredits),
      lastActiveAt: lastActiveByUser.get(user.userId) ?? null,
    };
  });

  return adminUsageLimitsResponseSchema.parse({
    ...roster,
    users,
    forecast: {
      projectedUsageCredits,
      projectedUtilizationPercent,
      businessDaysElapsed: progress.businessDaysElapsed,
      businessDaysRemaining: progress.businessDaysRemaining,
      businessDaysInMonth: progress.businessDaysInMonth,
      resetDate: addNovaCalendarDays(getNovaMonthEndDate(progress.currentDate), 1),
      paceStatus: getPaceStatus(projectedUtilizationPercent),
    },
    trend,
  });
};

module.exports = {
  AGGREGATE_MAX_TIME_MS,
  getAdminUsageLimits,
};
