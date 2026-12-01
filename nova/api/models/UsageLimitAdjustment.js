const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const { User, UsageLimitAdjustment } = require('~/db/models');
const {
  getQuotaForAccountType,
  getMonthlyUsageSummary,
  releaseSelfServiceUsageReset,
  reserveSelfServiceUsageReset,
  resetUsage,
  setCustomQuota,
} = require('~/models/MonthlyUsage');
const {
  getUsageLimitAdjustmentConfig,
} = require('~/server/services/UsageLimitAdjustmentConfigService');

class UsageLimitAdjustmentError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}

const getFailureCode = (error) =>
  error instanceof UsageLimitAdjustmentError ? error.code : 'internal_error';

// Only explicit rejection proves a write did not apply. Transport, timeout, and
// write-concern failures can arrive after MongoDB has already persisted it.
const isDefiniteRejection = (error) =>
  error instanceof UsageLimitAdjustmentError ||
  error instanceof mongoose.Error.ValidationError ||
  (error instanceof mongoose.mongo.MongoServerError && [121, 11000].includes(error.code));

const markFailed = async (adjustmentId, error) => {
  await UsageLimitAdjustment.findByIdAndUpdate(adjustmentId, {
    $set: {
      outcome: 'failed',
      failureCode: getFailureCode(error),
    },
  });
};

const upgradePlusAccount = async (userId) => {
  const updatedUser = await User.findOneAndUpdate(
    { _id: userId, accountType: 'Plus' },
    { $set: { accountType: 'Pro' } },
    { new: true },
  )
    .select('accountType updatedAt')
    .lean();

  if (!updatedUser) {
    throw new UsageLimitAdjustmentError('upgrade_not_available', 409);
  }

  return updatedUser;
};

const applyUsageLimitAdjustment = async ({
  userId,
  req,
  resetUsage: shouldResetUsage,
  upgradeToPro,
  justification,
}) => {
  const [user, previousSummary, config] = await Promise.all([
    User.findById(userId, 'accountType').lean(),
    getMonthlyUsageSummary({ userId, req }),
    getUsageLimitAdjustmentConfig(),
  ]);

  if (!user) {
    throw new UsageLimitAdjustmentError('user_not_found', 404);
  }

  const previousAccountType = user.accountType ?? 'Plus';
  const adjustment = await UsageLimitAdjustment.create({
    user: userId,
    resetUsage: shouldResetUsage,
    upgradeToPro,
    justification,
    outcome: 'processing',
    previousAccountType,
    previousUsage: previousSummary.usage,
    previousQuota: previousSummary.quota,
  });

  let resetReserved = false;
  let usageApplied = false;
  let upgradedUser;
  try {
    if (shouldResetUsage) {
      resetReserved = await reserveSelfServiceUsageReset(userId, config.maxUsageResetsPerMonth);
      if (!resetReserved) {
        throw new UsageLimitAdjustmentError('monthly_reset_limit_reached', 409);
      }
    }

    let accountType = previousAccountType;
    if (upgradeToPro) {
      upgradedUser = await upgradePlusAccount(userId);
      accountType = upgradedUser.accountType;
    }

    const quota = upgradeToPro ? getQuotaForAccountType('Pro') : undefined;
    // Keep the quota and reset in one document write so neither can partially apply.
    if (shouldResetUsage) {
      await resetUsage(userId, quota);
    } else if (upgradeToPro) {
      await setCustomQuota(userId, quota);
    }
    usageApplied = true;

    const newSummary = await getMonthlyUsageSummary({ userId, req });
    await UsageLimitAdjustment.findByIdAndUpdate(adjustment._id, {
      $set: {
        outcome: 'applied',
        newAccountType: accountType,
        newUsage: newSummary.usage,
        newQuota: newSummary.quota,
        appliedAt: new Date(),
      },
    });

    return {
      accountType,
      balance: {
        ...newSummary,
        usageResetLimit: config.maxUsageResetsPerMonth,
      },
    };
  } catch (error) {
    // A summary/audit failure must not label an already-applied change as failed.
    if (usageApplied || !isDefiniteRejection(error)) {
      logger.error(
        '[usageLimitAdjustment] Applied or uncertain change requires audit reconciliation',
        {
          adjustmentId: adjustment._id.toString(),
        },
      );
      throw error;
    }
    try {
      if (upgradedUser) {
        const rollback = await User.updateOne(
          { _id: userId, accountType: 'Pro', updatedAt: upgradedUser.updatedAt },
          { $set: { accountType: previousAccountType } },
        );
        if (rollback.matchedCount !== 1) {
          throw new Error('Account changed before adjustment rollback');
        }
      }
      if (resetReserved) {
        await releaseSelfServiceUsageReset(userId);
      }
      await markFailed(adjustment._id, error);
    } catch {
      // Retain processing status when compensation cannot be confirmed.
      logger.error('[usageLimitAdjustment] Failed change requires audit reconciliation', {
        adjustmentId: adjustment._id.toString(),
      });
    }
    throw error;
  }
};

module.exports = {
  UsageLimitAdjustmentError,
  applyUsageLimitAdjustment,
};
