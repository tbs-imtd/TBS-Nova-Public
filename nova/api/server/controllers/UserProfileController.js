const { logger } = require('@librechat/data-schemas');
const { parseEphemeralAgentId } = require('librechat-data-provider');
const { User, Message, Transaction, Agent, Conversation } = require('~/db/models');
const { CREDITS_PER_CAD } = require('~/models/currency');

/**
 * Models where we store `rawAmount` as a credit-denominated unit (e.g., fixed price per image),
 * not as an actual token count.
 *
 * For these, usage cost is still meaningful (tokenValue), but "tokens used" should not include them.
 */
const CREDIT_DENOMINATED_MODELS = new Set([
  'dall-e-3',
  'flux-pro',
  'flux-dev',
  'flux-pro-1.1',
  'flux-pro-1.1-ultra',
  'flux-pro-finetuned',
  'flux-pro-1.1-ultra-finetuned',
  'stable-diffusion',
]);

const normalizeModelName = (model) => {
  if (typeof model !== 'string') {
    return '';
  }

  const trimmed = model.trim();
  if (!trimmed) {
    return '';
  }

  // Some models can be reported as `provider/model`; normalize to the last segment.
  const parts = trimmed.split('/');
  return (parts[parts.length - 1] ?? '').toLowerCase();
};

const isCreditDenominatedModel = (model) =>
  CREDIT_DENOMINATED_MODELS.has(normalizeModelName(model));

/**
 * A "spend" transaction represents usage incurred by the user (negative tokenValue in credits).
 * We exclude credit top-ups (tokenType: 'credits') and any non-negative values.
 */
const isSpendTransaction = (transaction) => {
  if (!transaction || typeof transaction !== 'object') {
    return false;
  }

  if (transaction.tokenType === 'credits') {
    return false;
  }

  const tokenValue = Number(transaction.tokenValue);
  if (!Number.isFinite(tokenValue)) {
    return false;
  }

  return tokenValue < 0;
};

/**
 * Only count "tokens" when rawAmount is actually a token count (not a fixed credit unit).
 */
const shouldCountTokens = (transaction) => {
  if (!isSpendTransaction(transaction)) {
    return false;
  }

  const rawAmount = Number(transaction.rawAmount);
  if (!Number.isFinite(rawAmount)) {
    return false;
  }

  return !isCreditDenominatedModel(transaction.model);
};

const getUserStats = async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ message: 'Unauthorized' });
    }

    const user = await User.findById(userId).select('email name role createdAt accountType').lean();
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setUTCDate(thirtyDaysAgo.getUTCDate() - 29);
    thirtyDaysAgo.setUTCHours(0, 0, 0, 0);
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const activityStart = new Date(Math.min(thirtyDaysAgo.getTime(), monthStart.getTime()));

    const [latestMessage, latestTransaction, transactions, activityMessages, activeConversations] =
      await Promise.all([
        Message.findOne({ user: userId }).sort({ createdAt: -1 }).select('createdAt').lean(),
        Transaction.findOne({ user: userId }).sort({ createdAt: -1 }).select('createdAt').lean(),
        Transaction.find({ user: userId, createdAt: { $gte: thirtyDaysAgo } }).lean(),
        Message.find({
          user: userId,
          isCreatedByUser: true,
          createdAt: { $gte: activityStart },
        })
          .select('conversationId createdAt')
          .lean(),
        Conversation.find({ user: userId, updatedAt: { $gte: thirtyDaysAgo } })
          .select('conversationId model agent_id')
          .lean(),
      ]);

    const spendTransactions = transactions.filter(isSpendTransaction);

    let totalTokens = 0;
    let totalCost = 0;

    spendTransactions.forEach((transaction) => {
      if (shouldCountTokens(transaction) && transaction.rawAmount != null) {
        totalTokens += Math.abs(Number(transaction.rawAmount));
      }
    });

    spendTransactions.forEach((transaction) => {
      if (transaction.tokenValue != null) {
        totalCost += Math.abs(transaction.tokenValue) / CREDITS_PER_CAD;
      }
    });

    let lastSeen = null;
    if (latestMessage && latestTransaction) {
      lastSeen = new Date(
        Math.max(
          new Date(latestMessage.createdAt).getTime(),
          new Date(latestTransaction.createdAt).getTime(),
        ),
      );
    } else if (latestMessage) {
      lastSeen = latestMessage.createdAt;
    } else if (latestTransaction) {
      lastSeen = latestTransaction.createdAt;
    }

    const dailyMap = {};
    const dailyActivityMap = {};
    for (let i = 0; i < 30; i += 1) {
      const date = new Date();
      date.setUTCDate(date.getUTCDate() - i);
      const dateString = date.toISOString().split('T')[0];
      dailyMap[dateString] = {
        date: dateString,
        tokens: 0,
        cost: 0,
      };
      dailyActivityMap[dateString] = {
        date: dateString,
        messages: 0,
      };
    }

    spendTransactions.forEach((transaction) => {
      const dateString = new Date(transaction.createdAt).toISOString().split('T')[0];
      if (!dailyMap[dateString]) {
        return;
      }

      if (shouldCountTokens(transaction) && transaction.rawAmount != null) {
        dailyMap[dateString].tokens += Math.abs(Number(transaction.rawAmount));
      }
    });

    spendTransactions.forEach((transaction) => {
      const dateString = new Date(transaction.createdAt).toISOString().split('T')[0];
      if (!dailyMap[dateString]) {
        return;
      }
      if (transaction.tokenValue != null) {
        dailyMap[dateString].cost += Math.abs(transaction.tokenValue) / CREDITS_PER_CAD;
      }
    });

    const dailyUsage = Object.values(dailyMap)
      .map((day) => ({
        date: day.date,
        tokens: Math.round(day.tokens),
        cost: day.cost.toFixed(2),
      }))
      .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

    const modelUsage = {};
    spendTransactions.forEach((transaction) => {
      const model = transaction.model || 'unknown';
      if (!modelUsage[model]) {
        modelUsage[model] = { tokens: 0, cost: 0 };
      }

      if (shouldCountTokens(transaction) && transaction.rawAmount != null) {
        modelUsage[model].tokens += Math.abs(Number(transaction.rawAmount));
      }
    });

    spendTransactions.forEach((transaction) => {
      const model = transaction.model || 'unknown';
      if (!modelUsage[model]) {
        modelUsage[model] = { tokens: 0, cost: 0 };
      }
      if (transaction.tokenValue != null) {
        modelUsage[model].cost += Math.abs(transaction.tokenValue) / CREDITS_PER_CAD;
      }
    });

    const modelUsageArray = Object.entries(modelUsage)
      .map(([model, data]) => ({
        model,
        tokens: Math.round(data.tokens),
        cost: data.cost.toFixed(2),
      }))
      .sort((a, b) => b.tokens - a.tokens);

    const agentUsage = {};
    spendTransactions
      .filter((transaction) => transaction.endpoint === 'agents' && transaction.agent_id)
      .forEach((transaction) => {
        const agentId = transaction.agent_id;
        if (!agentUsage[agentId]) {
          agentUsage[agentId] = { tokens: 0, cost: 0 };
        }

        if (shouldCountTokens(transaction) && transaction.rawAmount != null) {
          agentUsage[agentId].tokens += Math.abs(Number(transaction.rawAmount));
        }
      });

    spendTransactions
      .filter((transaction) => transaction.endpoint === 'agents' && transaction.agent_id)
      .forEach((transaction) => {
        const agentId = transaction.agent_id;
        if (!agentUsage[agentId]) {
          agentUsage[agentId] = { tokens: 0, cost: 0 };
        }
        if (transaction.tokenValue != null) {
          agentUsage[agentId].cost += Math.abs(transaction.tokenValue) / CREDITS_PER_CAD;
        }
      });

    const monthlyConversationIds = new Set();
    for (const message of activityMessages) {
      const createdAt = new Date(message.createdAt);
      if (createdAt >= monthStart) {
        monthlyConversationIds.add(message.conversationId);
      }

      const dateString = createdAt.toISOString().split('T')[0];
      if (dailyActivityMap[dateString]) {
        dailyActivityMap[dateString].messages += 1;
      }
    }

    const modelActivity = {};
    const agentActivity = {};
    for (const conversation of activeConversations) {
      const model = conversation.model || 'unknown';
      modelActivity[model] = (modelActivity[model] ?? 0) + 1;
      if (conversation.agent_id) {
        agentActivity[conversation.agent_id] = (agentActivity[conversation.agent_id] ?? 0) + 1;
      }
    }

    const dailyActivity = Object.values(dailyActivityMap).sort(
      (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
    );
    const last30DaysMessages = dailyActivity.reduce((total, day) => total + day.messages, 0);
    const activeDays = dailyActivity.reduce((total, day) => total + (day.messages > 0 ? 1 : 0), 0);
    const modelActivityArray = Object.entries(modelActivity)
      .map(([model, conversations]) => ({ model, conversations }))
      .sort((a, b) => b.conversations - a.conversations);

    let agentUsageArray = [];
    let agentActivityArray = [];
    const agentIds = [...new Set([...Object.keys(agentUsage), ...Object.keys(agentActivity)])];
    if (agentIds.length > 0) {
      const persistedAgentIds = agentIds.filter((agentId) => !parseEphemeralAgentId(agentId));
      const agents =
        persistedAgentIds.length > 0
          ? await Agent.find({ id: { $in: persistedAgentIds } }, 'id name').lean()
          : [];
      const agentNameMap = agents.reduce((map, agent) => {
        map[agent.id] = agent.name;
        return map;
      }, {});
      const getAgentName = (agentId) => {
        const parsedAgent = parseEphemeralAgentId(agentId);
        return agentNameMap[agentId] || parsedAgent?.sender || parsedAgent?.model || agentId;
      };

      agentUsageArray = Object.entries(agentUsage)
        .map(([agentId, data]) => ({
          agent_id: agentId,
          name: getAgentName(agentId),
          tokens: Math.round(data.tokens),
          cost: data.cost.toFixed(2),
        }))
        .sort((a, b) => b.tokens - a.tokens);

      agentActivityArray = Object.entries(agentActivity)
        .map(([agentId, conversations]) => ({
          agent_id: agentId,
          name: getAgentName(agentId),
          conversations,
        }))
        .sort((a, b) => b.conversations - a.conversations);
    }

    return res.status(200).json({
      user: {
        ...user,
        lastSeen,
      },
      usage: {
        tokens: Math.round(totalTokens),
        cost: totalCost.toFixed(2),
        daily: dailyUsage,
        byModel: modelUsageArray,
        byAgent: agentUsageArray,
      },
      activity: {
        monthlyConversations: monthlyConversationIds.size,
        last30DaysMessages,
        activeDays,
        daily: dailyActivity,
        byModel: modelActivityArray,
        byAgent: agentActivityArray,
      },
    });
  } catch (error) {
    logger.error('[UserProfileController.getUserStats] Error fetching user stats:', error);
    return res.status(500).json({ message: 'Error fetching user stats' });
  }
};

module.exports = { getUserStats };
