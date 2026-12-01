const { logger } = require('@librechat/data-schemas');
const {
  MAX_SKILL_STATES,
  countActiveSkills,
  toSkillStatesRecord,
  validateSkillStatesPayload,
  pruneOrphanSkillStates,
  getDeploymentSkillIds,
  mergeDeploymentSkillIds,
  resolveDefaultActiveOnShare,
} = require('@librechat/api');
const { MAX_ACTIVE_SKILLS, ResourceType, PermissionBits } = require('librechat-data-provider');
const { findAccessibleResources } = require('~/server/services/PermissionService');
const { updateUser, getUserById } = require('~/models');
const { getActiveSkillCandidates } = require('~/server/services/Skills/activeLimit');
const mongoose = require('mongoose');

const getAccessibleSkillIds = async (user) =>
  mergeDeploymentSkillIds(
    await findAccessibleResources({
      userId: user.id,
      role: user.role,
      resourceType: ResourceType.SKILL,
      requiredPermissions: PermissionBits.VIEW,
    }),
  );

/** Builds the injected deps for `pruneOrphanSkillStates` from live models. */
function buildPruneDeps(user) {
  return {
    findExistingSkillIds: async (validIds) => {
      const Skill = mongoose.models.Skill;
      if (!Skill) {
        return validIds;
      }
      const existing = await Skill.find({ _id: { $in: validIds } })
        .select('_id')
        .lean();
      const deploymentIds = getDeploymentSkillIds()
        .map((id) => id.toString())
        .filter((id) => validIds.includes(id));
      return [...existing.map((doc) => doc._id.toString()), ...deploymentIds];
    },
    findAccessibleSkillIds: () => getAccessibleSkillIds(user),
  };
}

const getSkillStatesController = async (req, res) => {
  try {
    const userId = req.user.id;
    const user = await getUserById(userId, 'skillStates');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const states = toSkillStatesRecord(user.skillStates);
    const pruned = await pruneOrphanSkillStates(states, buildPruneDeps(req.user));
    return res.status(200).json(pruned);
  } catch (error) {
    logger.error('[SkillStatesController] Error fetching skill states:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

const updateSkillStatesController = async (req, res) => {
  try {
    const { skillStates } = req.body;

    const validationError = validateSkillStatesPayload(skillStates);
    if (validationError) {
      const { message, code, limit } = validationError;
      const payload = { message };
      if (code) payload.code = code;
      if (limit != null) payload.limit = limit;
      return res.status(400).json(payload);
    }

    const pruned = await pruneOrphanSkillStates(skillStates, buildPruneDeps(req.user));

    if (Object.keys(pruned).length > MAX_SKILL_STATES) {
      return res.status(400).json({
        code: 'MAX_SKILL_STATES_EXCEEDED',
        message: `Maximum ${MAX_SKILL_STATES} skill state overrides allowed`,
        limit: MAX_SKILL_STATES,
      });
    }

    const currentUser = await getUserById(req.user.id, 'skillStates');
    if (!currentUser) {
      return res.status(404).json({ message: 'User not found' });
    }
    const candidates = await getActiveSkillCandidates(req.user);
    const defaultActiveOnShare = resolveDefaultActiveOnShare(req.config?.interfaceConfig?.skills);
    const countParams = {
      skills: candidates,
      userId: req.user.id,
      defaultActiveOnShare,
    };
    const currentActiveCount = countActiveSkills({
      ...countParams,
      skillStates: toSkillStatesRecord(currentUser.skillStates),
    });
    const nextActiveCount = countActiveSkills({ ...countParams, skillStates: pruned });
    if (nextActiveCount > MAX_ACTIVE_SKILLS && nextActiveCount > currentActiveCount) {
      return res.status(400).json({
        code: 'MAX_ACTIVE_SKILLS_EXCEEDED',
        message: `Maximum ${MAX_ACTIVE_SKILLS} active skills allowed`,
        limit: MAX_ACTIVE_SKILLS,
      });
    }

    const user = await updateUser(req.user.id, { skillStates: pruned });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    return res.status(200).json(toSkillStatesRecord(user.skillStates));
  } catch (error) {
    logger.error('[SkillStatesController] Error updating skill states:', error);
    return res.status(500).json({ message: 'Internal server error' });
  }
};

module.exports = {
  getSkillStatesController,
  updateSkillStatesController,
};
