const mongoose = require('mongoose');
const { AgentUsage, User, Group } = require('~/db/models');

const toObjectId = (value) =>
  value instanceof mongoose.Types.ObjectId ? value : new mongoose.Types.ObjectId(value);

const getSidebarUsageEntries = async ({ userId, agentIds, limit = 6 }) => {
  if (!Array.isArray(agentIds) || agentIds.length === 0) {
    return [];
  }

  return AgentUsage.find({
    user: toObjectId(userId),
    agent: { $in: agentIds },
  })
    .sort({ lastUsedAt: -1, _id: 1 })
    .limit(limit)
    .lean();
};

const recordAgentUsage = async ({ userId, agentId, lastUsedAt = new Date() }) =>
  AgentUsage.findOneAndUpdate(
    {
      user: toObjectId(userId),
      agent: toObjectId(agentId),
    },
    {
      $set: {
        lastUsedAt,
      },
    },
    {
      upsert: true,
      new: true,
      setDefaultsOnInsert: true,
    },
  ).lean();

const seedAgentUsageForUsers = async ({ userIds, agentId, lastUsedAt = new Date() }) => {
  if (!Array.isArray(userIds) || userIds.length === 0) {
    return;
  }

  const operations = userIds.map((userId) => ({
    updateOne: {
      filter: {
        user: toObjectId(userId),
        agent: toObjectId(agentId),
      },
      update: {
        $setOnInsert: {
          lastUsedAt,
        },
      },
      upsert: true,
    },
  }));

  if (operations.length > 0) {
    await AgentUsage.bulkWrite(operations, { ordered: false });
  }
};

const removeAgentUsageForUsers = async ({ userIds, agentId }) => {
  if (!Array.isArray(userIds) || userIds.length === 0) {
    return;
  }

  await AgentUsage.deleteMany({
    user: { $in: userIds.map((userId) => toObjectId(userId)) },
    agent: toObjectId(agentId),
  });
};

const removeAgentUsageByAgentIds = async (agentIds) => {
  if (!Array.isArray(agentIds) || agentIds.length === 0) {
    return;
  }

  await AgentUsage.deleteMany({
    agent: { $in: agentIds.map((agentId) => toObjectId(agentId)) },
  });
};

const resolveUserIdsFromPrincipals = async (principals) => {
  if (!Array.isArray(principals) || principals.length === 0) {
    return [];
  }

  const directUserIds = principals
    .filter((principal) => principal.type === 'user' && principal.id)
    .map((principal) => principal.id);

  const groupIds = principals
    .filter((principal) => principal.type === 'group' && principal.id)
    .map((principal) => principal.id);

  if (groupIds.length === 0) {
    return Array.from(new Set(directUserIds));
  }

  const groups = await Group.find({ _id: { $in: groupIds.map((groupId) => toObjectId(groupId)) } })
    .select('memberIds')
    .lean();

  const memberIds = groups.flatMap((group) => group.memberIds ?? []).filter(Boolean);
  if (memberIds.length === 0) {
    return Array.from(new Set(directUserIds));
  }

  const objectIds = memberIds.filter((memberId) => mongoose.isValidObjectId(memberId));
  const users = await User.find({
    $or: [{ idOnTheSource: { $in: memberIds } }, { _id: { $in: objectIds } }],
  })
    .select('_id')
    .lean();

  return Array.from(new Set(directUserIds.concat(users.map((user) => user._id.toString()))));
};

module.exports = {
  getSidebarUsageEntries,
  recordAgentUsage,
  seedAgentUsageForUsers,
  removeAgentUsageForUsers,
  removeAgentUsageByAgentIds,
  resolveUserIdsFromPrincipals,
};
