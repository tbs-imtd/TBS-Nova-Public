const { z } = require('zod');
const { logger } = require('@librechat/data-schemas');
const { agentCreateSchema, agentUpdateSchema, collectEdgeAgentIds } = require('@librechat/api');
const {
  AccessRoleIds,
  Constants,
  PrincipalType,
  ResourceType,
  agentBuilderCatalogSearchKindV1Schema,
  agentBuilderCatalogSearchResultV1Schema,
  agentDraftBundleV1Schema,
  eDataClassificationSchema,
  removeNullishValues,
} = require('librechat-data-provider');
const {
  AgentGovernanceStatus,
  AgentVisibility,
  createAgent,
  deleteAgent,
  getAgent,
  updateAgent,
} = require('~/models/Agent');
const { recordAgentUsage } = require('~/models/AgentUsage');
const {
  buildAgentBuilderCapabilityManifest,
  hydrateAgentBuilderManifestForBundle,
  resolveAgentDraftBundle,
  searchAgentBuilderCatalog,
} = require('~/server/services/AgentBuilderConfigService');
const {
  AgentClusterPersistenceError,
  persistAgentCluster,
} = require('~/server/services/AgentBuilderClusterService');
const { getCachedTools } = require('~/server/services/Config');
const { createMCPPermissionContext, resolveConfigServers } = require('~/server/services/MCP');
const { grantPermission } = require('~/server/services/PermissionService');
const { trackAuditEvent } = require('~/server/services/AuditService');
const {
  classifyAgentReferences,
  filterAuthorizedTools,
  validateProtectedBAgentPayload,
} = require('~/server/controllers/agents/v1');

class AgentBuilderRequestError extends Error {
  constructor(message, { code, statusCode = 400, details } = {}) {
    super(message);
    this.name = 'AgentBuilderRequestError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

const agentBuilderCatalogSearchQuerySchema = z
  .object({
    dataClassification: eDataClassificationSchema,
    kind: agentBuilderCatalogSearchKindV1Schema,
    q: z.string().trim().min(1).max(200),
    limit: z.coerce.number().int().min(1).max(20).optional(),
  })
  .strict();

const hasSameTools = (requested, authorized) => {
  if (requested.length !== authorized.length) {
    return false;
  }
  const authorizedTools = new Set(authorized);
  return requested.every((tool) => authorizedTools.has(tool));
};

const normalizeModelParameters = (agentData) => {
  if (!agentData.model_parameters || typeof agentData.model_parameters !== 'object') {
    return;
  }
  agentData.model_parameters = removeNullishValues(agentData.model_parameters, true);
};

const grantAgentOwnerPermissions = async (agent, userId) => {
  const results = await Promise.allSettled([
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
  const failures = results
    .filter((result) => result.status === 'rejected')
    .map((result) => result.reason);
  if (failures.length > 0) {
    throw new AggregateError(failures, 'Failed to grant all Agent Builder owner permissions');
  }
};

const authorizeClusterTools = async ({ req, tools }) => {
  const hasMCPTools = tools.some((tool) => tool?.includes(Constants.mcp_delimiter));
  const [availableTools, configServers] = await Promise.all([
    getCachedTools().then((result) => result ?? {}),
    hasMCPTools ? resolveConfigServers(req) : Promise.resolve(undefined),
  ]);
  const authorizedTools = await filterAuthorizedTools({
    tools,
    userId: req.user.id,
    role: req.user.role,
    user: req.user,
    mcpPermissionContext: createMCPPermissionContext(req),
    availableTools,
    configServers,
  });

  if (!hasSameTools(tools, authorizedTools)) {
    throw new AgentBuilderRequestError(
      'One or more requested tools are no longer available to this user',
      {
        code: 'AGENT_BUILDER_TOOL_UNAVAILABLE',
        statusCode: 403,
      },
    );
  }
  return authorizedTools;
};

const createClusterDraft = async ({ req, payload }) => {
  const validatedData = agentCreateSchema.parse(payload);
  const { tools = [], ...agentData } = removeNullishValues(validatedData);
  normalizeModelParameters(agentData);
  agentData.id = payload.id;
  agentData.author = req.user.id;
  agentData.visibility = AgentVisibility.PRIVATE;
  agentData.governance = {
    status: AgentGovernanceStatus.DRAFT,
    isOfficial: false,
  };
  agentData.tools = await authorizeClusterTools({ req, tools });
  await validateProtectedBAgentPayload({ agentData });

  const agent = await createAgent(agentData);
  try {
    await grantAgentOwnerPermissions(agent, req.user.id);
  } catch (permissionError) {
    try {
      await deleteAgent({ id: agent.id, author: req.user.id }, { throwOnCleanupError: true });
    } catch (cleanupError) {
      throw new AgentClusterPersistenceError(
        'Agent creation failed and its owner-permission cleanup was incomplete',
        {
          cause: permissionError,
          code: 'rollback_incomplete',
          createdAgentIds: [agent.id],
          rollbackFailures: [
            {
              agentId: agent.id,
              message: cleanupError instanceof Error ? cleanupError.message : String(cleanupError),
            },
          ],
        },
      );
    }
    throw permissionError;
  }

  try {
    await recordAgentUsage({
      userId: req.user.id,
      agentId: agent._id,
      lastUsedAt: new Date(),
    });
  } catch (error) {
    logger.warn('[AgentBuilder] Failed to seed cluster agent sidebar usage', {
      agentId: agent.id,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  return agent;
};

const collectRelationshipAgentIds = (agentId, relationshipData) => {
  const ids = new Set([
    ...collectEdgeAgentIds(relationshipData.edges ?? []),
    ...(relationshipData.agent_ids ?? []),
    ...(relationshipData.subagents?.agent_ids ?? []),
  ]);
  ids.delete(agentId);
  return ids;
};

const assertRelationshipAccess = async ({ req, agent, relationshipData }) => {
  const references = collectRelationshipAgentIds(agent.id, relationshipData);
  const { missing, unauthorized, incompatible } = await classifyAgentReferences(
    references,
    req.user.id,
    req.user.role,
    {
      selfAgentId: agent.id,
      parentAgent: agent,
    },
  );

  if (missing.length > 0 || unauthorized.length > 0) {
    throw new AgentBuilderRequestError('One or more referenced agents are unavailable', {
      code: 'AGENT_BUILDER_AGENT_REFERENCE_UNAVAILABLE',
      statusCode: 403,
    });
  }
  if (incompatible.length > 0) {
    throw new AgentBuilderRequestError(
      'One or more referenced agents have an incompatible data classification',
      {
        code: 'AGENT_BUILDER_AGENT_CLASSIFICATION_INCOMPATIBLE',
        details: { agent_ids: incompatible },
      },
    );
  }
};

const updateClusterRelationships = async ({ req, id, payload }) => {
  const agent = await getAgent({ id, author: req.user.id });
  if (!agent) {
    throw new AgentBuilderRequestError('A newly created cluster agent could not be found', {
      code: 'AGENT_BUILDER_CREATED_AGENT_MISSING',
      statusCode: 409,
      details: { agentId: id },
    });
  }

  const relationshipData = agentUpdateSchema.parse(payload);
  await assertRelationshipAccess({ req, agent, relationshipData });
  await validateProtectedBAgentPayload({
    agentData: {
      ...agent,
      ...relationshipData,
    },
  });
  return updateAgent({ id, author: req.user.id }, relationshipData, {
    updatingUserId: req.user.id,
  });
};

const toPostCreateTasks = (bundle, draftIdByKey) =>
  bundle.drafts.reduce((tasks, draft) => {
    const postCreate = draft.post_create;
    const hasTask =
      postCreate.knowledge_sources_requested ||
      postCreate.file_uploads_requested ||
      postCreate.avatar_upload_requested ||
      postCreate.publication_requested ||
      postCreate.visibility_intent === 'team' ||
      postCreate.visibility_intent === 'organization' ||
      postCreate.action_setup_requests.length > 0 ||
      postCreate.notes.length > 0;
    if (hasTask) {
      tasks.push({
        draft_key: draft.draft_key,
        agent_id: draftIdByKey[draft.draft_key],
        ...postCreate,
      });
    }
    return tasks;
  }, []);

const getAgentBuilderManifest = async (req, res) => {
  req.auditBusinessEventHandled = true;
  try {
    const classification = eDataClassificationSchema.parse(req.query.dataClassification);
    const manifest = await buildAgentBuilderCapabilityManifest({ req, classification });
    return res.status(200).json(manifest);
  } catch (error) {
    return handleAgentBuilderError(req, res, error, 'manifest');
  }
};

const searchAgentBuilderCatalogController = async (req, res) => {
  req.auditBusinessEventHandled = true;
  try {
    const query = agentBuilderCatalogSearchQuerySchema.parse(req.query);
    const result = await searchAgentBuilderCatalog({
      req,
      classification: query.dataClassification,
      kind: query.kind,
      query: query.q,
      limit: query.limit,
    });
    return res.status(200).json(agentBuilderCatalogSearchResultV1Schema.parse(result));
  } catch (error) {
    return handleAgentBuilderError(req, res, error, 'catalog_search');
  }
};

const resolveAgentBuilderDraft = async (req, res) => {
  req.auditBusinessEventHandled = true;
  try {
    const bundle = agentDraftBundleV1Schema.parse(req.body?.bundle);
    const boundedManifest = await buildAgentBuilderCapabilityManifest({
      req,
      classification: bundle.data_classification,
    });
    const { manifest, exactCatalogKeys } = await hydrateAgentBuilderManifestForBundle({
      req,
      bundle,
      manifest: boundedManifest,
    });
    const resolution = resolveAgentDraftBundle({ bundle, manifest, exactCatalogKeys });
    return res.status(200).json(resolution);
  } catch (error) {
    return handleAgentBuilderError(req, res, error, 'resolve');
  }
};

const createAgentCluster = async (req, res) => {
  try {
    const bundle = agentDraftBundleV1Schema.parse(req.body?.bundle);
    const boundedManifest = await buildAgentBuilderCapabilityManifest({
      req,
      classification: bundle.data_classification,
    });
    const { manifest, exactCatalogKeys } = await hydrateAgentBuilderManifestForBundle({
      req,
      bundle,
      manifest: boundedManifest,
    });
    const resolution = resolveAgentDraftBundle({ bundle, manifest, exactCatalogKeys });
    if (resolution.status !== 'resolved' || resolution.resolved == null) {
      await trackAuditEvent(req, {
        eventName: 'audit.agent.cluster_created',
        category: 'agent',
        outcome: 'rejected',
        markHandled: true,
        metadata: {
          reason: 'draft_resolution_blocked',
          issueCodes: resolution.issues.map((issue) => issue.code),
        },
      });
      return res.status(422).json(resolution);
    }

    const result = await persistAgentCluster({
      resolvedBundle: resolution.resolved,
      createDraft: (payload) => createClusterDraft({ req, payload }),
      updateRelationships: (id, payload) => updateClusterRelationships({ req, id, payload }),
      rollbackDraft: (agent) =>
        deleteAgent({ id: agent.id, author: req.user.id }, { throwOnCleanupError: true }),
    });
    const postCreateTasks = toPostCreateTasks(bundle, result.draftIdByKey);

    await trackAuditEvent(req, {
      eventName: 'audit.agent.cluster_created',
      category: 'agent',
      outcome: 'success',
      markHandled: true,
      metadata: {
        rootAgentId: result.rootAgent?.id,
        agentCount: result.agents.length,
        relationshipCount: resolution.resolved.relationships.length,
        postCreateTaskCount: postCreateTasks.length,
        dataClassification: resolution.resolved.data_classification,
      },
    });

    return res.status(201).json({
      ...result,
      postCreateTasks,
    });
  } catch (error) {
    return handleAgentBuilderError(req, res, error, 'cluster');
  }
};

const getAgentBuilderStatusCode = (error) => {
  if (error instanceof z.ZodError) {
    return 400;
  }
  if (typeof error?.statusCode === 'number') {
    return error.statusCode;
  }
  return 500;
};

const getAgentBuilderErrorDetails = (requestError, persistenceError) => {
  if (requestError instanceof z.ZodError) {
    return requestError.issues;
  }
  if (requestError?.details) {
    return requestError.details;
  }
  if (
    requestError !== persistenceError ||
    !(persistenceError instanceof AgentClusterPersistenceError)
  ) {
    return undefined;
  }
  return {
    createdAgentIds: persistenceError.createdAgentIds,
    rollbackFailures: persistenceError.rollbackFailures,
  };
};

const unwrapAgentBuilderPersistenceCause = (error) => {
  if (!(error instanceof AgentClusterPersistenceError)) {
    return error;
  }
  if (error.code === 'rollback_incomplete' || error.rollbackFailures.length > 0) {
    return error;
  }

  const cause = error.cause;
  if (cause instanceof z.ZodError) {
    return cause;
  }
  if (typeof cause?.statusCode === 'number' && cause.statusCode >= 400 && cause.statusCode < 500) {
    return cause;
  }
  return error;
};

async function handleAgentBuilderError(req, res, error, operation) {
  const requestError = unwrapAgentBuilderPersistenceCause(error);
  const statusCode = getAgentBuilderStatusCode(requestError);
  const code =
    requestError instanceof z.ZodError
      ? 'AGENT_BUILDER_INVALID_REQUEST'
      : (requestError?.code ?? 'AGENT_BUILDER_INTERNAL_ERROR');
  const details = getAgentBuilderErrorDetails(requestError, error);

  if (operation === 'cluster') {
    await trackAuditEvent(req, {
      eventName: 'audit.agent.cluster_created',
      category: 'agent',
      outcome: statusCode >= 500 ? 'failure' : 'rejected',
      markHandled: true,
      metadata: {
        reason: code,
        rollbackFailureCount:
          error instanceof AgentClusterPersistenceError ? error.rollbackFailures.length : 0,
      },
    });
  } else {
    req.auditBusinessEventHandled = true;
  }

  logger[statusCode >= 500 ? 'error' : 'warn'](`[AgentBuilder] ${operation} failed`, {
    code,
    error: requestError instanceof Error ? requestError.message : String(requestError),
  });
  return res.status(statusCode).json({
    error: requestError instanceof Error ? requestError.message : 'Agent Builder request failed',
    code,
    ...(details ? { details } : {}),
  });
}

module.exports = {
  createAgentCluster,
  getAgentBuilderManifest,
  resolveAgentBuilderDraft,
  searchAgentBuilderCatalog: searchAgentBuilderCatalogController,
};
