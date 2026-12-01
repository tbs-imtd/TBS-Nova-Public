const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const {
  countActiveSkills,
  toSkillStatesRecord,
  shouldForceInactiveOnNewAccess,
  resolveCountedSkillActive,
  getDeploymentSkillIds,
  mergeDeploymentSkillIds,
  resolveDefaultActiveOnShare,
} = require('@librechat/api');
const { MAX_ACTIVE_SKILLS, ResourceType, PermissionBits } = require('librechat-data-provider');
const { findAccessibleResources } = require('~/server/services/PermissionService');
const { updateUser, getUserById } = require('~/models');

const getAccessibleSkillIds = async (user) =>
  mergeDeploymentSkillIds(
    await findAccessibleResources({
      userId: user.id,
      role: user.role,
      resourceType: ResourceType.SKILL,
      requiredPermissions: PermissionBits.VIEW,
    }),
  );

async function getActiveSkillCandidates(user) {
  const accessibleIds = await getAccessibleSkillIds(user);
  const Skill = mongoose.models.Skill;
  const documents = Skill
    ? await Skill.find({ _id: { $in: accessibleIds } })
        .select('_id author')
        .lean()
    : [];
  const authorById = new Map(
    documents.map((skill) => [skill._id.toString(), skill.author.toString()]),
  );
  const deploymentIds = new Set(getDeploymentSkillIds().map((id) => id.toString()));

  return accessibleIds.flatMap((id) => {
    const skillId = id.toString();
    const author = authorById.get(skillId);
    if (deploymentIds.has(skillId)) {
      return [{ _id: skillId, author: author ?? 'deployment', deployment: true }];
    }
    if (author) {
      return [{ _id: skillId, author }];
    }
    return [];
  });
}

/**
 * If the user is already at MAX_ACTIVE_SKILLS and `skill` would become active
 * by default, persist an explicit inactive override so create/share cannot
 * silently exceed the cap.
 */
async function forceInactiveIfAtActiveLimit({
  user,
  skillId,
  skillAuthor,
  deployment = false,
  appConfig,
}) {
  if (!user?.id || !skillId) {
    return false;
  }

  const userDoc = await getUserById(user.id, 'skillStates');
  if (!userDoc) {
    return false;
  }

  const skillStates = toSkillStatesRecord(userDoc.skillStates);
  const defaultActiveOnShare = resolveDefaultActiveOnShare(appConfig?.interfaceConfig?.skills);
  const candidates = await getActiveSkillCandidates(user);
  const skill = {
    _id: skillId,
    author: skillAuthor?.toString?.() ?? String(skillAuthor ?? ''),
    deployment: deployment === true,
  };

  // Include the newly accessible skill even if ACL/list hasn't caught up yet.
  if (!candidates.some((candidate) => candidate._id === skillId)) {
    candidates.push(skill);
  }

  const currentActiveCount = countActiveSkills({
    skills: candidates.filter((candidate) => candidate._id !== skillId),
    skillStates,
    userId: user.id,
    defaultActiveOnShare,
  });

  const wouldBeActiveByDefault = resolveCountedSkillActive({
    skill,
    skillStates: {},
    userId: user.id,
    defaultActiveOnShare,
  });

  if (
    !shouldForceInactiveOnNewAccess({
      currentActiveCount,
      maxActive: MAX_ACTIVE_SKILLS,
      wouldBeActiveByDefault,
    })
  ) {
    return false;
  }

  if (skillStates[skillId] === false) {
    return false;
  }

  try {
    await updateUser(user.id, { skillStates: { ...skillStates, [skillId]: false } });
    return true;
  } catch (error) {
    logger.error('[forceInactiveIfAtActiveLimit] Failed to persist inactive override:', error);
    return false;
  }
}

module.exports = {
  getActiveSkillCandidates,
  forceInactiveIfAtActiveLimit,
};
