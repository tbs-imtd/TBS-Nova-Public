/**
 * @import { TUpdateResourcePermissionsRequest, TUpdateResourcePermissionsResponse } from 'librechat-data-provider'
 */

const mongoose = require('mongoose');
const { logger } = require('@librechat/data-schemas');
const {
  ResourceType,
  PrincipalType,
  PermissionBits,
  AccessRoleIds,
  SystemRoles,
} = require('librechat-data-provider');
const { enrichRemoteAgentPrincipals, backfillRemoteAgentPermissions } = require('@librechat/api');
const {
  bulkUpdateResourcePermissions,
  ensureGroupPrincipalExists,
  getEffectivePermissionDetails,
  ensurePrincipalExists,
  getAvailableRoles,
  findAccessibleResources,
  getResourcePermissionsMap,
} = require('~/server/services/PermissionService');
const {
  searchPrincipals: searchLocalPrincipals,
  sortPrincipalsByRelevance,
  calculateRelevanceScore,
} = require('~/models');
const {
  entraIdPrincipalFeatureEnabled,
  searchEntraIdPrincipals,
} = require('~/server/services/GraphApiService');
const NotificationModel = require('~/models/Notification');
const { Agent, AclEntry, AccessRole, Group, User } = require('~/db/models');
const { getAgent, updateAgent, AgentGovernanceStatus, AgentVisibility } = require('~/models/Agent');
const {
  seedAgentUsageForUsers,
  removeAgentUsageForUsers,
  resolveUserIdsFromPrincipals,
} = require('~/models/AgentUsage');
const { getSkillById } = require('~/models');
const { forceInactiveIfAtActiveLimit } = require('~/server/services/Skills/activeLimit');

const NOTIFICATION_SOURCE_AGENT_SHARE = 'agent_share';
const NOTIFICATION_DELIVERY_RECIPIENT = 'recipient';

/**
 * Generic controller for resource permission endpoints
 * Delegates validation and logic to PermissionService
 */

/**
 * Validates that the resourceType is one of the supported enum values
 * @param {string} resourceType - The resource type to validate
 * @throws {Error} If resourceType is not valid
 */
const validateResourceType = (resourceType) => {
  const validTypes = Object.values(ResourceType);
  if (!validTypes.includes(resourceType)) {
    throw new Error(`Invalid resourceType: ${resourceType}. Valid types: ${validTypes.join(', ')}`);
  }
};

const toObjectId = (value) => {
  if (value instanceof mongoose.Types.ObjectId) {
    return value;
  }

  if (!mongoose.Types.ObjectId.isValid(value)) {
    return null;
  }

  return new mongoose.Types.ObjectId(value);
};

const normalizeText = (value) => (typeof value === 'string' ? value.trim() : '');

const getUserDisplayName = (user) =>
  normalizeText(user?.name) ||
  normalizeText(user?.username) ||
  normalizeText(user?.email) ||
  'Someone';

const buildAgentShareNotificationContent = ({ actorName, agentName, actionPath }) => {
  const resolvedAgentName = agentName || 'this agent';

  return {
    titleEn: 'Agent shared with you',
    titleFr: 'Agent partagé avec vous',
    bodyEn: `${actorName} shared the agent **${resolvedAgentName}** with you.\n\n[Open agent](${actionPath})`,
    bodyFr: `${actorName} a partagé l'agent **${resolvedAgentName}** avec vous.\n\n[Ouvrir l'agent](${actionPath})`,
  };
};

/**
 * Removes an agent from the favorites of specified users (fire-and-forget).
 * Both AGENT and REMOTE_AGENT resource types share the Agent collection.
 * @param {string} resourceId - The agent's MongoDB ObjectId hex string
 * @param {string[]} userIds - User ObjectId strings whose favorites should be cleaned
 */
const removeRevokedAgentFromFavorites = (resourceId, userIds) =>
  Agent.findOne({ _id: resourceId }, { id: 1 })
    .lean()
    .then((agent) => {
      if (!agent) {
        return;
      }
      return User.updateMany(
        { _id: { $in: userIds }, 'favorites.agentId': agent.id },
        { $pull: { favorites: { agentId: agent.id } } },
      );
    })
    .catch((err) => {
      logger.error('[removeRevokedAgentFromFavorites] Error cleaning up favorites', err);
    });

const syncGrantedAgentSidebarUsage = (resourceId, principals) =>
  resolveUserIdsFromPrincipals(principals)
    .then((userIds) => {
      if (userIds.length === 0) {
        return;
      }

      return seedAgentUsageForUsers({ userIds, agentId: resourceId });
    })
    .catch((err) => {
      logger.error('[syncGrantedAgentSidebarUsage] Error seeding sidebar usage', err);
    });

const syncRevokedAgentSidebarUsage = (resourceId, principals) =>
  resolveUserIdsFromPrincipals(principals)
    .then((userIds) => {
      if (userIds.length === 0) {
        return;
      }

      return removeAgentUsageForUsers({ userIds, agentId: resourceId });
    })
    .catch((err) => {
      logger.error('[syncRevokedAgentSidebarUsage] Error removing sidebar usage', err);
    });

const isAgentAuthorPrincipal = (principal, authorId) =>
  principal?.type === PrincipalType.USER &&
  Boolean(authorId) &&
  (principal.id?.toString?.() === authorId || principal.idOnTheSource === authorId);

const isAgentPubliclyDiscoverable = (agent) =>
  agent?.visibility === AgentVisibility.MARKETPLACE &&
  agent?.governance?.status === AgentGovernanceStatus.PUBLISHED;

/**
 * Derives an agent's visibility from its current sharing state.
 * The builder no longer sets visibility directly: an agent stays `private`
 * (unlisted) until it is shared with a specific user/group, at which point it
 * becomes `shared_only`. Marketplace agents are governed by the admin review
 * flow and are left untouched here. The owner's own ACL grant is excluded so a
 * freshly created, unshared agent counts as having zero shares.
 * @param {string} resourceId - The agent's MongoDB ObjectId hex string.
 * @param {string} userId - The acting user, recorded as the updating user.
 */
const syncAgentSharedVisibility = async (resourceId, userId) => {
  const existingAgent = await getAgent({ _id: resourceId });
  if (!existingAgent || existingAgent.visibility === AgentVisibility.MARKETPLACE) {
    return;
  }

  const resourceObjectId = toObjectId(resourceId);
  if (!resourceObjectId) {
    return;
  }

  const sharedGrantFilter = {
    resourceType: ResourceType.AGENT,
    resourceId: resourceObjectId,
    principalType: { $in: [PrincipalType.USER, PrincipalType.GROUP] },
  };
  const ownerObjectId = toObjectId(existingAgent.author);
  if (ownerObjectId) {
    sharedGrantFilter.principalId = { $ne: ownerObjectId };
  }

  const sharedGrantCount = await AclEntry.countDocuments(sharedGrantFilter);
  const nextVisibility =
    sharedGrantCount > 0 ? AgentVisibility.SHARED_ONLY : AgentVisibility.PRIVATE;

  if (existingAgent.visibility === nextVisibility) {
    return;
  }

  await updateAgent(
    { id: existingAgent.id },
    { visibility: nextVisibility },
    { updatingUserId: userId },
  );
};

const mapPendingPublicShareRequest = (pendingPublicShareRequest) => {
  if (!pendingPublicShareRequest) {
    return undefined;
  }

  return {
    requestedBy: pendingPublicShareRequest.requestedBy?.toString?.(),
    requestedAt: pendingPublicShareRequest.requestedAt?.toISOString?.(),
    accessRoleId: pendingPublicShareRequest.accessRoleId ?? AccessRoleIds.AGENT_VIEWER,
  };
};

const updatePendingAgentPublicShareRequest = async ({
  resourceType,
  resourceId,
  isPublic,
  publicAccessRoleId,
  userId,
}) => {
  if (resourceType !== ResourceType.AGENT) {
    return { grantedPublicAccess: isPublic, pendingPublicShareRequest: undefined };
  }

  const existingAgent = await getAgent({ _id: resourceId });
  if (!existingAgent) {
    return { grantedPublicAccess: isPublic, pendingPublicShareRequest: undefined };
  }

  const canGrantPublicAccess =
    isPublic &&
    publicAccessRoleId != null &&
    publicAccessRoleId !== '' &&
    isAgentPubliclyDiscoverable(existingAgent);
  const nextGovernance = {
    ...existingAgent.governance,
  };
  const governanceEvents = [...(existingAgent.governanceEvents ?? [])];
  const occurredAt = new Date();
  let shouldPersist = false;
  let submittedForReview = false;

  if (isPublic && publicAccessRoleId && !canGrantPublicAccess) {
    submittedForReview = !existingAgent.governance?.pendingPublicShareRequest;
    nextGovernance.pendingPublicShareRequest = {
      requestedBy: userId,
      requestedAt: occurredAt,
      accessRoleId: publicAccessRoleId,
    };
    governanceEvents.push({
      type: 'public_share_requested',
      actor: userId,
      occurredAt,
      metadata: {
        requestedRoleId: publicAccessRoleId,
      },
    });

    if (
      existingAgent.governance?.status !== AgentGovernanceStatus.PUBLISHED &&
      existingAgent.governance?.status !== AgentGovernanceStatus.IN_REVIEW
    ) {
      nextGovernance.status = AgentGovernanceStatus.IN_REVIEW;
      nextGovernance.submittedBy = userId;
      nextGovernance.submittedAt = occurredAt;
      governanceEvents.push({
        type: 'submitted_for_review',
        actor: userId,
        occurredAt,
        metadata: {
          trigger: 'public_share_request',
          previousStatus: existingAgent.governance?.status ?? AgentGovernanceStatus.DRAFT,
        },
      });
    }

    shouldPersist = true;
  } else if (
    (!isPublic || canGrantPublicAccess) &&
    existingAgent.governance?.pendingPublicShareRequest
  ) {
    nextGovernance.pendingPublicShareRequest = undefined;
    governanceEvents.push({
      type: 'public_share_request_cleared',
      actor: userId,
      occurredAt,
      metadata: {
        clearedBy: canGrantPublicAccess ? 'approval' : 'request_cancelled',
      },
    });
    shouldPersist = true;
  }

  if (shouldPersist) {
    await updateAgent(
      { id: existingAgent.id },
      {
        governance: nextGovernance,
        governanceEvents,
      },
      {
        updatingUserId: userId,
      },
    );
  }

  return {
    grantedPublicAccess: canGrantPublicAccess,
    pendingPublicShareRequest: mapPendingPublicShareRequest(
      nextGovernance.pendingPublicShareRequest,
    ),
    submittedForReview,
  };
};

const getAgentAccessStateByUserId = async ({ resourceId, userIds }) => {
  const resourceObjectId = toObjectId(resourceId);
  const uniqueUserIds = Array.from(new Set((userIds ?? []).filter(Boolean)));

  if (!resourceObjectId || uniqueUserIds.length === 0) {
    return new Map();
  }

  const userObjectIds = uniqueUserIds.map((userId) => toObjectId(userId)).filter(Boolean);
  if (userObjectIds.length === 0) {
    return new Map(uniqueUserIds.map((userId) => [userId, false]));
  }

  const users = await User.find({ _id: { $in: userObjectIds } })
    .select('_id idOnTheSource role')
    .lean();
  const identifierToUserIds = new Map();
  const roleByUserId = new Map(uniqueUserIds.map((userId) => [userId, null]));

  for (const user of users) {
    const identifiers = [user._id.toString()];
    roleByUserId.set(user._id.toString(), normalizeText(user.role) || null);
    if (user.idOnTheSource) {
      identifiers.push(user.idOnTheSource);
    }

    for (const identifier of identifiers) {
      const existingUserIds = identifierToUserIds.get(identifier) ?? [];
      identifierToUserIds.set(identifier, [...existingUserIds, user._id.toString()]);
    }
  }

  const groupIdsByUserId = new Map(uniqueUserIds.map((userId) => [userId, new Set()]));
  const memberIdentifiers = Array.from(identifierToUserIds.keys());

  if (memberIdentifiers.length > 0) {
    const groups = await Group.find({ memberIds: { $in: memberIdentifiers } })
      .select('_id memberIds')
      .lean();

    for (const group of groups) {
      for (const memberId of group.memberIds ?? []) {
        const memberUserIds = identifierToUserIds.get(memberId) ?? [];
        for (const userId of memberUserIds) {
          groupIdsByUserId.get(userId)?.add(group._id.toString());
        }
      }
    }
  }

  const groupObjectIds = Array.from(
    new Set(
      Array.from(groupIdsByUserId.values()).flatMap((groupIds) => Array.from(groupIds.values())),
    ),
  )
    .map((groupId) => toObjectId(groupId))
    .filter(Boolean);
  const roleIds = Array.from(
    new Set(Array.from(roleByUserId.values()).filter((roleId) => typeof roleId === 'string')),
  );

  const aclFilters = [
    { principalType: PrincipalType.PUBLIC },
    { principalType: PrincipalType.USER, principalId: { $in: userObjectIds } },
  ];

  if (groupObjectIds.length > 0) {
    aclFilters.push({
      principalType: PrincipalType.GROUP,
      principalId: { $in: groupObjectIds },
    });
  }

  if (roleIds.length > 0) {
    aclFilters.push({
      principalType: PrincipalType.ROLE,
      principalId: { $in: roleIds },
    });
  }

  const aclEntries = await AclEntry.find({
    resourceType: ResourceType.AGENT,
    resourceId: resourceObjectId,
    permBits: { $bitsAllSet: PermissionBits.VIEW },
    $or: aclFilters,
  })
    .select('principalType principalId')
    .lean();

  const hasPublicAccess = aclEntries.some((entry) => entry.principalType === PrincipalType.PUBLIC);
  const directAccessUserIds = new Set(
    aclEntries
      .filter((entry) => entry.principalType === PrincipalType.USER && entry.principalId)
      .map((entry) => entry.principalId.toString()),
  );
  const directAccessGroupIds = new Set(
    aclEntries
      .filter((entry) => entry.principalType === PrincipalType.GROUP && entry.principalId)
      .map((entry) => entry.principalId.toString()),
  );
  const directAccessRoleIds = new Set(
    aclEntries
      .filter((entry) => entry.principalType === PrincipalType.ROLE && entry.principalId)
      .map((entry) => entry.principalId.toString()),
  );

  return new Map(
    uniqueUserIds.map((userId) => {
      const userGroupIds = Array.from(groupIdsByUserId.get(userId)?.values() ?? []);
      const hasGroupAccess = userGroupIds.some((groupId) => directAccessGroupIds.has(groupId));
      const roleId = roleByUserId.get(userId);
      const hasRoleAccess =
        (roleId != null && directAccessRoleIds.has(roleId)) || roleId === SystemRoles.ADMIN;

      return [
        userId,
        hasPublicAccess || directAccessUserIds.has(userId) || hasGroupAccess || hasRoleAccess,
      ];
    }),
  );
};

const createAgentShareNotifications = async ({
  resourceId,
  actor,
  actorUserId,
  candidateUserIds,
  accessBeforeMap,
}) => {
  if (!Array.isArray(candidateUserIds) || candidateUserIds.length === 0) {
    return;
  }

  const accessAfterMap = await getAgentAccessStateByUserId({
    resourceId,
    userIds: candidateUserIds,
  });
  const newlyAccessibleUserIds = candidateUserIds.filter(
    (candidateUserId) =>
      accessBeforeMap.get(candidateUserId) !== true && accessAfterMap.get(candidateUserId) === true,
  );

  if (newlyAccessibleUserIds.length === 0) {
    return;
  }

  const agent = await getAgent({ _id: resourceId });
  if (!agent?.id) {
    return;
  }

  const actionPath = `/c/new?agent_id=${encodeURIComponent(agent.id)}`;
  const actorObjectId = toObjectId(actorUserId);
  const publishedAt = new Date();
  const { titleEn, titleFr, bodyEn, bodyFr } = buildAgentShareNotificationContent({
    actorName: getUserDisplayName(actor),
    agentName: normalizeText(agent.name) || 'this agent',
    actionPath,
  });

  await NotificationModel.createNotifications(
    newlyAccessibleUserIds.map((recipientUserId, index) => ({
      status: 'published',
      type: 'general',
      source: NOTIFICATION_SOURCE_AGENT_SHARE,
      delivery: NOTIFICATION_DELIVERY_RECIPIENT,
      titleEn,
      titleFr,
      bodyEn,
      bodyFr,
      recipientUserId,
      eventKey: `agent_share:${resourceId}:${recipientUserId}:${publishedAt.getTime()}:${index}`,
      resourceType: ResourceType.AGENT,
      resourceId,
      actorUserId: actorObjectId,
      actionPath,
      publishedAt,
      expiresAt: null,
      createdBy: actorObjectId,
      updatedBy: actorObjectId,
    })),
  );
};

const getAdminAgentReviewActionPath = () => {
  const adminUrl = process.env.NOVA_ADMIN_URL?.trim().replace(/\/$/, '');
  return adminUrl ? `${adminUrl}/d/admin/agents` : '';
};

const buildAgentReviewNotificationContent = ({
  requesterName,
  agentNameEn,
  agentNameFr,
  actionPath,
}) => ({
  titleEn: 'Agent awaiting marketplace review',
  titleFr: 'Agent en attente de révision',
  bodyEn: `${requesterName} requested to share the agent **${agentNameEn}** with the organization. It is awaiting your review.\n\n[Review agent](${actionPath})`,
  bodyFr: `${requesterName} a demandé à partager l'agent **${agentNameFr}** avec l'organisation. Il est en attente de votre révision.\n\n[Réviser l'agent](${actionPath})`,
});

/**
 * Notifies every administrator that a user submitted an agent for organization/marketplace review.
 * Creates one recipient notification per admin (excluding the requester) so the review queue is visible.
 * @param {object} params
 * @param {string} params.resourceId - The agent's MongoDB ObjectId hex string.
 * @param {ServerRequest['user']} params.actor - The requesting user (for display name).
 * @param {string} params.actorUserId - The requesting user's id.
 */
const createAgentReviewNotifications = async ({ resourceId, actor, actorUserId }) => {
  const actionPath = getAdminAgentReviewActionPath();
  if (!actionPath) {
    return;
  }

  const agent = await getAgent({ _id: resourceId });
  if (!agent?.id) {
    return;
  }

  const admins = await User.find({ role: SystemRoles.ADMIN }).select('_id').lean();
  const recipientIds = admins
    .map((admin) => admin?._id)
    .filter(Boolean)
    .filter((adminId) => adminId.toString() !== actorUserId?.toString());

  if (recipientIds.length === 0) {
    return;
  }

  const actorObjectId = toObjectId(actorUserId);
  const publishedAt = new Date();
  const { titleEn, titleFr, bodyEn, bodyFr } = buildAgentReviewNotificationContent({
    requesterName: getUserDisplayName(actor),
    agentNameEn: normalizeText(agent.name_en) || normalizeText(agent.name) || 'an agent',
    agentNameFr: normalizeText(agent.name_fr) || normalizeText(agent.name) || 'un agent',
    actionPath,
  });

  await NotificationModel.createNotifications(
    recipientIds.map((recipientUserId, index) => ({
      status: 'published',
      type: 'general',
      source: NOTIFICATION_SOURCE_AGENT_SHARE,
      delivery: NOTIFICATION_DELIVERY_RECIPIENT,
      titleEn,
      titleFr,
      bodyEn,
      bodyFr,
      recipientUserId,
      eventKey: `agent_review_requested:${resourceId}:${recipientUserId}:${publishedAt.getTime()}:${index}`,
      resourceType: ResourceType.AGENT,
      resourceId,
      actorUserId: actorObjectId,
      actionPath,
      publishedAt,
      expiresAt: null,
      createdBy: actorObjectId,
      updatedBy: actorObjectId,
    })),
  );
};

/**
 * Bulk update permissions for a resource (grant, update, remove)
 * @route PUT /api/{resourceType}/{resourceId}/permissions
 * @param {Object} req - Express request object
 * @param {Object} req.params - Route parameters
 * @param {string} req.params.resourceType - Resource type (e.g., 'agent')
 * @param {string} req.params.resourceId - Resource ID
 * @param {TUpdateResourcePermissionsRequest} req.body - Request body
 * @param {Object} res - Express response object
 * @returns {Promise<TUpdateResourcePermissionsResponse>} Updated permissions response
 */
const updateResourcePermissions = async (req, res) => {
  try {
    const { resourceType, resourceId } = req.params;
    validateResourceType(resourceType);

    /** @type {TUpdateResourcePermissionsRequest} */
    const { updated, removed, public: isPublic, publicAccessRoleId } = req.body;
    const { id: userId } = req.user;
    const publicShareState = await updatePendingAgentPublicShareRequest({
      resourceType,
      resourceId,
      isPublic,
      publicAccessRoleId,
      userId,
    });

    // Prepare principals for the service call
    const updatedPrincipals = [];
    const revokedPrincipals = [];

    // Add updated principals
    if (updated && Array.isArray(updated)) {
      updatedPrincipals.push(...updated);
    }

    // Add public permission if enabled
    if (publicShareState.grantedPublicAccess && publicAccessRoleId) {
      updatedPrincipals.push({
        type: PrincipalType.PUBLIC,
        id: null,
        accessRoleId: publicAccessRoleId,
      });
    }

    // Prepare authentication context for enhanced group member fetching
    const useEntraId = entraIdPrincipalFeatureEnabled(req.user);
    const authHeader = req.headers.authorization;
    const accessToken =
      authHeader && authHeader.startsWith('Bearer ') ? authHeader.substring(7) : null;
    const authContext =
      useEntraId && accessToken
        ? {
            accessToken,
            sub: req.user.openidId,
          }
        : null;

    // Ensure updated principals exist in the database before processing permissions
    const validatedPrincipals = [];
    for (const principal of updatedPrincipals) {
      try {
        let principalId;

        if (principal.type === PrincipalType.PUBLIC) {
          principalId = null; // Public principals don't need database records
        } else if (principal.type === PrincipalType.ROLE) {
          principalId = principal.id; // Role principals use role name as ID
        } else if (principal.type === PrincipalType.USER) {
          principalId = await ensurePrincipalExists(principal);
        } else if (principal.type === PrincipalType.GROUP) {
          // Pass authContext to enable member fetching for Entra ID groups when available
          principalId = await ensureGroupPrincipalExists(principal, authContext);
        } else {
          logger.error(`Unsupported principal type: ${principal.type}`);
          continue; // Skip invalid principal types
        }

        // Update the principal with the validated ID for ACL operations
        validatedPrincipals.push({
          ...principal,
          id: principalId,
        });
      } catch (error) {
        logger.error('Error ensuring principal exists:', {
          principal: {
            type: principal.type,
            id: principal.id,
            name: principal.name,
            source: principal.source,
          },
          error: error.message,
        });
        // Continue with other principals instead of failing the entire operation
        continue;
      }
    }

    // Add removed principals
    if (removed && Array.isArray(removed)) {
      revokedPrincipals.push(...removed);
    }

    // If public is disabled, add public to revoked list
    if (!isPublic) {
      revokedPrincipals.push({
        type: PrincipalType.PUBLIC,
        id: null,
      });
    }

    if (
      resourceType === ResourceType.AGENT &&
      isPublic &&
      publicAccessRoleId &&
      !publicShareState.grantedPublicAccess
    ) {
      revokedPrincipals.push({
        type: PrincipalType.PUBLIC,
        id: null,
      });
    }

    if (resourceType === ResourceType.AGENT && revokedPrincipals.length > 0) {
      const agent = await getAgent({ _id: resourceId });
      const authorId = agent?.author?.toString?.();
      if (authorId) {
        const revocablePrincipals = revokedPrincipals.filter(
          (principal) => !isAgentAuthorPrincipal(principal, authorId),
        );
        revokedPrincipals.splice(0, revokedPrincipals.length, ...revocablePrincipals);
      }
    }

    const shareCandidatePrincipals =
      resourceType === ResourceType.AGENT
        ? validatedPrincipals.filter(
            (principal) =>
              principal.type === PrincipalType.USER || principal.type === PrincipalType.GROUP,
          )
        : [];
    const shareCandidateUserIds =
      shareCandidatePrincipals.length > 0
        ? await resolveUserIdsFromPrincipals(shareCandidatePrincipals)
        : [];
    const accessBeforeMap =
      shareCandidateUserIds.length > 0
        ? await getAgentAccessStateByUserId({
            resourceId,
            userIds: shareCandidateUserIds,
          })
        : new Map();

    const results = await bulkUpdateResourcePermissions({
      resourceType,
      resourceId,
      updatedPrincipals: validatedPrincipals,
      revokedPrincipals,
      grantedBy: userId,
    });

    if (resourceType === ResourceType.AGENT) {
      await syncAgentSharedVisibility(resourceId, userId);
    }

    if (resourceType === ResourceType.SKILL && results.granted.length > 0) {
      const skill = await getSkillById(resourceId);
      const skillAuthor = skill?.author?.toString?.() ?? '';
      for (const principal of results.granted) {
        if (principal.type !== PrincipalType.USER || !principal.id) {
          continue;
        }
        try {
          await forceInactiveIfAtActiveLimit({
            user: { id: principal.id, role: undefined },
            skillId: resourceId,
            skillAuthor,
            deployment: false,
            appConfig: req.config,
          });
        } catch (limitError) {
          logger.error(
            `[PermissionsController] Failed to enforce active skill limit for user ${principal.id}:`,
            limitError,
          );
        }
      }
    }

    const isAgentResource =
      resourceType === ResourceType.AGENT || resourceType === ResourceType.REMOTE_AGENT;
    const revokedUserIds = results.revoked
      .filter((p) => p.type === PrincipalType.USER && p.id)
      .map((p) => p.id);

    if (isAgentResource) {
      if (results.granted.length > 0) {
        syncGrantedAgentSidebarUsage(resourceId, results.granted);
      }

      if (results.revoked.length > 0) {
        syncRevokedAgentSidebarUsage(resourceId, results.revoked);
      }

      if (revokedUserIds.length > 0) {
        removeRevokedAgentFromFavorites(resourceId, revokedUserIds);
      }
    }

    if (resourceType === ResourceType.AGENT && shareCandidateUserIds.length > 0) {
      createAgentShareNotifications({
        resourceId,
        actor: req.user,
        actorUserId: userId,
        candidateUserIds: shareCandidateUserIds,
        accessBeforeMap,
      }).catch((notificationError) => {
        logger.error(
          '[PermissionsController.createAgentShareNotifications] Error:',
          notificationError,
        );
      });
    }

    if (resourceType === ResourceType.AGENT && publicShareState.submittedForReview) {
      createAgentReviewNotifications({
        resourceId,
        actor: req.user,
        actorUserId: userId,
      }).catch((notificationError) => {
        logger.error(
          '[PermissionsController.createAgentReviewNotifications] Error:',
          notificationError,
        );
      });
    }

    /** @type {TUpdateResourcePermissionsResponse} */
    const response = {
      message: 'Permissions updated successfully',
      results: {
        principals: results.granted,
        public: publicShareState.grantedPublicAccess || false,
        publicAccessRoleId: publicShareState.grantedPublicAccess ? publicAccessRoleId : undefined,
        pendingPublicShareRequest: publicShareState.pendingPublicShareRequest,
      },
    };

    res.status(200).json(response);
  } catch (error) {
    logger.error('Error updating resource permissions:', error);
    res.status(400).json({
      error: 'Failed to update permissions',
      details: error.message,
    });
  }
};

/**
 * Get principals with their permission roles for a resource (UI-friendly format)
 * Uses efficient aggregation pipeline to join User/Group data in single query
 * @route GET /api/permissions/{resourceType}/{resourceId}
 */
const getResourcePermissions = async (req, res) => {
  try {
    const { resourceType, resourceId } = req.params;
    validateResourceType(resourceType);

    // Use aggregation pipeline for efficient single-query data retrieval
    const results = await AclEntry.aggregate([
      // Match ACL entries for this resource
      {
        $match: {
          resourceType,
          resourceId: mongoose.Types.ObjectId.isValid(resourceId)
            ? mongoose.Types.ObjectId.createFromHexString(resourceId)
            : resourceId,
        },
      },
      // Lookup AccessRole information
      {
        $lookup: {
          from: 'accessroles',
          localField: 'roleId',
          foreignField: '_id',
          as: 'role',
        },
      },
      // Lookup User information (for user principals)
      {
        $lookup: {
          from: 'users',
          localField: 'principalId',
          foreignField: '_id',
          as: 'userInfo',
        },
      },
      // Lookup Group information (for group principals)
      {
        $lookup: {
          from: 'groups',
          localField: 'principalId',
          foreignField: '_id',
          as: 'groupInfo',
        },
      },
      // Project final structure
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

    let principals = [];
    let publicPermission = null;

    // Process aggregation results
    for (const result of results) {
      if (result.principalType === PrincipalType.PUBLIC) {
        publicPermission = {
          public: true,
          publicAccessRoleId: result.accessRoleId,
        };
      } else if (result.principalType === PrincipalType.USER && result.userInfo) {
        principals.push({
          type: PrincipalType.USER,
          id: result.userInfo._id.toString(),
          name: result.userInfo.name || result.userInfo.username,
          email: result.userInfo.email,
          avatar: result.userInfo.avatar,
          source: result.userInfo.idOnTheSource ? 'entra' : 'local',
          idOnTheSource: result.userInfo.idOnTheSource || result.userInfo._id.toString(),
          accessRoleId: result.accessRoleId,
        });
      } else if (result.principalType === PrincipalType.GROUP && result.groupInfo) {
        principals.push({
          type: PrincipalType.GROUP,
          id: result.groupInfo._id.toString(),
          name: result.groupInfo.name,
          email: result.groupInfo.email,
          description: result.groupInfo.description,
          avatar: result.groupInfo.avatar,
          source: result.groupInfo.source || 'local',
          idOnTheSource: result.groupInfo.idOnTheSource || result.groupInfo._id.toString(),
          accessRoleId: result.accessRoleId,
        });
      } else if (result.principalType === PrincipalType.ROLE) {
        principals.push({
          type: PrincipalType.ROLE,
          /** Role name as ID */
          id: result.principalId,
          /** Display the role name */
          name: result.principalId,
          description: `System role: ${result.principalId}`,
          accessRoleId: result.accessRoleId,
        });
      }
    }

    if (resourceType === ResourceType.REMOTE_AGENT) {
      const enricherDeps = { AclEntry, AccessRole, logger };
      const enrichResult = await enrichRemoteAgentPrincipals(enricherDeps, resourceId, principals);
      principals = enrichResult.principals;
      backfillRemoteAgentPermissions(enricherDeps, resourceId, enrichResult.entriesToBackfill);
    }

    const agent =
      resourceType === ResourceType.AGENT ? await getAgent({ _id: resourceId }) : undefined;
    const pendingPublicShareRequest = mapPendingPublicShareRequest(
      agent?.governance?.pendingPublicShareRequest,
    );

    // Return response in format expected by frontend
    const response = {
      resourceType,
      resourceId,
      principals,
      public: publicPermission?.public || false,
      ...(publicPermission?.publicAccessRoleId && {
        publicAccessRoleId: publicPermission.publicAccessRoleId,
      }),
      ...(pendingPublicShareRequest && {
        pendingPublicShareRequest,
      }),
    };

    res.status(200).json(response);
  } catch (error) {
    logger.error('Error getting resource permissions principals:', error);
    res.status(500).json({
      error: 'Failed to get permissions principals',
      details: error.message,
    });
  }
};

/**
 * Get available roles for a resource type
 * @route GET /api/{resourceType}/roles
 */
const getResourceRoles = async (req, res) => {
  try {
    const { resourceType } = req.params;
    validateResourceType(resourceType);

    const roles = await getAvailableRoles({ resourceType });

    res.status(200).json(
      roles.map((role) => ({
        accessRoleId: role.accessRoleId,
        name: role.name,
        description: role.description,
        permBits: role.permBits,
      })),
    );
  } catch (error) {
    logger.error('Error getting resource roles:', error);
    res.status(500).json({
      error: 'Failed to get roles',
      details: error.message,
    });
  }
};

/**
 * Get user's effective permission bitmask for a resource
 * @route GET /api/{resourceType}/{resourceId}/effective
 */
const getUserEffectivePermissions = async (req, res) => {
  try {
    const { resourceType, resourceId } = req.params;
    validateResourceType(resourceType);

    const { id: userId } = req.user;

    const permissionDetails = await getEffectivePermissionDetails({
      userId,
      role: req.user.role,
      resourceType,
      resourceId,
    });

    res.status(200).json({
      ...permissionDetails,
    });
  } catch (error) {
    logger.error('Error getting user effective permissions:', error);
    res.status(500).json({
      error: 'Failed to get effective permissions',
      details: error.message,
    });
  }
};

/**
 * Search for users and groups to grant permissions
 * Supports hybrid local database + Entra ID search when configured
 * @route GET /api/permissions/search-principals
 */
const searchPrincipals = async (req, res) => {
  try {
    const { q: rawQuery, limit = 20, types } = req.query;

    if (typeof rawQuery !== 'string' || rawQuery.trim().length === 0) {
      return res.status(400).json({
        error: 'Query parameter "q" is required and must not be empty',
      });
    }

    const query = rawQuery.trim();

    if (query.length < 2) {
      return res.status(400).json({
        error: 'Query must be at least 2 characters long',
      });
    }

    const searchLimit = Math.min(Math.max(1, parseInt(limit) || 10), 50);

    let typeFilters = null;
    if (types) {
      const typesArray = Array.isArray(types) ? types : types.split(',');
      const validTypes = typesArray.filter((t) =>
        [PrincipalType.USER, PrincipalType.GROUP, PrincipalType.ROLE].includes(t),
      );
      typeFilters = validTypes.length > 0 ? validTypes : null;
    }

    const localResults = await searchLocalPrincipals(query.trim(), searchLimit, typeFilters);
    let allPrincipals = [...localResults];

    const useEntraId = entraIdPrincipalFeatureEnabled(req.user);
    const shouldSearchGraph =
      useEntraId && (!typeFilters || !typeFilters.every((type) => type === PrincipalType.ROLE));

    if (shouldSearchGraph) {
      try {
        let graphType = 'all';
        if (typeFilters && typeFilters.length === 1) {
          const graphTypeMap = {
            [PrincipalType.USER]: 'users',
            [PrincipalType.GROUP]: 'groups',
          };
          const mappedType = graphTypeMap[typeFilters[0]];
          if (mappedType) {
            graphType = mappedType;
          }
        }

        const authHeader = req.headers.authorization;
        const accessToken =
          authHeader && authHeader.startsWith('Bearer ') ? authHeader.substring(7) : null;

        if (accessToken) {
          const graphResults = await searchEntraIdPrincipals(
            accessToken,
            req.user.openidId,
            query,
            graphType,
            searchLimit,
          );
          const filteredGraphResults = typeFilters
            ? graphResults.filter((principal) => typeFilters.includes(principal.type))
            : graphResults;

          const localEmails = new Set(
            localResults.map((p) => p.email?.toLowerCase()).filter(Boolean),
          );
          const localGroupSourceIds = new Set(
            localResults.map((p) => p.idOnTheSource).filter(Boolean),
          );

          for (const principal of filteredGraphResults) {
            const isDuplicateByEmail =
              principal.email && localEmails.has(principal.email.toLowerCase());
            const isDuplicateBySourceId =
              principal.idOnTheSource && localGroupSourceIds.has(principal.idOnTheSource);

            if (!isDuplicateByEmail && !isDuplicateBySourceId) {
              allPrincipals.push(principal);
            }
          }
        }
      } catch (graphError) {
        logger.warn('Graph API search failed, falling back to local results:', graphError.message);
      }
    }
    const scoredResults = allPrincipals.map((item) => ({
      ...item,
      _searchScore: calculateRelevanceScore(item, query.trim()),
    }));

    const finalResults = sortPrincipalsByRelevance(scoredResults)
      .slice(0, searchLimit)
      .map((result) => {
        const { _searchScore, ...resultWithoutScore } = result;
        return resultWithoutScore;
      });

    res.status(200).json({
      query,
      limit: searchLimit,
      types: typeFilters,
      results: finalResults,
      count: finalResults.length,
      sources: {
        local: finalResults.filter((r) => r.source === 'local').length,
        entra: finalResults.filter((r) => r.source === 'entra').length,
      },
    });
  } catch (error) {
    logger.error('Error searching principals:', error);
    res.status(500).json({
      error: 'Failed to search principals',
    });
  }
};

/**
 * Get user's effective permissions for all accessible resources of a type
 * @route GET /api/permissions/{resourceType}/effective/all
 */
const getAllEffectivePermissions = async (req, res) => {
  try {
    const { resourceType } = req.params;
    validateResourceType(resourceType);

    const { id: userId } = req.user;

    // Find all resources the user has at least VIEW access to
    const accessibleResourceIds = await findAccessibleResources({
      userId,
      role: req.user.role,
      resourceType,
      requiredPermissions: PermissionBits.VIEW,
    });

    if (accessibleResourceIds.length === 0) {
      return res.status(200).json({});
    }

    // Get effective permissions for all accessible resources
    const permissionsMap = await getResourcePermissionsMap({
      userId,
      role: req.user.role,
      resourceType,
      resourceIds: accessibleResourceIds,
    });

    // Convert Map to plain object for JSON response
    const result = {};
    for (const [resourceId, permBits] of permissionsMap) {
      result[resourceId] = permBits;
    }

    res.status(200).json(result);
  } catch (error) {
    logger.error('Error getting all effective permissions:', error);
    res.status(500).json({
      error: 'Failed to get all effective permissions',
      details: error.message,
    });
  }
};

module.exports = {
  updateResourcePermissions,
  getResourcePermissions,
  getResourceRoles,
  getUserEffectivePermissions,
  getAllEffectivePermissions,
  searchPrincipals,
};
