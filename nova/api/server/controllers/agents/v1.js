const mongoose = require('mongoose');
const { z } = require('zod');
const fs = require('fs').promises;
const { nanoid } = require('nanoid');
const { logger } = require('@librechat/data-schemas');
const {
  agentCreateSchema,
  agentMetadataTranslationSchema,
  agentUpdateSchema,
  refreshListAvatars,
  collectEdgeAgentIds,
  mergeAgentOcrConversion,
  haveCompatibleAgentClassifications,
  MAX_AVATAR_REFRESH_AGENTS,
  collectToolResourceFileIds,
  convertOcrToContextInPlace,
  stripFileIdsFromToolResources,
  getGuardrailError,
} = require('@librechat/api');
const {
  Time,
  Tools,
  CacheKeys,
  Constants,
  FileSources,
  ResourceType,
  AccessRoleIds,
  PrincipalType,
  SystemRoles,
  EToolResources,
  isActionTool,
  PermissionBits,
  actionDelimiter,
  AgentCapabilities,
  AGENT_SELF_REFERENCE,
  EModelEndpoint,
  isAgentRuntimeActive,
  removeNullishValues,
} = require('librechat-data-provider');
const {
  getListAgentsByAccess,
  createAgent,
  updateAgent,
  softDeleteAgent,
  getAgent,
  normalizeGovernance,
  AgentGovernanceStatus,
  AgentVisibility,
} = require('~/models/Agent');
const { Agent, AclEntry, User } = require('~/db/models');
const { translateAgentMetadata } = require('~/server/services/AgentBuilderTranslationService');
const { getSidebarUsageEntries, recordAgentUsage } = require('~/models/AgentUsage');
const {
  findPubliclyAccessibleResources,
  getExplicitResourcePermissionsMap,
  getResourcePermissionsMap,
  findAccessibleResources,
  hasPublicPermission,
  checkPermission,
  grantPermission,
  bulkUpdateResourcePermissions,
} = require('~/server/services/PermissionService');
const { getStrategyFunctions } = require('~/server/services/Files/strategies');
const { getAllCategories, getUserGroups } = require('~/models');
const { resizeAvatar } = require('~/server/services/Files/images/avatar');
const { getFileStrategy } = require('~/server/utils/getFileStrategy');
const { refreshS3Url } = require('~/server/services/Files/S3/crud');
const { filterFile } = require('~/server/services/Files/process');
const { updateAction, getActions } = require('~/models/Action');
const NotificationModel = require('~/models/Notification');
const { getCachedTools } = require('~/server/services/Config');
const {
  createMCPPermissionContext,
  resolveConfigServers,
  userCanUseMCPServers,
} = require('~/server/services/MCP');
const { getMCPServersRegistry } = require('~/config');
const {
  getClassificationPoliciesConfig,
  getClassificationPolicy,
  isAllowedClassificationModel,
  isAllowedClassificationToolSet,
  isProtectedBClassification,
} = require('~/server/services/ProtectedBService');
const { trackAuditEvent } = require('~/server/services/AuditService');
const { getLogStores } = require('~/cache');
const db = require('~/models');

const systemTools = {
  [Tools.execute_code]: true,
  [Tools.file_search]: true,
  [Tools.web_search]: true,
};

const MAX_SEARCH_LEN = 100;
const SIDEBAR_AGENT_LIMIT = 50;
const LEGACY_NOVA_AGENT_ID = 'agent_NOVA_v1_2026';
const escapeRegex = (str = '') => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isEnabledQueryParam = (value) => value === '1' || value === 'true' || value === true;
const unpublishAgentSchema = z.object({
  confirmationName: z.string().trim().min(1),
});
const deleteAgentSchema = z.object({
  confirmationName: z.string().trim().min(1),
});
const transferAgentOwnershipSchema = z.object({
  ownerId: z.string().trim().min(1),
  confirmationName: z.string().trim().min(1),
});
const normalizeMarketplaceCategoryFilter = (category) => {
  if (Array.isArray(category)) {
    return Array.from(
      new Set(
        category
          .flatMap((value) => `${value}`.split(','))
          .map((value) => value.trim())
          .filter((value) => value !== '' && value !== 'all'),
      ),
    );
  }

  if (typeof category !== 'string') {
    return [];
  }

  return Array.from(
    new Set(
      category
        .split(',')
        .map((value) => value.trim())
        .filter((value) => value !== '' && value !== 'all'),
    ),
  );
};

const appendGovernanceEvent = (agent, event) => [...(agent?.governanceEvents ?? []), event];

const activeAgentStatusFilter = {
  'governance.status': { $ne: AgentGovernanceStatus.DELETED },
};

const buildOfficialFilter = (isOfficial) =>
  isOfficial ? { 'governance.isOfficial': true } : { 'governance.isOfficial': { $ne: true } };

const getAccessibleMarketplaceCategoryCounts = async ({ userId, role }) => {
  const accessibleIds = await findAccessibleResources({
    userId,
    role,
    resourceType: ResourceType.AGENT,
    requiredPermissions: PermissionBits.VIEW,
  });

  if (!accessibleIds.length) {
    return { categoryCounts: new Map(), officialCount: 0 };
  }

  const categoryCounts = await Agent.aggregate([
    {
      $match: {
        _id: { $in: accessibleIds },
        visibility: AgentVisibility.MARKETPLACE,
        'governance.status': AgentGovernanceStatus.PUBLISHED,
      },
    },
    {
      $group: {
        _id: '$category',
        count: { $sum: 1 },
        officialCount: {
          $sum: {
            $cond: [{ $eq: ['$governance.isOfficial', true] }, 1, 0],
          },
        },
      },
    },
  ]);

  const counts = new Map();
  let officialCount = 0;
  for (const category of categoryCounts) {
    if (typeof category._id === 'string' && category._id.length > 0) {
      counts.set(category._id, category.count);
    }
    officialCount += category.officialCount ?? 0;
  }

  return { categoryCounts: counts, officialCount };
};

const getExplicitlySharedAgentIds = async ({ userId, requiredPermissions }) => {
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return [];
  }

  const userObjectId = new mongoose.Types.ObjectId(userId);
  const userGroups = await getUserGroups(userObjectId);
  const principalFilters = [{ principalType: PrincipalType.USER, principalId: userObjectId }];

  if (userGroups.length > 0) {
    principalFilters.push({
      principalType: PrincipalType.GROUP,
      principalId: { $in: userGroups.map((group) => group._id) },
    });
  }

  return AclEntry.distinct('resourceId', {
    resourceType: ResourceType.AGENT,
    permBits: { $bitsAllSet: requiredPermissions },
    $or: principalFilters,
  });
};

const isSidebarEligibleStatus = (status) =>
  status !== AgentGovernanceStatus.ARCHIVED &&
  status !== AgentGovernanceStatus.DISABLED &&
  status !== AgentGovernanceStatus.DELETED;

const shouldHideLegacyNovaAgent = (req) =>
  Boolean(req.config?.modelSpecs?.interactionModeDefaults?.chat);

const getSidebarAgentIdFilter = (req, filter) =>
  shouldHideLegacyNovaAgent(req) ? { ...filter, $ne: LEGACY_NOVA_AGENT_ID } : filter;

const getSidebarAgentVisibilityFilter = (req) =>
  shouldHideLegacyNovaAgent(req) ? { id: getSidebarAgentIdFilter(req) } : {};

const getLegacyAgentReasoningEffort = (agent) => {
  const reasoningEffort = agent?.model_parameters?.reasoning_effort;
  return typeof reasoningEffort === 'string' ? reasoningEffort : undefined;
};

const getAgentReasoningEffort = (agent) => {
  if (typeof agent?.reasoning_effort === 'string') {
    return agent.reasoning_effort;
  }
  return getLegacyAgentReasoningEffort(agent);
};

const getAgentAllowReasoningEffortOverride = (agent) =>
  typeof agent?.allow_reasoning_effort_override === 'boolean'
    ? agent.allow_reasoning_effort_override
    : true;

const normalizeAgentReasoningFields = (agentData) => {
  if (!agentData || typeof agentData !== 'object') {
    return agentData;
  }

  if (
    agentData.reasoning_effort === undefined &&
    agentData.model_parameters &&
    typeof agentData.model_parameters === 'object' &&
    Object.prototype.hasOwnProperty.call(agentData.model_parameters, 'reasoning_effort')
  ) {
    agentData.reasoning_effort = agentData.model_parameters.reasoning_effort;
  }

  if (agentData.model_parameters && typeof agentData.model_parameters === 'object') {
    delete agentData.model_parameters.reasoning_effort;
  }

  return agentData;
};

const preserveExplicitNullReasoningEffort = (sourceData, targetData) => {
  if (sourceData?.reasoning_effort === null) {
    targetData.reasoning_effort = null;
  }
};

const getSidebarAgentProjection = () => ({
  _id: 1,
  id: 1,
  name: 1,
  name_en: 1,
  name_fr: 1,
  author: 1,
  createdBy: 1,
  avatar: 1,
  visualMode: 1,
  iconKey: 1,
  category: 1,
  dataClassification: 1,
  governance: 1,
  visibility: 1,
  reasoning_effort: 1,
  allow_reasoning_effort_override: 1,
  model_parameters: 1,
  is_promoted: 1,
  updatedAt: 1,
});

const isAgentOwnedByUser = (agent, userId) => {
  const authorId = agent?.author?.toString?.() ?? agent?.author;
  const createdBy = agent?.createdBy?.toString?.() ?? agent?.createdBy;
  return authorId === userId || createdBy === userId;
};

const getSidebarOwnershipRank = (agent, userId) => {
  if (isAgentOwnedByUser(agent, userId)) {
    return 0;
  }

  if (agent.canEdit) {
    return 1;
  }

  return 2;
};

const normalizeSidebarGovernance = (agent) => {
  const governance = agent?.governance ?? {};
  const isOfficial = governance.isOfficial ?? false;

  return {
    status: governance.status ?? AgentGovernanceStatus.DRAFT,
    isOfficial,
    submittedBy: governance.submittedBy,
    submittedAt: governance.submittedAt,
    reviewedBy: governance.reviewedBy,
    reviewedAt: governance.reviewedAt,
    disabledReason: governance.disabledReason,
  };
};

const toSidebarAgent = (
  agent,
  permissionsMap,
  usageMap,
  userId,
  { role, editPermissionsMap } = {},
) => {
  const resourceId = agent._id.toString();
  const permissionBits = permissionsMap.get(resourceId) ?? 0;
  const editPermissionBits =
    editPermissionsMap == null ? permissionBits : (editPermissionsMap.get(resourceId) ?? 0);
  const governance = normalizeSidebarGovernance(agent);
  const isAdmin = role === SystemRoles.ADMIN;
  const hasEditPermission = (editPermissionBits & PermissionBits.EDIT) === PermissionBits.EDIT;

  const sidebarAgent = {
    _id: agent._id,
    id: agent.id,
    name: agent.name,
    name_en: agent.name_en,
    name_fr: agent.name_fr,
    author: agent.author,
    createdBy: agent.createdBy,
    avatar: agent.avatar,
    visualMode: agent.visualMode,
    iconKey: agent.iconKey,
    category: agent.category,
    dataClassification: agent.dataClassification,
    governance,
    visibility: agent.visibility ?? AgentVisibility.PRIVATE,
    reasoning_effort: getAgentReasoningEffort(agent),
    allow_reasoning_effort_override: getAgentAllowReasoningEffortOverride(agent),
    // Match marketplace Edit: ownership/explicit share only; official agents are admin-only.
    canEdit: hasEditPermission && (!governance.isOfficial || isAdmin),
    canUse: (permissionBits & PermissionBits.VIEW) === PermissionBits.VIEW,
    lastUsedAt: usageMap.get(resourceId)?.lastUsedAt ?? null,
    updatedAt: agent.updatedAt,
  };

  sidebarAgent.ownershipRank = getSidebarOwnershipRank(sidebarAgent, userId);
  return sidebarAgent;
};

const sortSidebarAgents = (agents) =>
  [...agents].sort((a, b) => {
    const ownershipDiff = a.ownershipRank - b.ownershipRank;
    if (ownershipDiff !== 0) {
      return ownershipDiff;
    }

    const lastUsedDiff =
      new Date(b.lastUsedAt ?? 0).getTime() - new Date(a.lastUsedAt ?? 0).getTime();
    if (lastUsedDiff !== 0) {
      return lastUsedDiff;
    }

    const editDiff = Number(b.canEdit) - Number(a.canEdit);
    if (editDiff !== 0) {
      return editDiff;
    }

    const updatedDiff = new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime();
    if (updatedDiff !== 0) {
      return updatedDiff;
    }

    return a.id.localeCompare(b.id);
  });

const getSidebarTiming = () => {
  const startedAt = Date.now();
  let lastMark = startedAt;

  return {
    mark(label) {
      const now = Date.now();
      const duration = now - lastMark;
      lastMark = now;
      return { [label]: duration };
    },
    total() {
      return Date.now() - startedAt;
    },
  };
};

const getPinnedAgentIds = async (userId) => {
  const user = await User.findById(userId, { favorites: 1 }).lean();
  const favorites = Array.isArray(user?.favorites) ? user.favorites : [];
  return favorites.map((favorite) => favorite?.agentId).filter(Boolean);
};

const backfillSidebarUsage = async ({ userId, agents }) => {
  const timestamp = new Date();

  await Promise.all(
    agents.map((agent) =>
      recordAgentUsage({
        userId,
        agentId: agent._id,
        lastUsedAt: agent.updatedAt ?? timestamp,
      }).catch((error) => {
        logger.warn('[backfillSidebarUsage] Failed to backfill sidebar usage', error);
      }),
    ),
  );
};

const syncMarketplacePublicAccess = async (agent, grantedBy) => {
  if (!agent?._id) {
    return;
  }

  const shouldBePublic =
    agent.visibility === AgentVisibility.MARKETPLACE &&
    agent.governance?.status === AgentGovernanceStatus.PUBLISHED;

  await bulkUpdateResourcePermissions({
    resourceType: ResourceType.AGENT,
    resourceId: agent._id,
    updatedPrincipals: shouldBePublic
      ? [
          {
            type: PrincipalType.PUBLIC,
            accessRoleId: AccessRoleIds.AGENT_VIEWER,
          },
        ]
      : [],
    revokedPrincipals: shouldBePublic
      ? []
      : [
          {
            type: PrincipalType.PUBLIC,
            id: null,
          },
        ],
    grantedBy,
  });
};

const validateProtectedBAgentPayload = async ({ agentData, existingAgent }) => {
  const classification = isProtectedBClassification(
    agentData?.dataClassification ?? existingAgent?.dataClassification,
  )
    ? 'protected_b'
    : 'unclassified';
  const classificationLabel = classification === 'protected_b' ? 'Protected B' : 'Unclassified';
  const policiesConfig = await getClassificationPoliciesConfig();
  const policy = getClassificationPolicy(policiesConfig, classification);
  const tools = agentData?.tools ?? existingAgent?.tools ?? [];
  const provider = agentData?.provider ?? existingAgent?.provider;
  const model = agentData?.model ?? existingAgent?.model;

  if (!policy.enabled) {
    throw Object.assign(new Error(`${classificationLabel} is currently disabled`), {
      statusCode: 403,
    });
  }

  if (!isAllowedClassificationModel(policy, provider, model, classification)) {
    throw Object.assign(
      new Error(`This model is not permitted for ${classificationLabel} agents`),
      {
        statusCode: 403,
      },
    );
  }

  if (!isAllowedClassificationToolSet(policy, tools)) {
    throw Object.assign(
      new Error(`This tool set is not permitted for ${classificationLabel} agents`),
      {
        statusCode: 403,
      },
    );
  }
};

const getStatusCode = (error, fallback = 500) =>
  typeof error?.statusCode === 'number' ? error.statusCode : fallback;

const getSafeModelParameters = (modelParameters) => {
  const { useResponsesApi, resendFiles, maxContextTokens } = modelParameters ?? {};
  return {
    ...(typeof useResponsesApi === 'boolean' ? { useResponsesApi } : {}),
    ...(typeof resendFiles === 'boolean' ? { resendFiles } : {}),
    ...(typeof maxContextTokens === 'number' && Number.isFinite(maxContextTokens)
      ? { maxContextTokens }
      : {}),
  };
};
const hasEditBit = (permission) => (permission & PermissionBits.EDIT) === PermissionBits.EDIT;

const sanitizeViewerSkillScope = (agent, accessibleSkillSet) => {
  const skillScopeEnabled = agent.skills_enabled === true;
  delete agent.skills_enabled;

  if (!skillScopeEnabled) {
    delete agent.skills;
    return agent;
  }

  const configuredSkills = Array.isArray(agent.skills) ? agent.skills : [];
  if (configuredSkills.length === 0) {
    // Empty allowlist means the viewer's full accessible catalog.
    delete agent.skills;
    agent.skills_enabled = true;
    return agent;
  }

  const visibleSkills = configuredSkills
    .map((skillId) => String(skillId))
    .filter((skillId) => accessibleSkillSet.has(skillId));

  if (visibleSkills.length === 0) {
    delete agent.skills;
    return agent;
  }

  agent.skills = visibleSkills;
  agent.skills_enabled = true;
  return agent;
};

const safeViewListFields = [
  '_id',
  'id',
  'name',
  'name_en',
  'name_fr',
  'description',
  'description_en',
  'description_fr',
  'avatar',
  'visualMode',
  'iconKey',
  'author',
  'category',
  'is_promoted',
  'support_contact',
  'updatedAt',
  'isPublic',
  'dataClassification',
  'provider',
  'model',
  'skills_enabled',
  'skills',
];

const toViewListAgent = (agent) =>
  safeViewListFields.reduce((safeAgent, field) => {
    if (agent[field] !== undefined) {
      safeAgent[field] = agent[field];
    }
    return safeAgent;
  }, {});

const getAgentConfirmationNames = (agent) =>
  Array.from(
    new Set(
      [agent?.name_en, agent?.name_fr, agent?.name]
        .map((value) => (typeof value === 'string' ? value.trim() : ''))
        .filter(Boolean),
    ),
  );

const normalizeText = (value) => (typeof value === 'string' ? value.trim() : '');

const getUserDisplayName = (user) =>
  normalizeText(user?.name) ||
  normalizeText(user?.username) ||
  normalizeText(user?.email) ||
  'A user';

const buildAgentOwnershipTransferNotificationContent = ({
  actorName,
  agentNameEn,
  agentNameFr,
  actionPath,
}) => ({
  titleEn: 'Agent ownership transferred to you',
  titleFr: 'La propriété d’un agent vous a été transférée',
  bodyEn: `${actorName} transferred ownership of **${agentNameEn}** to you. You can now manage this agent, including sharing, marketplace settings, and future ownership transfers.\n\n[Open agent](${actionPath})`,
  bodyFr: `${actorName} vous a transféré la propriété de **${agentNameFr}**. Vous pouvez maintenant gérer cet agent, y compris le partage, les paramètres du marché et les futurs transferts de propriété.\n\n[Ouvrir l’agent](${actionPath})`,
});

const createAgentOwnershipTransferNotification = async ({ agent, actor, actorUserId, ownerId }) => {
  if (!agent?._id || !agent?.id || !ownerId) {
    return;
  }

  const publishedAt = new Date();
  const actionPath = `/agents/${encodeURIComponent(agent.id)}/edit?tab=configure`;
  const content = buildAgentOwnershipTransferNotificationContent({
    actorName: getUserDisplayName(actor),
    agentNameEn: normalizeText(agent.name_en) || normalizeText(agent.name) || 'this agent',
    agentNameFr: normalizeText(agent.name_fr) || normalizeText(agent.name) || 'cet agent',
    actionPath,
  });

  await NotificationModel.createNotifications([
    {
      status: 'published',
      type: 'general',
      source: 'agent_share',
      delivery: 'recipient',
      ...content,
      recipientUserId: ownerId,
      eventKey: `agent_ownership_transfer:${agent._id}:${ownerId}:${publishedAt.getTime()}`,
      resourceType: ResourceType.AGENT,
      resourceId: agent._id,
      actorUserId,
      actionPath,
      publishedAt,
      expiresAt: null,
      createdBy: actorUserId,
      updatedBy: actorUserId,
    },
  ]);
};

const isAgentAuthor = (agent, user) =>
  Boolean(agent?.author && user?.id) && agent.author.toString() === user.id.toString();

const canManageAgentOwnership = async (agent, user) => {
  if (user?.role === SystemRoles.ADMIN) {
    return true;
  }

  if (!agent?._id || !user?.id) {
    return false;
  }

  return await checkPermission({
    userId: user.id,
    role: user.role,
    resourceType: ResourceType.AGENT,
    resourceId: agent._id,
    requiredPermission: PermissionBits.DELETE,
  });
};

const isPublishedMarketplaceAgent = (agent) =>
  agent?.visibility === AgentVisibility.MARKETPLACE &&
  agent?.governance?.status === AgentGovernanceStatus.PUBLISHED;

const mapDeletePreviewPrincipal = (entry) => {
  if (entry.principalType === PrincipalType.USER && entry.userInfo) {
    return {
      type: PrincipalType.USER,
      id: entry.userInfo._id.toString(),
      name: entry.userInfo.name || entry.userInfo.username,
      email: entry.userInfo.email,
      source: entry.userInfo.idOnTheSource ? 'entra' : 'local',
      accessRoleId: entry.accessRoleId,
    };
  }

  if (entry.principalType === PrincipalType.GROUP && entry.groupInfo) {
    return {
      type: PrincipalType.GROUP,
      id: entry.groupInfo._id.toString(),
      name: entry.groupInfo.name,
      email: entry.groupInfo.email,
      source: entry.groupInfo.source || 'local',
      accessRoleId: entry.accessRoleId,
    };
  }

  return null;
};

const getAgentSharedPrincipals = async (agent) => {
  if (!agent?._id) {
    return [];
  }

  const authorId = agent.author?.toString();
  const results = await AclEntry.aggregate([
    {
      $match: {
        resourceId: agent._id,
        resourceType: ResourceType.AGENT,
        principalType: { $in: [PrincipalType.USER, PrincipalType.GROUP] },
      },
    },
    {
      $lookup: {
        from: 'accessroles',
        localField: 'roleId',
        foreignField: '_id',
        as: 'role',
      },
    },
    {
      $lookup: {
        from: 'users',
        localField: 'principalId',
        foreignField: '_id',
        as: 'userInfo',
      },
    },
    {
      $lookup: {
        from: 'groups',
        localField: 'principalId',
        foreignField: '_id',
        as: 'groupInfo',
      },
    },
    {
      $project: {
        principalType: 1,
        principalId: 1,
        accessRoleId: { $arrayElemAt: ['$role.accessRoleId', 0] },
        userInfo: { $arrayElemAt: ['$userInfo', 0] },
        groupInfo: { $arrayElemAt: ['$groupInfo', 0] },
      },
    },
  ]);

  return results
    .filter(
      (entry) =>
        !(
          entry.principalType === PrincipalType.USER &&
          authorId &&
          entry.principalId?.toString?.() === authorId
        ),
    )
    .map(mapDeletePreviewPrincipal)
    .filter(Boolean);
};

/**
 * Looks up each referenced agent id in Mongo, splits them into three
 * buckets the caller needs for validation: ids that don't exist at all,
 * ids the user lacks VIEW permission on, and ids that are fully
 * accessible, runtime-active, and classification-compatible. Missing and
 * runtime-inactive ids remain separate from unauthorized ids internally so
 * callers can apply one generic unavailable response. A caller-provided
 * `selfAgentId` is excluded before lookup; every other unresolved reference
 * is returned as missing.
 * @param {Iterable<string>} agentIds
 * @param {string} userId
 * @param {string} userRole
 * @param {object} [options]
 * @param {string} [options.selfAgentId]
 * @param {object} [options.parentAgent]
 * @returns {Promise<{ missing: string[], unauthorized: string[], incompatible: string[] }>}
 */
const classifyAgentReferences = async (
  agentIds,
  userId,
  userRole,
  { selfAgentId, parentAgent } = {},
) => {
  const ids = [...new Set(agentIds)].filter((id) => id !== selfAgentId);
  if (ids.length === 0) return { missing: [], unauthorized: [], incompatible: [] };

  const agents = (await db.getAgents({ id: { $in: ids } })).filter(isAgentRuntimeActive);
  const foundIds = new Set(agents.map((agent) => agent.id));
  const missing = ids.filter((id) => !foundIds.has(id));

  if (agents.length === 0) return { missing, unauthorized: [], incompatible: [] };

  const permissionsMap = await getResourcePermissionsMap({
    userId,
    role: userRole,
    resourceType: ResourceType.AGENT,
    resourceIds: agents.map((a) => a._id),
  });

  const unauthorized = [];
  const incompatible = [];
  for (const agent of agents) {
    const bits = permissionsMap.get(agent._id.toString()) ?? 0;
    if ((bits & PermissionBits.VIEW) === 0) {
      unauthorized.push(agent.id);
      continue;
    }
    if (parentAgent && !haveCompatibleAgentClassifications(parentAgent, agent)) {
      incompatible.push(agent.id);
    }
  }

  return { missing, unauthorized, incompatible };
};

/**
 * Replaces the explicit create-time self token with the generated agent
 * identity. Empty strings remain supported for existing clients, but new
 * clients should use `AGENT_SELF_REFERENCE`.
 */
const rewriteCreateEdgeSelfReferences = (edges, agentId) => {
  const rewriteEndpoint = (endpoint) => {
    if (Array.isArray(endpoint)) {
      return endpoint.map((id) => (id === '' || id === AGENT_SELF_REFERENCE ? agentId : id));
    }
    return endpoint === '' || endpoint === AGENT_SELF_REFERENCE ? agentId : endpoint;
  };

  return edges.map((edge) => ({
    ...edge,
    from: rewriteEndpoint(edge.from),
    to: rewriteEndpoint(edge.to),
  }));
};

const collectSelfReferentialEdgeAgentIds = (edges) => {
  const agentIds = new Set();
  for (const edge of edges) {
    const fromIds = new Set(Array.isArray(edge.from) ? edge.from : [edge.from]);
    const toIds = Array.isArray(edge.to) ? edge.to : [edge.to];
    for (const id of toIds) {
      if (fromIds.has(id)) {
        agentIds.add(id);
      }
    }
  }
  return [...agentIds];
};

/** Validates endpoint separation, existence, VIEW access, and classification for edge participants. */
const validateEdgeAgentReferences = async (edges, userId, userRole, parentAgent) => {
  const selfReferential = collectSelfReferentialEdgeAgentIds(edges);
  if (selfReferential.length > 0) {
    return { selfReferential, missing: [], unauthorized: [], incompatible: [] };
  }

  const references = await classifyAgentReferences(collectEdgeAgentIds(edges), userId, userRole, {
    selfAgentId: parentAgent.id,
    parentAgent,
  });
  return { selfReferential, ...references };
};

/**
 * Validates `subagents.agent_ids` more strictly than edges: both
 * missing AND unauthorized ids are errors. `subagents.agent_ids`
 * can't self-reference (subagents spawn *other* agents), so a
 * missing id is always a typo or a reference to a deleted agent —
 * `initializeClient` would silently drop it at runtime, leaving the
 * persisted config out of sync with actual spawn targets (Codex P2).
 * Returning the split lets the caller report each bucket with the
 * appropriate status.
 */
const validateSubagentReferences = (subagents, userId, userRole, parentAgent) =>
  classifyAgentReferences(subagents?.agent_ids ?? [], userId, userRole, { parentAgent });

/** Validates sequential-chain targets with the same relationship guarantees. */
const validateChainReferences = (agentIds, userId, userRole, parentAgent) =>
  classifyAgentReferences(agentIds ?? [], userId, userRole, { parentAgent });

const getRelationshipConfigForValidation = (incoming, existing, classificationChanged) => {
  if (incoming !== undefined) {
    return incoming;
  }
  return classificationChanged ? existing : undefined;
};

const hasUnavailableAgentReferences = ({ missing, unauthorized }) =>
  missing.length > 0 || unauthorized.length > 0;

const rejectUnavailableAgentReferences = (res) =>
  res.status(403).json({
    error: 'One or more referenced agents are unavailable',
  });

const isAgentCapabilityEnabled = (req, capability) => {
  const capabilities = req.config?.endpoints?.[EModelEndpoint.agents]?.capabilities;
  return Array.isArray(capabilities) && capabilities.includes(capability);
};

/**
 * Returns true when the agents-endpoint `subagents` capability is
 * enabled in this request's resolved app config. When disabled,
 * `initializeClient` already strips the `subagents` block at runtime
 * so persisted `agent_ids` are inert — gating the ACL check on this
 * keeps stale references in legacy records from blocking unrelated
 * edits after a capability-off rollback (Codex P2).
 * @param {Express.Request} req
 */
const isSubagentsCapabilityEnabled = (req) =>
  isAgentCapabilityEnabled(req, AgentCapabilities.subagents);

const isChainCapabilityEnabled = (req) => isAgentCapabilityEnabled(req, AgentCapabilities.chain);

/**
 * Filters tools to only include those the user is authorized to use.
 * MCP tools must match the exact format `{toolName}_mcp_{serverName}` (exactly 2 segments).
 * Multi-delimiter keys are rejected to prevent authorization/execution mismatch.
 * Non-MCP tools must appear in availableTools (global tool cache) or systemTools.
 *
 * When `existingTools` is provided and the MCP registry is unavailable (e.g. server restart),
 * tools already present on the agent are preserved rather than stripped — they were validated
 * when originally added, and we cannot re-verify them without the registry.
 * @param {object} params
 * @param {string[]} params.tools - Raw tool strings from the request
 * @param {string} params.userId - Requesting user ID for MCP server access check
 * @param {string} [params.role] - Requesting user's role for ACL principal resolution
 * @param {object} [params.user] - Requesting user for MCP server use permission checks
 * @param {{ canUseServers: (user?: object) => Promise<boolean> }} [params.mcpPermissionContext] - Request-scoped MCP permission context
 * @param {Record<string, unknown>} params.availableTools - Global non-MCP tool cache
 * @param {string[]} [params.existingTools] - Tools already persisted on the agent document
 * @returns {Promise<string[]>} Only the authorized subset of tools
 */
const filterAuthorizedTools = async ({
  tools,
  userId,
  role,
  user,
  mcpPermissionContext,
  availableTools,
  existingTools,
  configServers,
}) => {
  const filteredTools = [];
  let mcpServerConfigs;
  let registryUnavailable = false;
  const existingToolSet = existingTools?.length ? new Set(existingTools) : null;
  const hasMCPTools = tools.some((tool) => tool?.includes(Constants.mcp_delimiter));
  const canUseMCP = hasMCPTools
    ? await (mcpPermissionContext
        ? mcpPermissionContext.canUseServers(user)
        : userCanUseMCPServers(user))
    : true;
  let loggedMCPDenied = false;

  for (const tool of tools) {
    const isActionToolName = typeof tool === 'string' && isActionTool(tool);
    const isMCPTool = tool?.includes(Constants.mcp_delimiter) && !isActionToolName;

    if (!isMCPTool) {
      if (availableTools[tool] || systemTools[tool] || isActionToolName) {
        filteredTools.push(tool);
      }
      continue;
    }

    if (!canUseMCP) {
      if (!loggedMCPDenied) {
        logger.warn(`[filterAuthorizedTools] User ${userId} lacks MCP server use permission`);
        loggedMCPDenied = true;
      }
      continue;
    }

    if (mcpServerConfigs === undefined) {
      try {
        mcpServerConfigs =
          (role
            ? await getMCPServersRegistry().getAllServerConfigs(userId, configServers, role)
            : await getMCPServersRegistry().getAllServerConfigs(userId, configServers)) ?? {};
      } catch (e) {
        logger.warn(
          '[filterAuthorizedTools] MCP registry unavailable, filtering all MCP tools',
          e.message,
        );
        mcpServerConfigs = {};
        registryUnavailable = true;
      }
    }

    const parts = tool.split(Constants.mcp_delimiter);
    if (parts.length !== 2) {
      logger.warn(
        `[filterAuthorizedTools] Rejected malformed MCP tool key "${tool}" for user ${userId}`,
      );
      continue;
    }

    if (registryUnavailable && existingToolSet?.has(tool)) {
      filteredTools.push(tool);
      continue;
    }

    const [, serverName] = parts;
    if (!serverName || !Object.hasOwn(mcpServerConfigs, serverName)) {
      logger.warn(
        `[filterAuthorizedTools] Rejected MCP tool "${tool}" — server "${serverName}" not accessible to user ${userId}`,
      );
      continue;
    }

    filteredTools.push(tool);
  }

  return filteredTools;
};

/**
 * Removes file IDs from tool resources unless the referenced file is owned by
 * the agent owner.
 * @param {object} params
 * @param {object} params.tool_resources
 * @param {string | object} params.ownerId
 * @param {string} params.logPrefix
 * @returns {Promise<number>} Count of removed file references.
 */
const pruneToolResourceFileIdsForOwner = async ({ tool_resources, ownerId, logPrefix }) => {
  const referencedFileIds = collectToolResourceFileIds(tool_resources);
  if (referencedFileIds.length === 0) {
    return 0;
  }
  if (!ownerId) {
    return stripFileIdsFromToolResources(tool_resources, referencedFileIds).removedCount;
  }
  const ownerIdStr = ownerId.toString();

  try {
    const ownerFiles = await db.getFiles(
      { file_id: { $in: referencedFileIds }, user: ownerIdStr },
      null,
      {
        file_id: 1,
        user: 1,
      },
    );
    const allowedIds = new Set(
      (ownerFiles ?? [])
        .filter((file) => file.user && file.user.toString() === ownerIdStr)
        .map((file) => file.file_id),
    );
    const disallowedIds = referencedFileIds.filter((id) => !allowedIds.has(id));
    if (disallowedIds.length > 0) {
      logger.warn(`${logPrefix} Pruning ${disallowedIds.length} invalid file reference(s)`);
      return stripFileIdsFromToolResources(tool_resources, disallowedIds).removedCount;
    }
    return 0;
  } catch (fileCheckError) {
    logger.warn(`${logPrefix} File ownership check failed, pruning incoming file references`, {
      error: fileCheckError?.message,
    });
    return stripFileIdsFromToolResources(tool_resources, referencedFileIds).removedCount;
  }
};

/**
 * Creates an Agent.
 * @route POST /Agents
 * @param {ServerRequest} req - The request object.
 * @param {AgentCreateParams} req.body - The request body.
 * @param {ServerResponse} res - The response object.
 * @returns {Promise<Agent>} 201 - success response - application/json
 */
const createAgentHandler = async (req, res) => {
  try {
    const validatedData = agentCreateSchema.parse(req.body);
    const { tools = [], ...agentData } = removeNullishValues(validatedData);
    preserveExplicitNullReasoningEffort(validatedData, agentData);
    normalizeAgentReasoningFields(agentData);

    if (agentData.model_parameters && typeof agentData.model_parameters === 'object') {
      agentData.model_parameters = removeNullishValues(agentData.model_parameters, true);
    }

    const { id: userId, role: userRole } = req.user;
    agentData.id = `agent_${nanoid()}`;
    if (agentData.edges?.length) {
      agentData.edges = rewriteCreateEdgeSelfReferences(agentData.edges, agentData.id);
    }

    if (agentData.tool_resources) {
      await pruneToolResourceFileIdsForOwner({
        tool_resources: agentData.tool_resources,
        ownerId: userId,
        logPrefix: '[/Agents]',
      });
    }

    if (agentData.edges?.length) {
      const { selfReferential, missing, unauthorized, incompatible } =
        await validateEdgeAgentReferences(agentData.edges, userId, userRole, agentData);
      if (selfReferential.length > 0) {
        return res.status(400).json({
          error: 'Relationships cannot connect an endpoint to itself',
          agent_ids: selfReferential,
        });
      }
      if (hasUnavailableAgentReferences({ missing, unauthorized })) {
        return rejectUnavailableAgentReferences(res);
      }
      if (incompatible.length > 0) {
        return res.status(400).json({
          error: 'One or more agents referenced in edges have an incompatible data classification',
          agent_ids: incompatible,
        });
      }
    }

    /**
     * Only validate subagent ACL when the feature is actually enabled
     * on BOTH the endpoint (capability flag in appConfig) AND the
     * agent payload. Runtime (`initializeClient` + `run.ts`) checks
     * `subagents?.enabled` as a truthy predicate — so `undefined` /
     * `null` / missing `enabled` all disable the feature. The ACL
     * check must match exactly: only enforce when `enabled === true`.
     * Otherwise a payload that omits `enabled` (e.g. API clients, or
     * legacy records that never set the field) could 403 here while
     * runtime would happily no-op on the subagent tool. Disable-path
     * is also untouched: toggling `enabled: false` always passes the
     * gate, so a user who lost VIEW on a child can still save the
     * disable edit.
     */
    if (
      isSubagentsCapabilityEnabled(req) &&
      agentData.subagents?.enabled === true &&
      agentData.subagents?.agent_ids?.length
    ) {
      const { missing, unauthorized, incompatible } = await validateSubagentReferences(
        agentData.subagents,
        userId,
        userRole,
        agentData,
      );
      if (hasUnavailableAgentReferences({ missing, unauthorized })) {
        return rejectUnavailableAgentReferences(res);
      }
      if (incompatible.length > 0) {
        return res.status(400).json({
          error:
            'One or more agents referenced in subagents have an incompatible data classification',
          agent_ids: incompatible,
        });
      }
    }

    if (isChainCapabilityEnabled(req) && agentData.agent_ids?.length) {
      const { missing, unauthorized, incompatible } = await validateChainReferences(
        agentData.agent_ids,
        userId,
        userRole,
        agentData,
      );
      if (hasUnavailableAgentReferences({ missing, unauthorized })) {
        return rejectUnavailableAgentReferences(res);
      }
      if (incompatible.length > 0) {
        return res.status(400).json({
          error:
            'One or more agents referenced in the chain have an incompatible data classification',
          agent_ids: incompatible,
        });
      }
    }

    agentData.author = userId;
    agentData.tools = [];
    agentData.visibility = agentData.visibility ?? AgentVisibility.PRIVATE;
    agentData.governance = {
      status: AgentGovernanceStatus.DRAFT,
      isOfficial: false,
    };

    const hasMCPTools = tools.some((t) => t?.includes(Constants.mcp_delimiter));
    const [availableTools, configServers] = await Promise.all([
      getCachedTools().then((t) => t ?? {}),
      hasMCPTools ? resolveConfigServers(req) : Promise.resolve(undefined),
    ]);
    const mcpPermissionContext = createMCPPermissionContext(req);
    agentData.tools = await filterAuthorizedTools({
      tools,
      userId,
      role: userRole,
      user: req.user,
      mcpPermissionContext,
      availableTools,
      configServers,
    });

    await validateProtectedBAgentPayload({ agentData });

    const agent = await createAgent(agentData);
    await syncMarketplacePublicAccess(agent, userId);

    try {
      await Promise.all([
        grantPermission({
          principalType: PrincipalType.USER,
          principalId: userId,
          resourceType: ResourceType.AGENT,
          resourceId: agent._id,
          accessRoleId: AccessRoleIds.AGENT_OWNER,
          grantedBy: userId,
        }),
        grantPermission({
          principalType: PrincipalType.USER,
          principalId: userId,
          resourceType: ResourceType.REMOTE_AGENT,
          resourceId: agent._id,
          accessRoleId: AccessRoleIds.REMOTE_AGENT_OWNER,
          grantedBy: userId,
        }),
      ]);
      logger.debug(
        `[createAgent] Granted owner permissions to user ${userId} for agent ${agent.id}`,
      );
    } catch (permissionError) {
      logger.error(
        `[createAgent] Failed to grant owner permissions for agent ${agent.id}:`,
        permissionError,
      );
    }

    try {
      await recordAgentUsage({
        userId,
        agentId: agent._id,
        lastUsedAt: new Date(),
      });
    } catch (usageError) {
      logger.warn(`[createAgent] Failed to seed sidebar usage for agent ${agent.id}`, usageError);
    }

    res.status(201).json(agent);
  } catch (error) {
    if (error instanceof z.ZodError) {
      logger.error('[/Agents] Validation error', error.issues);
      return res.status(400).json({ error: 'Invalid request data', details: error.issues });
    }
    logger.error('[/Agents] Error creating agent', error);
    res.status(getStatusCode(error)).json({ error: error.message });
  }
};

/**
 * Retrieves an Agent by ID.
 * @route GET /Agents/:id
 * @param {object} req - Express Request
 * @param {object} req.params - Request params
 * @param {string} req.params.id - Agent identifier.
 * @param {object} req.user - Authenticated user information
 * @param {string} req.user.id - User ID
 * @returns {Promise<Agent>} 200 - success response - application/json
 * @returns {Error} 404 - Agent not found
 */
const getAgentHandler = async (req, res, expandProperties = false) => {
  try {
    const id = req.params.id;
    const author = req.user.id;

    // Permissions are validated by middleware before calling this function
    // Simply load the agent by ID
    const agent = await getAgent({ id });

    if (!agent || agent.governance?.status === AgentGovernanceStatus.DELETED) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    agent.version = agent.versions ? agent.versions.length : 0;

    if (agent.avatar && agent.avatar?.source === FileSources.s3) {
      try {
        agent.avatar = {
          ...agent.avatar,
          filepath: await refreshS3Url(agent.avatar),
        };
      } catch (e) {
        logger.warn('[/Agents/:id] Failed to refresh S3 URL', e);
      }
    }

    agent.author = agent.author.toString();

    // @deprecated - isCollaborative replaced by ACL permissions
    agent.isCollaborative = !!agent.isCollaborative;

    // Check if agent is public
    const isPublic = await hasPublicPermission({
      resourceType: ResourceType.AGENT,
      resourceId: agent._id,
      requiredPermissions: PermissionBits.VIEW,
    });
    agent.isPublic = isPublic;

    if (agent.author !== author) {
      delete agent.author;
    }

    // Express supplies `next` as the third argument on the VIEW route; it is not EDIT approval.
    if (expandProperties !== true) {
      // VIEW permission: Basic agent info only
      return res.status(200).json({
        _id: agent._id,
        id: agent.id,
        name: agent.name,
        name_en: agent.name_en,
        name_fr: agent.name_fr,
        description: agent.description,
        description_en: agent.description_en,
        description_fr: agent.description_fr,
        avatar: agent.avatar,
        visualMode: agent.visualMode,
        iconKey: agent.iconKey,
        author: agent.author,
        provider: agent.provider,
        model: agent.model,
        dataClassification: agent.dataClassification,
        // The VIEW composer needs upload capability hints, not private tool configuration.
        tools: Array.isArray(agent.tools)
          ? agent.tools.filter((name) => name === Tools.execute_code || name === Tools.file_search)
          : [],
        reasoning_effort: getAgentReasoningEffort(agent),
        allow_reasoning_effort_override: getAgentAllowReasoningEffortOverride(agent),
        projectIds: agent.projectIds,
        // @deprecated - isCollaborative replaced by ACL permissions
        isCollaborative: agent.isCollaborative,
        model_parameters: getSafeModelParameters(agent.model_parameters),
        isPublic: agent.isPublic,
        version: agent.version,
        category: agent.category,
        support_contact: agent.support_contact,
        governance: agent.governance,
        visibility: agent.visibility,
        conversation_starters: agent.conversation_starters,
        conversation_starters_fr: agent.conversation_starters_fr,
        // Safe metadata
        createdAt: agent.createdAt,
        updatedAt: agent.updatedAt,
      });
    }

    // EDIT permission: Full agent details including sensitive configuration
    return res.status(200).json(agent);
  } catch (error) {
    logger.error('[/Agents/:id] Error retrieving agent', error);
    res.status(500).json({ error: error.message });
  }
};

/**
 * Updates an Agent.
 * @route PATCH /Agents/:id
 * @param {object} req - Express Request
 * @param {object} req.params - Request params
 * @param {string} req.params.id - Agent identifier.
 * @param {AgentUpdateParams} req.body - The Agent update parameters.
 * @returns {Promise<Agent>} 200 - success response - application/json
 */
const updateAgentHandler = async (req, res) => {
  try {
    const id = req.params.id;
    const validatedData = agentUpdateSchema.parse(req.body);
    // Preserve explicit null for avatar to allow resetting the avatar
    const { avatar: avatarField, _id, ...rest } = validatedData;
    const updateData = removeNullishValues(rest);
    preserveExplicitNullReasoningEffort(validatedData, updateData);
    normalizeAgentReasoningFields(updateData);

    if (updateData.model_parameters && typeof updateData.model_parameters === 'object') {
      updateData.model_parameters = removeNullishValues(updateData.model_parameters, true);
    }

    if (avatarField === null) {
      updateData.avatar = avatarField;
    }

    const existingAgent = await getAgent({ id });
    if (!existingAgent) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    const existingClassification = existingAgent.dataClassification ?? 'unclassified';
    const classificationChanged =
      updateData.dataClassification !== undefined &&
      updateData.dataClassification !== existingClassification;
    const relationshipParent = {
      id,
      dataClassification: updateData.dataClassification ?? existingClassification,
    };
    const edgesToValidate = getRelationshipConfigForValidation(
      updateData.edges,
      existingAgent.edges,
      classificationChanged,
    );

    if (edgesToValidate?.length) {
      const { id: userId, role: userRole } = req.user;
      const { selfReferential, missing, unauthorized, incompatible } =
        await validateEdgeAgentReferences(edgesToValidate, userId, userRole, relationshipParent);
      if (selfReferential.length > 0) {
        return res.status(400).json({
          error: 'Relationships cannot connect an endpoint to itself',
          agent_ids: selfReferential,
        });
      }
      if (hasUnavailableAgentReferences({ missing, unauthorized })) {
        return rejectUnavailableAgentReferences(res);
      }
      if (incompatible.length > 0) {
        return res.status(400).json({
          error: 'One or more agents referenced in edges have an incompatible data classification',
          agent_ids: incompatible,
        });
      }
    }

    /** Same guard as the create path: capability on the endpoint,
     *  AND `subagents.enabled === true` on the payload (runtime's
     *  truthy check treats `undefined` / `null` / `false` as
     *  disabled, so the ACL check must too). Missing or explicitly-
     *  disabled payloads always pass the gate — that preserves the
     *  "can always save a disable edit" behavior a user might need
     *  after losing VIEW on a referenced child. */
    const subagentsToValidate = getRelationshipConfigForValidation(
      updateData.subagents,
      existingAgent.subagents,
      classificationChanged,
    );
    if (
      (classificationChanged || isSubagentsCapabilityEnabled(req)) &&
      subagentsToValidate?.enabled === true &&
      subagentsToValidate?.agent_ids?.length
    ) {
      const { id: userId, role: userRole } = req.user;
      const { missing, unauthorized, incompatible } = await validateSubagentReferences(
        subagentsToValidate,
        userId,
        userRole,
        relationshipParent,
      );
      if (hasUnavailableAgentReferences({ missing, unauthorized })) {
        return rejectUnavailableAgentReferences(res);
      }
      if (incompatible.length > 0) {
        return res.status(400).json({
          error:
            'One or more agents referenced in subagents have an incompatible data classification',
          agent_ids: incompatible,
        });
      }
    }

    const chainAgentIdsToValidate = getRelationshipConfigForValidation(
      updateData.agent_ids,
      existingAgent.agent_ids,
      classificationChanged,
    );
    if (
      (classificationChanged || isChainCapabilityEnabled(req)) &&
      chainAgentIdsToValidate?.length
    ) {
      const { id: userId, role: userRole } = req.user;
      const { missing, unauthorized, incompatible } = await validateChainReferences(
        chainAgentIdsToValidate,
        userId,
        userRole,
        relationshipParent,
      );
      if (hasUnavailableAgentReferences({ missing, unauthorized })) {
        return rejectUnavailableAgentReferences(res);
      }
      if (incompatible.length > 0) {
        return res.status(400).json({
          error:
            'One or more agents referenced in the chain have an incompatible data classification',
          agent_ids: incompatible,
        });
      }
    }

    // Convert OCR to context in incoming updateData
    convertOcrToContextInPlace(updateData);

    // Convert legacy OCR tool resource to context format in existing agent
    const ocrConversion = mergeAgentOcrConversion(existingAgent, updateData);
    if (ocrConversion.tool_resources) {
      updateData.tool_resources = ocrConversion.tool_resources;
    }
    if (ocrConversion.tools) {
      updateData.tools = ocrConversion.tools;
    }

    if (updateData.tool_resources) {
      await pruneToolResourceFileIdsForOwner({
        tool_resources: updateData.tool_resources,
        ownerId: existingAgent.author,
        logPrefix: `[/Agents/:id] Agent ${id}`,
      });
    }

    const isMCPTool = (t) =>
      typeof t === 'string' && t.includes(Constants.mcp_delimiter) && !isActionTool(t);
    const hasToolUpdate = updateData.tools !== undefined;
    const editingOwnAgent = existingAgent.author?.toString() === req.user.id;
    const existingTools = existingAgent.tools ?? [];
    const effectiveTools = (hasToolUpdate ? updateData.tools : existingAgent.tools) ?? [];
    const requestedMCPTools = effectiveTools.filter(isMCPTool);
    const existingMCPTools = existingTools.filter(isMCPTool);

    if (requestedMCPTools.length > 0 || (hasToolUpdate && existingMCPTools.length > 0)) {
      const mcpPermissionContext = createMCPPermissionContext(req);
      if (!(await mcpPermissionContext.canUseServers(req.user))) {
        if (editingOwnAgent) {
          updateData.tools = effectiveTools.filter((t) => !isMCPTool(t));
        } else if (hasToolUpdate) {
          const existingMCPToolSet = new Set(existingMCPTools);
          const nextTools = updateData.tools.filter(
            (t) => !isMCPTool(t) || existingMCPToolSet.has(t),
          );
          const nextToolSet = new Set(nextTools);
          for (const existingMCPTool of existingMCPTools) {
            if (!nextToolSet.has(existingMCPTool)) {
              nextTools.push(existingMCPTool);
            }
          }
          updateData.tools = nextTools;
        }
      } else if (hasToolUpdate) {
        const existingToolSet = new Set(existingTools);
        const newMCPTools = requestedMCPTools.filter((t) => !existingToolSet.has(t));

        if (newMCPTools.length > 0) {
          const [availableTools, configServers] = await Promise.all([
            getCachedTools().then((t) => t ?? {}),
            resolveConfigServers(req),
          ]);
          const approvedNew = await filterAuthorizedTools({
            tools: newMCPTools,
            userId: req.user.id,
            role: req.user.role,
            user: req.user,
            mcpPermissionContext,
            availableTools,
            configServers,
          });
          const rejectedSet = new Set(newMCPTools.filter((t) => !approvedNew.includes(t)));
          if (rejectedSet.size > 0) {
            updateData.tools = updateData.tools.filter((t) => !rejectedSet.has(t));
          }
        }
      }
    }

    await validateProtectedBAgentPayload({
      agentData: updateData,
      existingAgent,
    });

    let updatedAgent =
      Object.keys(updateData).length > 0
        ? await updateAgent({ id }, updateData, {
            updatingUserId: req.user.id,
          })
        : existingAgent;

    await syncMarketplacePublicAccess(updatedAgent, req.user.id);

    // Add version count to the response
    updatedAgent.version = updatedAgent.versions ? updatedAgent.versions.length : 0;

    if (updatedAgent.author) {
      updatedAgent.author = updatedAgent.author.toString();
    }

    if (updatedAgent.author !== req.user.id) {
      delete updatedAgent.author;
    }

    return res.json(updatedAgent);
  } catch (error) {
    if (error instanceof z.ZodError) {
      logger.error('[/Agents/:id] Validation error', error.issues);
      return res.status(400).json({ error: 'Invalid request data', details: error.issues });
    }

    logger.error('[/Agents/:id] Error updating Agent', error);

    if (error.statusCode === 409) {
      return res.status(409).json({
        error: error.message,
        details: error.details,
      });
    }

    res.status(getStatusCode(error)).json({ error: error.message });
  }
};

/**
 * Duplicates an Agent based on the provided ID.
 * @route POST /Agents/:id/duplicate
 * @param {object} req - Express Request
 * @param {object} req.params - Request params
 * @param {string} req.params.id - Agent identifier.
 * @returns {Promise<Agent>} 201 - success response - application/json
 */
const duplicateAgentHandler = async (req, res) => {
  const { id } = req.params;
  const { id: userId } = req.user;
  const sensitiveFields = ['api_key', 'oauth_client_id', 'oauth_client_secret'];

  try {
    const agent = await getAgent({ id });
    if (!agent) {
      return res.status(404).json({
        error: 'Agent not found',
        status: 'error',
      });
    }

    const {
      id: _id,
      _id: __id,
      author: _author,
      createdAt: _createdAt,
      updatedAt: _updatedAt,
      tool_resources: _tool_resources = {},
      versions: _versions,
      __v: _v,
      ...cloneData
    } = agent;
    cloneData.name = `${agent.name} (${new Date().toLocaleString('en-US', {
      dateStyle: 'short',
      timeStyle: 'short',
      hour12: false,
    })})`;
    cloneData.governance = {
      status: AgentGovernanceStatus.DRAFT,
      isOfficial: false,
    };
    cloneData.visibility = AgentVisibility.PRIVATE;
    cloneData.governanceEvents = [];
    cloneData.is_promoted = false;

    if (_tool_resources?.[EToolResources.context]) {
      cloneData.tool_resources = {
        [EToolResources.context]: _tool_resources[EToolResources.context],
      };
    }

    if (_tool_resources?.[EToolResources.ocr]) {
      cloneData.tool_resources = {
        /** Legacy conversion from `ocr` to `context` */
        [EToolResources.context]: {
          ...(_tool_resources[EToolResources.context] ?? {}),
          ..._tool_resources[EToolResources.ocr],
        },
      };
    }

    const newAgentId = `agent_${nanoid()}`;
    const newAgentData = Object.assign(cloneData, {
      id: newAgentId,
      author: userId,
    });

    const newActionsList = [];
    const originalActions = (await getActions({ agent_id: id }, true)) ?? [];
    const promises = [];

    /**
     * Duplicates an action and returns the new action ID.
     * @param {Action} action
     * @returns {Promise<string>}
     */
    const duplicateAction = async (action) => {
      const newActionId = nanoid();
      const { domain } = action.metadata;
      const fullActionId = `${domain}${actionDelimiter}${newActionId}`;

      // Sanitize sensitive metadata before persisting
      const filteredMetadata = { ...(action.metadata || {}) };
      for (const field of sensitiveFields) {
        delete filteredMetadata[field];
      }

      const newAction = await updateAction(
        { action_id: newActionId, agent_id: newAgentId },
        {
          metadata: filteredMetadata,
          agent_id: newAgentId,
          user: userId,
        },
      );

      newActionsList.push(newAction);
      return fullActionId;
    };

    for (const action of originalActions) {
      promises.push(
        duplicateAction(action).catch((error) => {
          logger.error('[/agents/:id/duplicate] Error duplicating Action:', error);
        }),
      );
    }

    const agentActions = await Promise.all(promises);
    newAgentData.actions = agentActions;

    if (newAgentData.tools?.length) {
      const [availableTools, configServers] = await Promise.all([
        getCachedTools().then((t) => t ?? {}),
        resolveConfigServers(req),
      ]);
      const mcpPermissionContext = createMCPPermissionContext(req);
      newAgentData.tools = await filterAuthorizedTools({
        tools: newAgentData.tools,
        userId,
        role: req.user.role,
        user: req.user,
        mcpPermissionContext,
        availableTools,
        configServers,
        existingTools: newAgentData.tools,
      });
    }

    if (newAgentData.tool_resources) {
      await pruneToolResourceFileIdsForOwner({
        tool_resources: newAgentData.tool_resources,
        ownerId: userId,
        logPrefix: '[/Agents/:id/duplicate]',
      });
    }

    await validateProtectedBAgentPayload({
      agentData: newAgentData,
    });

    const newAgent = await db.createAgent(newAgentData);
    await syncMarketplacePublicAccess(newAgent, userId);

    try {
      await Promise.all([
        grantPermission({
          principalType: PrincipalType.USER,
          principalId: userId,
          resourceType: ResourceType.AGENT,
          resourceId: newAgent._id,
          accessRoleId: AccessRoleIds.AGENT_OWNER,
          grantedBy: userId,
        }),
        grantPermission({
          principalType: PrincipalType.USER,
          principalId: userId,
          resourceType: ResourceType.REMOTE_AGENT,
          resourceId: newAgent._id,
          accessRoleId: AccessRoleIds.REMOTE_AGENT_OWNER,
          grantedBy: userId,
        }),
      ]);
      logger.debug(
        `[duplicateAgent] Granted owner permissions to user ${userId} for duplicated agent ${newAgent.id}`,
      );
    } catch (permissionError) {
      logger.error(
        `[duplicateAgent] Failed to grant owner permissions for duplicated agent ${newAgent.id}:`,
        permissionError,
      );
    }

    try {
      await recordAgentUsage({
        userId,
        agentId: newAgent._id,
        lastUsedAt: new Date(),
      });
    } catch (usageError) {
      logger.warn(
        `[duplicateAgent] Failed to seed sidebar usage for agent ${newAgent.id}`,
        usageError,
      );
    }

    return res.status(201).json({
      agent: newAgent,
      actions: newActionsList,
    });
  } catch (error) {
    logger.error('[/Agents/:id/duplicate] Error duplicating Agent:', error);

    res.status(getStatusCode(error)).json({ error: error.message });
  }
};

const getAgentDeletePreviewHandler = async (req, res) => {
  try {
    const agent = await getAgent({ id: req.params.id });
    if (!agent) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    if (!(await canManageAgentOwnership(agent, req.user))) {
      return res.status(403).json({ error: 'Only the agent owner or an admin can delete' });
    }

    const sharedPrincipals = await getAgentSharedPrincipals(agent);
    return res.status(200).json({
      agentId: agent.id,
      confirmationNames: getAgentConfirmationNames(agent),
      isMarketplacePublished: isPublishedMarketplaceAgent(agent),
      sharedPrincipals,
    });
  } catch (error) {
    logger.error('[/Agents/:id/delete-preview] Error building Agent delete preview', error);
    return res.status(500).json({ error: error.message });
  }
};

/**
 * Soft-deletes an Agent based on the provided ID.
 * @route DELETE /Agents/:id
 * @param {object} req - Express Request
 * @param {object} req.params - Request params
 * @param {string} req.params.id - Agent identifier.
 * @returns {Promise<Agent>} 200 - success response - application/json
 */
const deleteAgentHandler = async (req, res) => {
  try {
    const { confirmationName } = deleteAgentSchema.parse(req.body ?? {});
    const id = req.params.id;
    const agent = await getAgent({ id });
    if (!agent) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    if (!(await canManageAgentOwnership(agent, req.user))) {
      await trackAuditEvent(req, {
        eventName: 'audit.agent.soft_deleted',
        category: 'agent',
        outcome: 'rejected',
        markHandled: true,
        metadata: {
          agentId: id,
          reason: 'not_owner_or_admin',
        },
      });
      return res.status(403).json({ error: 'Only the agent owner or an admin can delete' });
    }

    if (isPublishedMarketplaceAgent(agent)) {
      await trackAuditEvent(req, {
        eventName: 'audit.agent.soft_deleted',
        category: 'agent',
        outcome: 'rejected',
        markHandled: true,
        metadata: {
          agentId: id,
          reason: 'published_marketplace_agent',
        },
      });
      return res.status(409).json({
        error: 'Agent must be removed from the marketplace before deleting',
        code: 'AGENT_MARKETPLACE_DELETE_BLOCKED',
      });
    }

    const confirmationNames = getAgentConfirmationNames(agent);
    if (!confirmationNames.includes(confirmationName.trim())) {
      await trackAuditEvent(req, {
        eventName: 'audit.agent.soft_deleted',
        category: 'agent',
        outcome: 'rejected',
        markHandled: true,
        metadata: {
          agentId: id,
          reason: 'confirmation_name_mismatch',
        },
      });
      return res.status(400).json({ error: 'Confirmation name does not match this agent' });
    }

    const sharedPrincipals = await getAgentSharedPrincipals(agent);
    await softDeleteAgent({ id }, { deletedBy: req.user.id });

    await trackAuditEvent(req, {
      eventName: 'audit.agent.soft_deleted',
      category: 'agent',
      outcome: 'success',
      markHandled: true,
      metadata: {
        agentId: id,
        sharedPrincipalCount: sharedPrincipals.length,
        deletedByAdmin: req.user.role === SystemRoles.ADMIN,
      },
    });

    return res.json({ message: 'Agent deleted' });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid delete request payload.' });
    }

    logger.error('[/Agents/:id] Error deleting Agent', error);
    res.status(500).json({ error: error.message });
  }
};

const transferAgentOwnershipHandler = async (req, res) => {
  try {
    const { ownerId, confirmationName } = transferAgentOwnershipSchema.parse(req.body ?? {});
    if (!mongoose.Types.ObjectId.isValid(ownerId)) {
      return res.status(400).json({ error: 'Invalid ownerId' });
    }

    const [existingAgent, newOwner] = await Promise.all([
      getAgent({ id: req.params.id }),
      User.findById(ownerId).lean(),
    ]);

    if (!existingAgent) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    if (!isAgentAuthor(existingAgent, req.user)) {
      return res
        .status(403)
        .json({ error: 'Only the agent owner can transfer ownership from this page' });
    }

    if (!newOwner) {
      return res.status(404).json({ error: 'New owner not found' });
    }

    const confirmationNames = getAgentConfirmationNames(existingAgent);
    if (!confirmationNames.includes(confirmationName.trim())) {
      return res.status(400).json({ error: 'Confirmation name does not match this agent' });
    }

    const previousOwnerId = existingAgent.author?.toString?.() ?? existingAgent.author;
    if (previousOwnerId === ownerId) {
      return res.status(400).json({ error: 'Selected user is already the owner' });
    }

    const occurredAt = new Date();
    const updatedAgent = await updateAgent(
      { id: req.params.id },
      {
        author: ownerId,
        authorName: newOwner.name ?? newOwner.username ?? newOwner.email,
        governanceEvents: appendGovernanceEvent(existingAgent, {
          type: 'ownership_transferred',
          actor: req.user.id,
          occurredAt,
          metadata: {
            previousOwnerId,
            nextOwnerId: ownerId,
          },
        }),
      },
      {
        updatingUserId: req.user.id,
      },
    );

    await Promise.all([
      bulkUpdateResourcePermissions({
        resourceType: ResourceType.AGENT,
        resourceId: updatedAgent._id,
        updatedPrincipals: [
          {
            type: PrincipalType.USER,
            id: ownerId,
            accessRoleId: AccessRoleIds.AGENT_OWNER,
          },
          ...(previousOwnerId
            ? [
                {
                  type: PrincipalType.USER,
                  id: previousOwnerId,
                  accessRoleId: AccessRoleIds.AGENT_EDITOR,
                },
              ]
            : []),
        ],
        revokedPrincipals: [],
        grantedBy: req.user.id,
      }),
      bulkUpdateResourcePermissions({
        resourceType: ResourceType.REMOTE_AGENT,
        resourceId: updatedAgent._id,
        updatedPrincipals: [
          {
            type: PrincipalType.USER,
            id: ownerId,
            accessRoleId: AccessRoleIds.REMOTE_AGENT_OWNER,
          },
          ...(previousOwnerId
            ? [
                {
                  type: PrincipalType.USER,
                  id: previousOwnerId,
                  accessRoleId: AccessRoleIds.REMOTE_AGENT_EDITOR,
                },
              ]
            : []),
        ],
        revokedPrincipals: [],
        grantedBy: req.user.id,
      }),
    ]);

    const reloadedAgent = await Agent.findOne({ id: req.params.id }).lean();
    await createAgentOwnershipTransferNotification({
      agent: reloadedAgent,
      actor: req.user,
      actorUserId: req.user.id,
      ownerId,
    });

    return res.status(200).json(normalizeGovernance(reloadedAgent));
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid request data', details: error.issues });
    }

    logger.error('[/Agents/:id/ownership] Error transferring Agent ownership', error);
    res.status(500).json({ error: error.message });
  }
};

/**
 * Lists agents using ACL-aware permissions (ownership + explicit shares).
 * @route GET /Agents
 * @param {object} req - Express Request
 * @param {object} req.query - Request query
 * @param {string} [req.query.user] - The user ID of the agent's author.
 * @returns {Promise<AgentListResponse>} 200 - success response - application/json
 */
const getListAgentsHandler = async (req, res) => {
  try {
    const userId = req.user.id;
    const {
      category,
      search,
      limit,
      page,
      cursor,
      promoted,
      official,
      marketplace,
      visibility,
      status,
    } = req.query;
    const authoredByCurrentUser = isEnabledQueryParam(req.query.authoredByCurrentUser);
    const sharedToCurrentUser = isEnabledQueryParam(req.query.sharedToCurrentUser);
    const selectedCategories = normalizeMarketplaceCategoryFilter(category);
    const includesOfficialCategory = selectedCategories.includes('official');
    const standardCategories = selectedCategories.filter((value) => value !== 'official');
    let requiredPermission = req.query.requiredPermission;
    if (typeof requiredPermission === 'string') {
      requiredPermission = parseInt(requiredPermission, 10);
      if (isNaN(requiredPermission)) {
        requiredPermission = PermissionBits.VIEW;
      }
    } else if (typeof requiredPermission !== 'number') {
      requiredPermission = PermissionBits.VIEW;
    }
    const canReturnSkillConfig = hasEditBit(requiredPermission);
    // Base filter
    const filter = { ...activeAgentStatusFilter };
    const andFilters = [];

    if (visibility && Object.values(AgentVisibility).includes(visibility)) {
      filter.visibility = visibility;
    }

    if (
      status &&
      status !== AgentGovernanceStatus.DELETED &&
      Object.values(AgentGovernanceStatus).includes(status)
    ) {
      filter['governance.status'] = status;
    }

    if (authoredByCurrentUser && mongoose.Types.ObjectId.isValid(userId)) {
      filter.author = new mongoose.Types.ObjectId(userId);
    }

    let categoryFilter = null;
    if (standardCategories.length === 1) {
      categoryFilter = { category: standardCategories[0] };
    } else if (standardCategories.length > 1) {
      categoryFilter = { category: { $in: standardCategories } };
    }

    if (categoryFilter && includesOfficialCategory) {
      andFilters.push({
        $or: [buildOfficialFilter(true), categoryFilter],
      });
    } else if (categoryFilter) {
      Object.assign(filter, categoryFilter);
    }

    if (promoted === '1') {
      filter.is_promoted = true;
    } else if (promoted === '0') {
      filter.is_promoted = { $ne: true };
    }

    const shouldFilterOfficial =
      official === '1' || (includesOfficialCategory && standardCategories.length === 0);
    if (shouldFilterOfficial) {
      Object.assign(filter, buildOfficialFilter(true));
    } else if (official === '0') {
      Object.assign(filter, buildOfficialFilter(false));
    }

    if (marketplace === '1') {
      filter.visibility = AgentVisibility.MARKETPLACE;
      filter['governance.status'] = AgentGovernanceStatus.PUBLISHED;
    }

    // Handle search filter (escape regex and cap length)
    if (search && search.trim() !== '') {
      const safeSearch = escapeRegex(search.trim().slice(0, MAX_SEARCH_LEN));
      const regex = new RegExp(safeSearch, 'i');
      andFilters.push({
        $or: [
          { name: regex },
          { name_en: regex },
          { name_fr: regex },
          { description: regex },
          { description_en: regex },
          { description_fr: regex },
        ],
      });
    }

    if (andFilters.length > 0) {
      filter.$and = andFilters;
    }

    const accessibleIds = sharedToCurrentUser
      ? await getExplicitlySharedAgentIds({
          userId,
          requiredPermissions: requiredPermission,
        })
      : await findAccessibleResources({
          userId,
          role: req.user.role,
          resourceType: ResourceType.AGENT,
          requiredPermissions: requiredPermission,
        });

    if (sharedToCurrentUser && mongoose.Types.ObjectId.isValid(userId)) {
      filter.author = { $ne: new mongoose.Types.ObjectId(userId) };
    }

    const publiclyAccessibleIds = await findPubliclyAccessibleResources({
      resourceType: ResourceType.AGENT,
      requiredPermissions: PermissionBits.VIEW,
    });

    const shouldUsePagePagination =
      marketplace === '1' && page !== undefined && page !== null && page !== '';

    /**
     * Refresh all S3 avatars for this user's accessible agent set (not only the current page)
     * This addresses page-size limits preventing refresh of agents beyond the first page
     */
    const cache = getLogStores(CacheKeys.S3_EXPIRY_INTERVAL);
    const refreshKey = `${userId}:agents_avatar_refresh`;
    let cachedRefresh = await cache.get(refreshKey);
    const isValidCachedRefresh =
      cachedRefresh != null && typeof cachedRefresh === 'object' && cachedRefresh.urlCache != null;
    if (!isValidCachedRefresh) {
      try {
        const fullList = await getListAgentsByAccess({
          accessibleIds,
          otherParams: {},
          limit: MAX_AVATAR_REFRESH_AGENTS,
          after: null,
        });
        const { urlCache } = await refreshListAvatars({
          agents: fullList?.data ?? [],
          userId,
          refreshS3Url,
          updateAgent,
        });
        cachedRefresh = { urlCache };
        await cache.set(refreshKey, cachedRefresh, Time.THIRTY_MINUTES);
      } catch (err) {
        logger.error('[/Agents] Error refreshing avatars for full list: %o', err);
      }
    } else {
      logger.debug('[/Agents] S3 avatar refresh already checked, skipping');
    }

    // Use the new ACL-aware function
    const data = await getListAgentsByAccess({
      accessibleIds,
      otherParams: filter,
      limit,
      after: shouldUsePagePagination ? null : cursor,
      page: shouldUsePagePagination ? page : null,
      includeSkillConfig: true,
    });

    const agents = data?.data ?? [];
    if (!agents.length) {
      return res.json(data);
    }

    let accessibleSkillSet = null;
    if (!canReturnSkillConfig) {
      const accessibleSkillIds = await findAccessibleResources({
        userId,
        role: req.user.role,
        resourceType: ResourceType.SKILL,
        requiredPermissions: PermissionBits.VIEW,
      });
      accessibleSkillSet = new Set(accessibleSkillIds.map((oid) => oid.toString()));
    }

    const publicSet = new Set(publiclyAccessibleIds.map((oid) => oid.toString()));

    const urlCache = cachedRefresh?.urlCache;
    data.data = agents.map((agent) => {
      if (accessibleSkillSet) {
        sanitizeViewerSkillScope(agent, accessibleSkillSet);
      }
      try {
        if (agent?._id && publicSet.has(agent._id.toString())) {
          agent.isPublic = true;
        }
        if (
          urlCache &&
          agent?.id &&
          agent?.avatar?.source === FileSources.s3 &&
          urlCache[agent.id]
        ) {
          agent.avatar = { ...agent.avatar, filepath: urlCache[agent.id] };
        }
      } catch (e) {
        // Silently ignore mapping errors
        void e;
      }
      return canReturnSkillConfig ? agent : toViewListAgent(agent);
    });

    return res.json(data);
  } catch (error) {
    logger.error('[/Agents] Error listing Agents: %o', error);
    res.status(500).json({ error: error.message });
  }
};

const getSidebarAgentsHandler = async (req, res) => {
  const timing = getSidebarTiming();
  const timings = {};

  try {
    const { id: userId, role } = req.user;
    const accessibleIds = await findAccessibleResources({
      userId,
      role,
      resourceType: ResourceType.AGENT,
      requiredPermissions: PermissionBits.VIEW,
    });
    Object.assign(timings, timing.mark('accessLookupMs'));

    const hideLegacyNovaAgent = shouldHideLegacyNovaAgent(req);
    const pinnedAgentIds = (await getPinnedAgentIds(userId)).filter(
      (agentId) => !hideLegacyNovaAgent || agentId !== LEGACY_NOVA_AGENT_ID,
    );
    Object.assign(timings, timing.mark('favoritesLookupMs'));

    if (!accessibleIds.length) {
      logger.debug('[/Agents/sidebar] timings %o', {
        ...timings,
        totalMs: timing.total(),
        accessibleCount: 0,
        pinnedCount: pinnedAgentIds.length,
        returnedCount: 0,
      });
      return res.status(200).json({
        object: 'list',
        data: [],
      });
    }

    const accessibleIdSet = new Set(accessibleIds.map((id) => id.toString()));
    const pinnedAgents = pinnedAgentIds.length
      ? await Agent.find(
          {
            id: getSidebarAgentIdFilter(req, { $in: pinnedAgentIds }),
            _id: { $in: accessibleIds },
            'governance.status': {
              $nin: [
                AgentGovernanceStatus.ARCHIVED,
                AgentGovernanceStatus.DISABLED,
                AgentGovernanceStatus.DELETED,
              ],
            },
          },
          getSidebarAgentProjection(),
        ).lean()
      : [];
    Object.assign(timings, timing.mark('pinnedAgentFetchMs'));

    const usageEntries = await getSidebarUsageEntries({
      userId,
      agentIds: accessibleIds,
      limit: SIDEBAR_AGENT_LIMIT,
    });
    Object.assign(timings, timing.mark('usageLookupMs'));

    const usageMap = new Map(usageEntries.map((entry) => [entry.agent.toString(), entry]));
    const usedAgentIds = usageEntries.map((entry) => entry.agent);
    const pinnedAgentMap = new Map(pinnedAgents.map((agent) => [agent.id, agent]));
    const orderedPinnedAgents = pinnedAgentIds
      .map((id) => pinnedAgentMap.get(id))
      .filter((agent) => agent && accessibleIdSet.has(agent._id.toString()))
      .slice(0, SIDEBAR_AGENT_LIMIT);
    const pinnedDbIdSet = new Set(orderedPinnedAgents.map((agent) => agent._id.toString()));
    const remainingSlots = SIDEBAR_AGENT_LIMIT - orderedPinnedAgents.length;

    let nonPinnedCandidateAgents = [];
    if (remainingSlots > 0) {
      const [recentAgents, fallbackList] = await Promise.all([
        usedAgentIds.length
          ? Agent.find(
              {
                _id: { $in: usedAgentIds },
                ...getSidebarAgentVisibilityFilter(req),
                'governance.status': {
                  $nin: [
                    AgentGovernanceStatus.ARCHIVED,
                    AgentGovernanceStatus.DISABLED,
                    AgentGovernanceStatus.DELETED,
                  ],
                },
              },
              getSidebarAgentProjection(),
            ).lean()
          : Promise.resolve([]),
        getListAgentsByAccess({
          accessibleIds,
          otherParams: {
            ...getSidebarAgentVisibilityFilter(req),
            'governance.status': {
              $nin: [
                AgentGovernanceStatus.ARCHIVED,
                AgentGovernanceStatus.DISABLED,
                AgentGovernanceStatus.DELETED,
              ],
            },
          },
          limit: SIDEBAR_AGENT_LIMIT,
          after: null,
        }),
      ]);

      const recentAgentMap = new Map(recentAgents.map((agent) => [agent._id.toString(), agent]));
      const fallbackAgents = (fallbackList?.data ?? []).filter((agent) => {
        const resourceId = agent._id.toString();
        return !recentAgentMap.has(resourceId) && !pinnedDbIdSet.has(resourceId);
      });
      const orderedRecentAgents = usageEntries
        .map((entry) => recentAgentMap.get(entry.agent.toString()))
        .filter((agent) => agent && !pinnedDbIdSet.has(agent._id.toString()));

      nonPinnedCandidateAgents = orderedRecentAgents.concat(fallbackAgents);
    }
    Object.assign(timings, timing.mark('agentCandidateFetchMs'));

    const permissionResourceIds = orderedPinnedAgents
      .concat(nonPinnedCandidateAgents)
      .map((agent) => agent._id);
    const permissionsMap = permissionResourceIds.length
      ? await getResourcePermissionsMap({
          userId,
          role,
          resourceType: ResourceType.AGENT,
          resourceIds: permissionResourceIds,
        })
      : new Map();
    const editPermissionsMap =
      role === SystemRoles.ADMIN && permissionResourceIds.length
        ? await getExplicitResourcePermissionsMap({
            userId,
            role,
            resourceType: ResourceType.AGENT,
            resourceIds: permissionResourceIds,
          })
        : undefined;
    Object.assign(timings, timing.mark('permissionsLookupMs'));

    const toSidebarRow = (agent) =>
      toSidebarAgent(agent, permissionsMap, usageMap, userId, { role, editPermissionsMap });

    const pinnedRows = orderedPinnedAgents.map((agent, index) => ({
      ...toSidebarRow(agent),
      isPinned: true,
      pinIndex: index,
    }));
    const nonPinnedRows = sortSidebarAgents(
      nonPinnedCandidateAgents.map((agent) => ({
        ...toSidebarRow(agent),
        isPinned: false,
        pinIndex: null,
      })),
    )
      .filter((agent) => isSidebarEligibleStatus(agent.governance?.status))
      .slice(0, remainingSlots);
    const sidebarAgents = pinnedRows
      .concat(nonPinnedRows)
      .filter((agent) => !hideLegacyNovaAgent || agent.id !== LEGACY_NOVA_AGENT_ID)
      .slice(0, SIDEBAR_AGENT_LIMIT);

    const missingUsageAgents = sidebarAgents.filter((agent) => !usageMap.has(agent._id.toString()));
    if (missingUsageAgents.length > 0) {
      void backfillSidebarUsage({
        userId,
        agents: missingUsageAgents,
      });
      missingUsageAgents.forEach((agent) => {
        agent.lastUsedAt = agent.updatedAt ?? new Date();
      });
    }

    if (sidebarAgents.length) {
      const { urlCache } = await refreshListAvatars({
        agents: sidebarAgents,
        userId,
        refreshS3Url,
        updateAgent,
      });

      sidebarAgents.forEach((agent) => {
        if (agent?.id && agent?.avatar?.source === FileSources.s3 && urlCache[agent.id]) {
          agent.avatar = {
            ...agent.avatar,
            filepath: urlCache[agent.id],
          };
        }
      });
    }
    Object.assign(timings, timing.mark('avatarRefreshMs'));

    logger.debug('[/Agents/sidebar] timings %o', {
      ...timings,
      totalMs: timing.total(),
      accessibleCount: accessibleIds.length,
      pinnedCount: pinnedAgentIds.length,
      returnedCount: sidebarAgents.length,
    });

    return res.status(200).json({
      object: 'list',
      data: sidebarAgents.map(
        ({ updatedAt: _updatedAt, author: _author, createdBy: _createdBy, ...agent }) => agent,
      ),
    });
  } catch (error) {
    logger.error('[/Agents/sidebar] Error listing sidebar agents', error);
    return res.status(500).json({ error: error.message });
  }
};

/**
 * Uploads and updates an avatar for a specific agent.
 * @route POST /:agent_id/avatar
 * @param {object} req - Express Request
 * @param {object} req.params - Request params
 * @param {string} req.params.agent_id - The ID of the agent.
 * @param {Express.Multer.File} req.file - The avatar image file.
 * @param {object} req.body - Request body
 * @param {string} [req.body.avatar] - Optional avatar for the agent's avatar.
 * @returns {Promise<void>} 200 - success response - application/json
 */
const uploadAgentAvatarHandler = async (req, res) => {
  try {
    const appConfig = req.config;
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }
    filterFile({ req, file: req.file, image: true, isAvatar: true });
    const { agent_id } = req.params;
    if (!agent_id) {
      return res.status(400).json({ message: 'Agent ID is required' });
    }

    const existingAgent = await getAgent({ id: agent_id });

    if (!existingAgent) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    const buffer = await fs.readFile(req.file.path);
    const fileStrategy = getFileStrategy(appConfig, { isAvatar: true });
    const resizedBuffer = await resizeAvatar({
      userId: req.user.id,
      input: buffer,
    });

    const { processAvatar } = getStrategyFunctions(fileStrategy);
    const avatarUrl = await processAvatar({
      buffer: resizedBuffer,
      userId: req.user.id,
      manual: 'false',
      agentId: agent_id,
      tenantId: req.user.tenantId,
    });

    const image = {
      filepath: avatarUrl,
      source: fileStrategy,
    };

    let _avatar = existingAgent.avatar;

    if (_avatar && _avatar.source) {
      const { deleteFile } = getStrategyFunctions(_avatar.source);
      try {
        await deleteFile(req, {
          filepath: _avatar.filepath,
          user: req.user.id,
          tenantId: req.user.tenantId,
        });
        await db.deleteFileByFilter({ user: req.user.id, filepath: _avatar.filepath });
      } catch (error) {
        logger.error('[/:agent_id/avatar] Error deleting old avatar', error);
      }
    }

    const data = {
      avatar: {
        filepath: image.filepath,
        source: image.source,
      },
    };

    const updatedAgent = await updateAgent({ id: agent_id }, data, {
      updatingUserId: req.user.id,
    });

    try {
      const avatarCache = getLogStores(CacheKeys.S3_EXPIRY_INTERVAL);
      await avatarCache.delete(`${req.user.id}:agents_avatar_refresh`);
    } catch (cacheErr) {
      logger.error('[/:agent_id/avatar] Error invalidating avatar refresh cache', cacheErr);
    }

    res.status(201).json(updatedAgent);
  } catch (error) {
    const message = 'An error occurred while updating the Agent Avatar';
    logger.error(
      `[/:agent_id/avatar] ${message} (${req.params?.agent_id ?? 'unknown agent'})`,
      error,
    );
    res.status(500).json({ message });
  } finally {
    try {
      await fs.unlink(req.file.path);
      logger.debug('[/:agent_id/avatar] Temp. image upload file deleted');
    } catch {
      logger.debug('[/:agent_id/avatar] Temp. image upload file already deleted');
    }
  }
};

/**
 * Reverts an agent to a previous version from its version history.
 * @route PATCH /agents/:id/revert
 * @param {object} req - Express Request object
 * @param {object} req.params - Request parameters
 * @param {string} req.params.id - The ID of the agent to revert
 * @param {object} req.body - Request body
 * @param {number} req.body.version_index - The index of the version to revert to
 * @param {object} req.user - Authenticated user information
 * @param {string} req.user.id - User ID
 * @param {string} req.user.role - User role
 * @param {ServerResponse} res - Express Response object
 * @returns {Promise<Agent>} 200 - The updated agent after reverting to the specified version
 * @throws {Error} 400 - If version_index is missing
 * @throws {Error} 403 - If user doesn't have permission to modify the agent
 * @throws {Error} 404 - If agent not found
 * @throws {Error} 500 - If there's an internal server error during the reversion process
 */
const revertAgentVersionHandler = async (req, res) => {
  try {
    const { id } = req.params;
    const { version_index } = req.body;

    if (version_index === undefined) {
      return res.status(400).json({ error: 'version_index is required' });
    }

    const existingAgent = await getAgent({ id });

    if (!existingAgent) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    // Permissions are enforced via route middleware (ACL EDIT)

    let updatedAgent = await db.revertAgentVersion({ id }, version_index);
    const revertUpdates = {};

    if (updatedAgent.tools?.length) {
      const [availableTools, configServers] = await Promise.all([
        getCachedTools().then((t) => t ?? {}),
        resolveConfigServers(req),
      ]);
      const mcpPermissionContext = createMCPPermissionContext(req);
      const filteredTools = await filterAuthorizedTools({
        tools: updatedAgent.tools,
        userId: req.user.id,
        role: req.user.role,
        user: req.user,
        mcpPermissionContext,
        availableTools,
        configServers,
        existingTools: updatedAgent.tools,
      });
      if (filteredTools.length !== updatedAgent.tools.length) {
        revertUpdates.tools = filteredTools;
      }
    }

    if (updatedAgent.tool_resources) {
      const removedCount = await pruneToolResourceFileIdsForOwner({
        tool_resources: updatedAgent.tool_resources,
        ownerId: existingAgent.author,
        logPrefix: '[/Agents/:id/revert]',
      });
      if (removedCount > 0) {
        revertUpdates.tool_resources = updatedAgent.tool_resources;
      }
    }

    if (Object.keys(revertUpdates).length > 0) {
      updatedAgent = await db.updateAgent({ id }, revertUpdates, { updatingUserId: req.user.id });
    }

    if (updatedAgent.author) {
      updatedAgent.author = updatedAgent.author.toString();
    }

    if (updatedAgent.author !== req.user.id) {
      delete updatedAgent.author;
    }

    return res.json(updatedAgent);
  } catch (error) {
    logger.error('[/agents/:id/revert] Error reverting Agent version', error);
    res.status(500).json({ error: error.message });
  }
};
/**
 * Get all agent categories with counts
 *
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
const getAgentCategories = async (req, res) => {
  try {
    const categories = await getAllCategories();
    const { categoryCounts, officialCount } = await getAccessibleMarketplaceCategoryCounts({
      userId: req.user.id,
      role: req.user.role,
    });
    const formattedCategories = categories.map((category) => ({
      value: category.value,
      label: category.label,
      count: categoryCounts.get(category.value) ?? 0,
      description: category.description,
      iconKey: category.iconKey,
      colorLight: category.colorLight,
      colorDark: category.colorDark,
      isActive: category.isActive,
    }));

    if (officialCount > 0) {
      formattedCategories.unshift({
        value: 'official',
        label: 'Top Picks',
        count: officialCount,
        description: 'Officially curated agents',
        isActive: true,
      });
    }

    formattedCategories.push({
      value: 'all',
      label: 'All',
      description: 'All available agents',
      isActive: true,
    });

    res.status(200).json(formattedCategories);
  } catch (error) {
    logger.error('[/Agents/Marketplace] Error fetching agent categories:', error);
    res.status(500).json({
      error: 'Failed to fetch agent categories',
      userMessage: 'Unable to load categories. Please refresh the page.',
      suggestion: 'Try refreshing the page or check your network connection',
    });
  }
};

const submitAgentForReviewHandler = async (req, res) => {
  try {
    const id = req.params.id;
    const existingAgent = await getAgent({ id });

    if (!existingAgent) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    if (existingAgent.governance?.status === AgentGovernanceStatus.PUBLISHED) {
      return res.status(400).json({ error: 'Published agents do not need review submission' });
    }

    const submittedAt = new Date();
    const updatedAgent = await updateAgent(
      { id },
      {
        governance: {
          ...existingAgent.governance,
          status: AgentGovernanceStatus.IN_REVIEW,
          submittedBy: req.user.id,
          submittedAt,
        },
        governanceEvents: appendGovernanceEvent(existingAgent, {
          type: 'submitted_for_review',
          actor: req.user.id,
          occurredAt: submittedAt,
        }),
      },
      {
        updatingUserId: req.user.id,
      },
    );

    await syncMarketplacePublicAccess(updatedAgent, req.user.id);
    return res.status(200).json(updatedAgent);
  } catch (error) {
    logger.error('[/Agents/:id/submit-for-review] Error submitting agent for review', error);
    return res.status(500).json({ error: error.message });
  }
};

const unpublishAgentHandler = async (req, res) => {
  try {
    const { confirmationName } = unpublishAgentSchema.parse(req.body ?? {});
    const existingAgent = await getAgent({ id: req.params.id });

    if (!existingAgent) {
      return res.status(404).json({ error: 'Agent not found' });
    }

    const isAdmin = req.user.role === SystemRoles.ADMIN;
    const isOwner =
      Boolean(existingAgent.author) && existingAgent.author.toString() === req.user.id?.toString();

    if (!isAdmin && !isOwner) {
      return res.status(403).json({ error: 'Only the agent owner or an admin can unpublish' });
    }

    const confirmationNames = getAgentConfirmationNames(existingAgent);
    if (!confirmationNames.includes(confirmationName.trim())) {
      return res.status(400).json({ error: 'Confirmation name does not match this agent' });
    }

    const occurredAt = new Date();
    const updatedAgent = await updateAgent(
      { id: req.params.id },
      {
        visibility: AgentVisibility.PRIVATE,
        governance: {
          ...existingAgent.governance,
          status: AgentGovernanceStatus.DRAFT,
          pendingPublicShareRequest: undefined,
        },
        governanceEvents: appendGovernanceEvent(existingAgent, {
          type: 'visibility_changed',
          actor: req.user.id,
          occurredAt,
          metadata: {
            previousVisibility: existingAgent.visibility ?? AgentVisibility.PRIVATE,
            nextVisibility: AgentVisibility.PRIVATE,
            trigger: 'owner_unpublish',
          },
        }),
      },
      {
        updatingUserId: req.user.id,
      },
    );

    await syncMarketplacePublicAccess(updatedAgent, req.user.id);
    return res.status(200).json(updatedAgent);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid unpublish request payload.' });
    }

    logger.error('[/Agents/:id/unpublish] Error unpublishing agent', error);
    return res.status(500).json({ error: error.message });
  }
};

const trackAgentUsageHandler = async (req, res) => {
  try {
    /**
     * `canAccessAgentResource` short-circuits for system admins without populating
     * `req.resourceAccess`, so resolve the agent's ObjectId from the route param in that case.
     */
    let agentId = req.resourceAccess?.resourceId;
    if (!agentId) {
      const agent = await getAgent({ id: req.params.id });
      agentId = agent?._id;
    }

    if (!agentId) {
      return res.status(400).json({ error: 'Agent resource not found' });
    }

    await recordAgentUsage({
      userId: req.user.id,
      agentId,
      lastUsedAt: new Date(),
    });

    return res.status(204).send();
  } catch (error) {
    logger.error('[/Agents/:id/usage] Error tracking agent usage', error);
    return res.status(500).json({ error: error.message });
  }
};

const translateAgentMetadataHandler = async (req, res) => {
  try {
    const body = agentMetadataTranslationSchema.parse(req.body ?? {});
    const result = await translateAgentMetadata({ req, body });
    return res.status(200).json(result);
  } catch (error) {
    const guardrailFailure = getGuardrailError(error);
    if (guardrailFailure) {
      const status =
        { guardrail_unavailable: 503, guardrail_evaluation_failed: 502 }[guardrailFailure.code] ??
        422;
      return res.status(status).json({
        error:
          req.user?.language === 'fr'
            ? 'La traduction a été arrêtée par les vérifications de sécurité requises. Reformulez votre demande ou réessayez plus tard.'
            : 'Translation was stopped by the required safety checks. Rephrase your request or try again later.',
        ...guardrailFailure.toJSON(),
      });
    }
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: 'Invalid translation request payload.' });
    }

    if (typeof error?.statusCode === 'number') {
      return res.status(error.statusCode).json({ error: error.message });
    }

    logger.error('[/agents/translate-metadata] Error translating agent metadata', error);
    return res.status(500).json({ error: error.message });
  }
};
module.exports = {
  createAgent: createAgentHandler,
  getAgent: getAgentHandler,
  updateAgent: updateAgentHandler,
  duplicateAgent: duplicateAgentHandler,
  getAgentDeletePreview: getAgentDeletePreviewHandler,
  deleteAgent: deleteAgentHandler,
  transferAgentOwnership: transferAgentOwnershipHandler,
  getListAgents: getListAgentsHandler,
  getSidebarAgents: getSidebarAgentsHandler,
  uploadAgentAvatar: uploadAgentAvatarHandler,
  revertAgentVersion: revertAgentVersionHandler,
  getAgentCategories,
  submitAgentForReview: submitAgentForReviewHandler,
  unpublishAgent: unpublishAgentHandler,
  trackAgentUsage: trackAgentUsageHandler,
  translateAgentMetadata: translateAgentMetadataHandler,
  filterAuthorizedTools,
  classifyAgentReferences,
  rewriteCreateEdgeSelfReferences,
  validateProtectedBAgentPayload,
};
