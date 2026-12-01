const { resolveReasoningProfile } = require('librechat-data-provider');
const { MonthlyUsage, User, Transaction, Message, Conversation } = require('~/db/models');
const { resolvePublishedFinOpsEnvelope } = require('~/server/services/FinOpsEnvelopeService');

const DEFAULT_PLUS_QUOTA = 10_000_000;
const DEFAULT_PRO_QUOTA = 50_000_000;
const MAX_BREAKDOWN_ENTRIES = 5;
const UNATTRIBUTED_KEY = 'unattributed';
const AUTO_KEY = 'auto';
const OTHER_KEY = 'other';

const getCurrentMonth = () => new Date().toISOString().slice(0, 7);

const getCurrentMonthStart = () => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
};

const getUsagePeriodStart = (record) => {
  const resetCount = Number(record?.selfServiceResetCount ?? 0);
  const lastResetDate = record?.lastResetDate == null ? null : new Date(record.lastResetDate);
  if (resetCount > 0 && lastResetDate != null && Number.isFinite(lastResetDate.getTime())) {
    return lastResetDate;
  }

  return getCurrentMonthStart();
};

const normalizeBreakdownModel = (transaction) => {
  const rawModel = transaction.billingModelId ?? transaction.model;
  if (typeof rawModel !== 'string' || rawModel.trim() === '') {
    return UNATTRIBUTED_KEY;
  }

  const segments = rawModel.trim().toLowerCase().split('/');
  return segments[segments.length - 1] || UNATTRIBUTED_KEY;
};

const normalizeReasoningEffort = (metadata) => {
  const rawEffort =
    metadata?.reasoningDebug?.effort ??
    metadata?.forwardedReasoning?.reasoning?.effort ??
    metadata?.forwardedReasoning?.reasoning_effort;
  if (typeof rawEffort !== 'string' || rawEffort.trim() === '') {
    return UNATTRIBUTED_KEY;
  }

  return rawEffort.trim().toLowerCase();
};

const normalizeConversationReasoningEffort = (conversation) => {
  if (!conversation) {
    return UNATTRIBUTED_KEY;
  }

  const rawEffort = conversation.reasoning_effort;
  if (typeof rawEffort === 'string') {
    return rawEffort.trim().toLowerCase() || AUTO_KEY;
  }

  const profile = resolveReasoningProfile({
    endpoint: conversation.endpoint,
    model: conversation.model,
  });
  return profile?.profile?.kind === 'openai' ? AUTO_KEY : UNATTRIBUTED_KEY;
};

const getTransactionCredits = (transaction) => {
  if (transaction.userCredits != null) {
    const userCredits = Number(transaction.userCredits);
    if (Number.isFinite(userCredits) && userCredits >= 0) {
      return userCredits;
    }
  }

  const tokenValue = Number(transaction.tokenValue);
  return Number.isFinite(tokenValue) ? Math.abs(tokenValue) : 0;
};

const incrementBreakdown = (breakdown, key, credits) => {
  if (!(credits > 0)) {
    return;
  }
  breakdown.set(key, (breakdown.get(key) ?? 0) + credits);
};

const collapseBreakdown = (breakdown, totalCredits) => {
  const sorted = [...breakdown.entries()].sort((left, right) => right[1] - left[1]);
  let entries = sorted;
  if (sorted.length > MAX_BREAKDOWN_ENTRIES) {
    const visible = sorted.slice(0, MAX_BREAKDOWN_ENTRIES - 1);
    const otherCredits = sorted
      .slice(MAX_BREAKDOWN_ENTRIES - 1)
      .reduce((total, [, credits]) => total + credits, 0);
    entries = [...visible, [OTHER_KEY, otherCredits]];
  }

  return entries.map(([key, credits]) => ({
    key,
    credits,
    percentage: totalCredits > 0 ? (credits / totalCredits) * 100 : 0,
  }));
};

const getMonthlyUsageBreakdown = async ({ userId, periodStart, currentUsage }) => {
  const transactions = await Transaction.find({
    user: userId,
    createdAt: { $gte: periodStart },
    tokenType: { $ne: 'credits' },
    $or: [{ userCredits: { $gt: 0 } }, { tokenValue: { $lt: 0 } }],
  })
    .select('billingModelId model messageId conversationId tokenType tokenValue userCredits')
    .lean();

  const byModel = new Map();
  const byTokenType = new Map();
  const creditsByMessage = new Map();
  const conversationByMessage = new Map();
  let transactionCredits = 0;

  for (const transaction of transactions) {
    const credits = getTransactionCredits(transaction);
    if (!(credits > 0)) {
      continue;
    }

    transactionCredits += credits;
    incrementBreakdown(byModel, normalizeBreakdownModel(transaction), credits);
    incrementBreakdown(byTokenType, transaction.tokenType ?? UNATTRIBUTED_KEY, credits);

    const messageId = transaction.messageId;
    if (typeof messageId !== 'string' || messageId === '') {
      incrementBreakdown(creditsByMessage, UNATTRIBUTED_KEY, credits);
      continue;
    }
    incrementBreakdown(creditsByMessage, messageId, credits);
    if (typeof transaction.conversationId === 'string' && transaction.conversationId !== '') {
      conversationByMessage.set(messageId, transaction.conversationId);
    }
  }

  const messageIds = [...creditsByMessage.keys()].filter((key) => key !== UNATTRIBUTED_KEY);
  const messages =
    messageIds.length === 0
      ? []
      : await Message.find({ user: userId.toString(), messageId: { $in: messageIds } })
          .select('messageId metadata.reasoningDebug metadata.forwardedReasoning')
          .lean();
  const effortByMessage = new Map(
    messages.map((message) => [message.messageId, normalizeReasoningEffort(message.metadata)]),
  );
  const conversationIds = [...new Set(conversationByMessage.values())];
  const conversations =
    conversationIds.length === 0
      ? []
      : await Conversation.find({
          user: userId.toString(),
          conversationId: { $in: conversationIds },
        })
          .select('conversationId endpoint model reasoning_effort')
          .lean();
  const effortByConversation = new Map(
    conversations.map((conversation) => [
      conversation.conversationId,
      normalizeConversationReasoningEffort(conversation),
    ]),
  );
  const byReasoningEffort = new Map();

  for (const [messageId, credits] of creditsByMessage) {
    let effort = effortByMessage.get(messageId) ?? UNATTRIBUTED_KEY;
    if (effort === UNATTRIBUTED_KEY) {
      const conversationId = conversationByMessage.get(messageId);
      effort = effortByConversation.get(conversationId) ?? UNATTRIBUTED_KEY;
    }
    incrementBreakdown(byReasoningEffort, effort, credits);
  }

  const normalizedCurrentUsage = Number(currentUsage);
  const usageCredits =
    Number.isFinite(normalizedCurrentUsage) && normalizedCurrentUsage > 0
      ? normalizedCurrentUsage
      : 0;
  const totalCredits = Math.max(transactionCredits, usageCredits);
  const unattributedCredits = Math.max(0, totalCredits - transactionCredits);
  if (unattributedCredits > 0) {
    incrementBreakdown(byModel, UNATTRIBUTED_KEY, unattributedCredits);
    incrementBreakdown(byReasoningEffort, UNATTRIBUTED_KEY, unattributedCredits);
    incrementBreakdown(byTokenType, UNATTRIBUTED_KEY, unattributedCredits);
  }

  return {
    periodStart: periodStart.toISOString(),
    totalCredits,
    byModel: collapseBreakdown(byModel, totalCredits),
    byReasoningEffort: collapseBreakdown(byReasoningEffort, totalCredits),
    byTokenType: collapseBreakdown(byTokenType, totalCredits),
  };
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

const getOrganizationUsage = async () => {
  const [summary] = await MonthlyUsage.aggregate([
    { $match: { month: getCurrentMonth() } },
    { $group: { _id: null, usage: { $sum: '$usage' } } },
  ]);
  return summary?.usage ?? 0;
};

const getPublishedUsageSummary = async ({ userId, req, record, includeOrganization = true }) => {
  const envelope = await resolvePublishedFinOpsEnvelope({ userId, req });
  if (!envelope) {
    return null;
  }

  const organizationUsage =
    !includeOrganization || envelope.organizationMonthlyBudgetCredits == null
      ? null
      : await getOrganizationUsage();
  const usage = record?.usage ?? 0;
  const quota = envelope.monthlyBudgetCredits;
  const organizationQuota = envelope.organizationMonthlyBudgetCredits;

  return {
    ...envelope,
    usage,
    usagePeriodStart: getUsagePeriodStart(record),
    selfServiceResetCount: record?.selfServiceResetCount ?? 0,
    quota,
    remaining: quota == null ? null : Math.max(0, quota - usage),
    usagePercentage: quota == null || quota === 0 ? null : (usage / quota) * 100,
    organization:
      organizationUsage == null
        ? null
        : {
            usage: organizationUsage,
            quota: organizationQuota,
            remaining: Math.max(0, organizationQuota - organizationUsage),
            exceeded: organizationUsage >= organizationQuota,
          },
  };
};

const getMonthlyUsageSummary = async ({ userId, req }) => {
  const { record, quota } = await ensureMonthlyUsageRecord(userId);
  const publishedSummary = await getPublishedUsageSummary({ userId, req, record });
  if (publishedSummary) {
    return publishedSummary;
  }

  const currentUsage = record?.usage ?? 0;
  return {
    source: 'legacy',
    policyVersion: null,
    currency: 'CAD',
    enforcementMode: 'legacy_estimated_ceiling',
    envelopeScope: 'legacy',
    usage: currentUsage,
    usagePeriodStart: getUsagePeriodStart(record),
    selfServiceResetCount: record?.selfServiceResetCount ?? 0,
    remaining: Math.max(0, quota - currentUsage),
    quota,
    usagePercentage: quota > 0 ? (currentUsage / quota) * 100 : 0,
    organization: null,
  };
};

const checkUsage = async ({ userId, amount, req }) => {
  const summary = await getMonthlyUsageSummary({ userId, req });
  const currentUsage = summary.usage;
  const newUsage = currentUsage + amount;

  if (summary.source === 'legacy') {
    return {
      ...summary,
      canSpend: amount <= 0 || newUsage <= summary.quota,
      currentUsage,
      newUsage,
      remaining: Math.max(0, summary.quota - newUsage),
      limitScope: newUsage > summary.quota ? 'user' : null,
    };
  }

  const userExceeded = summary.quota != null && currentUsage >= summary.quota;
  const organizationExceeded = summary.organization?.exceeded === true;
  let limitScope = null;
  if (organizationExceeded) {
    limitScope = 'organization';
  } else if (userExceeded) {
    limitScope = 'user';
  }

  return {
    ...summary,
    canSpend: amount <= 0 || limitScope == null,
    currentUsage,
    newUsage,
    limitScope,
  };
};

const incrementUsage = async ({ userId, amount, req }) => {
  const currentMonth = getCurrentMonth();
  await ensureMonthlyUsageRecord(userId);

  const updatedRecord = await MonthlyUsage.findOneAndUpdate(
    { user: userId, month: currentMonth },
    { $inc: { usage: amount } },
    { new: true },
  ).lean();

  const publishedSummary = await getPublishedUsageSummary({
    userId,
    req,
    record: updatedRecord,
    includeOrganization: false,
  });
  if (publishedSummary) {
    return {
      record: updatedRecord,
      quota: publishedSummary.quota,
      source: publishedSummary.source,
      policyVersion: publishedSummary.policyVersion,
    };
  }

  const quota = updatedRecord?.customQuota ?? 0;

  return {
    record: updatedRecord,
    quota,
    source: 'legacy',
    policyVersion: null,
  };
};

const resetUsage = async (userId, quota) => {
  const currentMonth = getCurrentMonth();
  return await MonthlyUsage.findOneAndUpdate(
    { user: userId, month: currentMonth },
    {
      $set: {
        usage: 0,
        lastResetDate: new Date(),
        ...(quota == null ? {} : { customQuota: quota }),
      },
      ...(quota == null ? { $setOnInsert: { customQuota: null } } : {}),
    },
    { upsert: true, new: true },
  ).lean();
};

const reserveSelfServiceUsageReset = async (userId, maxUsageResetsPerMonth) => {
  if (maxUsageResetsPerMonth < 1) {
    return false;
  }

  const currentMonth = getCurrentMonth();
  await ensureMonthlyUsageRecord(userId);
  const updatedRecord = await MonthlyUsage.findOneAndUpdate(
    {
      user: userId,
      month: currentMonth,
      $or: [
        { selfServiceResetCount: { $lt: maxUsageResetsPerMonth } },
        { selfServiceResetCount: { $exists: false } },
      ],
    },
    { $inc: { selfServiceResetCount: 1 } },
    { new: true },
  ).lean();

  return updatedRecord != null;
};

const releaseSelfServiceUsageReset = async (userId) => {
  const currentMonth = getCurrentMonth();
  await MonthlyUsage.findOneAndUpdate(
    { user: userId, month: currentMonth, selfServiceResetCount: { $gt: 0 } },
    { $inc: { selfServiceResetCount: -1 } },
  );
};

const setCustomQuota = async (userId, quota) => {
  const currentMonth = getCurrentMonth();
  return await MonthlyUsage.findOneAndUpdate(
    { user: userId, month: currentMonth },
    {
      $set: { customQuota: quota },
      $setOnInsert: { usage: 0, lastResetDate: new Date() },
    },
    { upsert: true, new: true },
  ).lean();
};

module.exports = {
  getCurrentMonth,
  getUsagePeriodStart,
  getQuotaForAccountType,
  ensureMonthlyUsageRecord,
  getMonthlyUsageSummary,
  getMonthlyUsageBreakdown,
  checkUsage,
  incrementUsage,
  resetUsage,
  reserveSelfServiceUsageReset,
  releaseSelfServiceUsageReset,
  setCustomQuota,
};
