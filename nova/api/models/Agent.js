const mongoose = require('mongoose');
const crypto = require('node:crypto');
const { logger } = require('@librechat/data-schemas');
const {
  getCustomEndpointConfig,
  isProtectedBAgentRequest,
  applyAgentInteractionModeCapabilities,
} = require('@librechat/api');
const {
  AGENT_BUILDER_CLARIFICATION_TOOL,
  AGENT_BUILDER_PLAN_TOOL,
  Tools,
  SystemRoles,
  ResourceType,
  PrincipalType,
  actionDelimiter,
  isAgentsEndpoint,
  isEphemeralAgentId,
  encodeEphemeralAgentId,
  isActionTool,
} = require('librechat-data-provider');
const { mcp_all, mcp_delimiter } = require('librechat-data-provider').Constants;
const {
  removeAgentFromAllProjects,
  removeAgentIdsFromProject,
  addAgentIdsToProject,
  getProjectByName,
} = require('./Project');
const { GLOBAL_PROJECT_NAME } = require('librechat-data-provider').Constants;
const {
  getSoleOwnedResourceIds,
  removeAllPermissions,
} = require('~/server/services/PermissionService');
const { removeAgentUsageByAgentIds } = require('./AgentUsage');
const { getMCPServerTools } = require('~/server/services/Config');
const { Agent, AclEntry, User } = require('~/db/models');
const { getActions } = require('./Action');

const AgentGovernanceStatus = Object.freeze({
  DRAFT: 'draft',
  IN_REVIEW: 'in_review',
  PUBLISHED: 'published',
  ARCHIVED: 'archived',
  DISABLED: 'disabled',
  DELETED: 'deleted',
});

const AgentVisibility = Object.freeze({
  PRIVATE: 'private',
  SHARED_ONLY: 'shared_only',
  MARKETPLACE: 'marketplace',
});

/**
 * Extracts unique MCP server names from tools array
 * Tools format: "toolName_mcp_serverName" or "sys__server__sys_mcp_serverName"
 * @param {string[]} tools - Array of tool identifiers
 * @returns {string[]} Array of unique MCP server names
 */
const extractMCPServerNames = (tools) => {
  if (!tools || !Array.isArray(tools)) {
    return [];
  }
  const serverNames = new Set();
  for (const tool of tools) {
    if (!tool || !tool.includes(mcp_delimiter) || isActionTool(tool)) {
      continue;
    }
    const parts = tool.split(mcp_delimiter);
    if (parts.length >= 2) {
      serverNames.add(parts[parts.length - 1]);
    }
  }
  return Array.from(serverNames);
};

const normalizeGovernance = (agent) => {
  if (!agent) {
    return agent;
  }

  const legacyReasoningEffort =
    typeof agent.model_parameters?.reasoning_effort === 'string'
      ? agent.model_parameters.reasoning_effort
      : undefined;

  const governance = agent.governance ?? {};
  const isOfficial = governance.isOfficial ?? false;
  const deletion = agent.deletion
    ? {
        deletedAt: agent.deletion.deletedAt,
        deletedBy: agent.deletion.deletedBy,
        previousStatus: agent.deletion.previousStatus,
        previousVisibility: agent.deletion.previousVisibility,
        aclSnapshot: agent.deletion.aclSnapshot ?? [],
        projectIds: agent.deletion.projectIds ?? [],
      }
    : undefined;

  return {
    ...agent,
    reasoning_effort:
      typeof agent.reasoning_effort === 'string' ? agent.reasoning_effort : legacyReasoningEffort,
    allow_reasoning_effort_override:
      typeof agent.allow_reasoning_effort_override === 'boolean'
        ? agent.allow_reasoning_effort_override
        : true,
    governance: {
      status: governance.status ?? AgentGovernanceStatus.DRAFT,
      isOfficial,
      submittedBy: governance.submittedBy,
      submittedAt: governance.submittedAt,
      reviewedBy: governance.reviewedBy,
      reviewedAt: governance.reviewedAt,
      disabledReason: governance.disabledReason,
      pendingPublicShareRequest: governance.pendingPublicShareRequest
        ? {
            requestedBy: governance.pendingPublicShareRequest.requestedBy,
            requestedAt: governance.pendingPublicShareRequest.requestedAt,
            accessRoleId: governance.pendingPublicShareRequest.accessRoleId,
          }
        : undefined,
    },
    visibility: agent.visibility ?? AgentVisibility.PRIVATE,
    governanceEvents: agent.governanceEvents ?? [],
    deletion,
    is_promoted: agent.is_promoted ?? isOfficial,
  };
};

const normalizeAgentReasoningData = (agentData) => {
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

/**
 * Create an agent with the provided data.
 * @param {Object} agentData - The agent data to create.
 * @returns {Promise<Agent>} The created agent document as a plain object.
 * @throws {Error} If the agent creation fails.
 */
const createAgent = async (agentData) => {
  normalizeAgentReasoningData(agentData);
  const timestamp = new Date();
  const normalizedGovernance = {
    status: agentData.governance?.status ?? AgentGovernanceStatus.DRAFT,
    isOfficial: agentData.governance?.isOfficial ?? agentData.is_promoted ?? false,
    submittedBy: agentData.governance?.submittedBy,
    submittedAt: agentData.governance?.submittedAt,
    reviewedBy: agentData.governance?.reviewedBy,
    reviewedAt: agentData.governance?.reviewedAt,
    disabledReason: agentData.governance?.disabledReason,
    pendingPublicShareRequest: agentData.governance?.pendingPublicShareRequest
      ? {
          requestedBy: agentData.governance.pendingPublicShareRequest.requestedBy,
          requestedAt: agentData.governance.pendingPublicShareRequest.requestedAt,
          accessRoleId: agentData.governance.pendingPublicShareRequest.accessRoleId,
        }
      : undefined,
  };
  const initialAgentData = {
    ...agentData,
    governance: normalizedGovernance,
    visibility: agentData.visibility ?? AgentVisibility.PRIVATE,
    governanceEvents: agentData.governanceEvents ?? [],
    category: agentData.category || 'general',
    mcpServerNames: extractMCPServerNames(agentData.tools),
    is_promoted: agentData.is_promoted ?? normalizedGovernance.isOfficial,
  };
  const { author: _author, ...versionData } = initialAgentData;
  initialAgentData.versions = [
    {
      ...versionData,
      createdAt: timestamp,
      updatedAt: timestamp,
    },
  ];

  return normalizeGovernance((await Agent.create(initialAgentData)).toObject());
};

/**
 * Get an agent document based on the provided ID.
 *
 * @param {Object} searchParameter - The search parameters to find the agent to update.
 * @param {string} searchParameter.id - The ID of the agent to update.
 * @param {string} searchParameter.author - The user ID of the agent's author.
 * @returns {Promise<Agent|null>} The agent document as a plain object, or null if not found.
 */
const getAgent = async (searchParameter) =>
  normalizeGovernance(await Agent.findOne(searchParameter).lean());

/**
 * Get multiple agent documents based on the provided search parameters.
 *
 * @param {Object} searchParameter - The search parameters to find agents.
 * @returns {Promise<Agent[]>} Array of agent documents as plain objects.
 */
const getAgents = async (searchParameter) =>
  (await Agent.find(searchParameter).lean()).map((agent) => normalizeGovernance(agent));

/**
 * Load an agent based on the provided ID
 *
 * @param {Object} params
 * @param {ServerRequest} params.req
 * @param {string} params.spec
 * @param {string} params.agent_id
 * @param {string} params.endpoint
 * @param {import('@librechat/agents').ClientOptions} [params.model_parameters]
 * @returns {Promise<Agent|null>} The agent document as a plain object, or null if not found.
 */
const loadEphemeralAgent = async ({ req, spec, endpoint, model_parameters: _m }) => {
  const { model, ...model_parameters } = _m;
  const modelSpecs = req.config?.modelSpecs?.list;
  /** @type {TModelSpec | null} */
  let modelSpec = null;
  if (spec != null && spec !== '') {
    modelSpec = modelSpecs?.find((s) => s.name === spec) || null;
  }
  /** @type {TEphemeralAgent | null} */
  const ephemeralAgent = req.body.ephemeralAgent;
  const mcpServers = new Set(ephemeralAgent?.mcp);
  const userId = req.user?.id; // note: userId cannot be undefined at runtime
  if (modelSpec?.mcpServers) {
    for (const mcpServer of modelSpec.mcpServers) {
      mcpServers.add(mcpServer);
    }
  }
  /** @type {string[]} */
  const tools = [];
  if ((ephemeralAgent?.execute_code ?? modelSpec?.executeCode) === true) {
    tools.push(Tools.execute_code);
  }
  if ((ephemeralAgent?.file_search ?? modelSpec?.fileSearch) === true) {
    tools.push(Tools.file_search);
  }
  if ((ephemeralAgent?.web_search ?? modelSpec?.webSearch) === true) {
    tools.push(Tools.web_search);
  }
  if (req.body?.builder === true) {
    tools.push(AGENT_BUILDER_CLARIFICATION_TOOL, AGENT_BUILDER_PLAN_TOOL);
  }

  const addedServers = new Set();
  if (mcpServers.size > 0) {
    for (const mcpServer of mcpServers) {
      if (addedServers.has(mcpServer)) {
        continue;
      }
      const serverTools = await getMCPServerTools(userId, mcpServer);
      if (!serverTools) {
        tools.push(`${mcp_all}${mcp_delimiter}${mcpServer}`);
        addedServers.add(mcpServer);
        continue;
      }
      tools.push(...Object.keys(serverTools));
      addedServers.add(mcpServer);
    }
  }

  const instructions = req.body.promptPrefix;

  // Get endpoint config for modelDisplayLabel fallback
  const appConfig = req.config;
  let endpointConfig = appConfig?.endpoints?.[endpoint];
  if (!isAgentsEndpoint(endpoint) && !endpointConfig) {
    try {
      endpointConfig = getCustomEndpointConfig({ endpoint, appConfig });
    } catch (err) {
      logger.error('[loadEphemeralAgent] Error getting custom endpoint config', err);
    }
  }

  // For ephemeral agents, use modelLabel if provided, then model spec's label,
  // then modelDisplayLabel from endpoint config, otherwise empty string to show model name
  const sender =
    model_parameters?.modelLabel ?? modelSpec?.label ?? endpointConfig?.modelDisplayLabel ?? '';

  // Encode ephemeral agent ID with endpoint, model, and computed sender for display
  const ephemeralId = encodeEphemeralAgentId({ endpoint, model, sender });

  const result = {
    id: ephemeralId,
    instructions,
    provider: endpoint,
    model_parameters,
    model,
    tools,
    dataClassification: isProtectedBAgentRequest(req.body) ? 'protected_b' : 'unclassified',
  };

  if (ephemeralAgent?.artifacts != null && ephemeralAgent.artifacts) {
    result.artifacts = ephemeralAgent.artifacts;
  }
  return applyAgentInteractionModeCapabilities(result, req.body);
};

/**
 * Load an agent based on the provided ID
 *
 * @param {Object} params
 * @param {ServerRequest} params.req
 * @param {string} params.spec
 * @param {string} params.agent_id
 * @param {string} params.endpoint
 * @param {import('@librechat/agents').ClientOptions} [params.model_parameters]
 * @returns {Promise<Agent|null>} The agent document as a plain object, or null if not found.
 */
const loadAgent = async ({ req, spec, agent_id, endpoint, model_parameters }) => {
  if (!agent_id) {
    return null;
  }
  if (isEphemeralAgentId(agent_id)) {
    return await loadEphemeralAgent({ req, spec, endpoint, model_parameters });
  }
  const agent = await getAgent({
    id: agent_id,
  });

  if (!agent || agent.governance?.status === AgentGovernanceStatus.DELETED) {
    return null;
  }

  const selectedMCPTools = [];
  for (const mcpServer of new Set(req.body?.ephemeralAgent?.mcp)) {
    const serverTools = await getMCPServerTools(req.user?.id, mcpServer);
    if (!serverTools) {
      selectedMCPTools.push(`${mcp_all}${mcp_delimiter}${mcpServer}`);
      continue;
    }
    selectedMCPTools.push(...Object.keys(serverTools));
  }

  if (selectedMCPTools.length > 0) {
    agent.tools = [...new Set([...(agent.tools ?? []), ...selectedMCPTools])];
  }
  agent.version = agent.versions ? agent.versions.length : 0;
  return applyAgentInteractionModeCapabilities(agent, req.body);
};

/**
 * Check if a version already exists in the versions array, excluding timestamp and author fields
 * @param {Object} updateData - The update data to compare
 * @param {Object} currentData - The current agent data
 * @param {Array} versions - The existing versions array
 * @param {string} [actionsHash] - Hash of current action metadata
 * @returns {Object|null} - The matching version if found, null otherwise
 */
const isDuplicateVersion = (updateData, currentData, versions, actionsHash = null) => {
  if (!versions || versions.length === 0) {
    return null;
  }

  const excludeFields = [
    '_id',
    'id',
    'createdAt',
    'updatedAt',
    'author',
    'updatedBy',
    'created_at',
    'updated_at',
    '__v',
    'versions',
    'actionsHash', // Exclude actionsHash from direct comparison
  ];

  const { $push: _$push, $pull: _$pull, $addToSet: _$addToSet, ...directUpdates } = updateData;

  if (Object.keys(directUpdates).length === 0 && !actionsHash) {
    return null;
  }

  const wouldBeVersion = { ...currentData, ...directUpdates };
  const lastVersion = versions[versions.length - 1];

  if (actionsHash && lastVersion.actionsHash !== actionsHash) {
    return null;
  }

  const allFields = new Set([...Object.keys(wouldBeVersion), ...Object.keys(lastVersion)]);

  const importantFields = Array.from(allFields).filter((field) => !excludeFields.includes(field));

  let isMatch = true;
  for (const field of importantFields) {
    const wouldBeValue = wouldBeVersion[field];
    const lastVersionValue = lastVersion[field];

    // Skip if both are undefined/null
    if (!wouldBeValue && !lastVersionValue) {
      continue;
    }

    // Handle arrays
    if (Array.isArray(wouldBeValue) || Array.isArray(lastVersionValue)) {
      // Normalize: treat undefined/null as empty array for comparison
      let wouldBeArr;
      if (Array.isArray(wouldBeValue)) {
        wouldBeArr = wouldBeValue;
      } else if (wouldBeValue == null) {
        wouldBeArr = [];
      } else {
        wouldBeArr = [wouldBeValue];
      }

      let lastVersionArr;
      if (Array.isArray(lastVersionValue)) {
        lastVersionArr = lastVersionValue;
      } else if (lastVersionValue == null) {
        lastVersionArr = [];
      } else {
        lastVersionArr = [lastVersionValue];
      }

      if (wouldBeArr.length !== lastVersionArr.length) {
        isMatch = false;
        break;
      }

      // Special handling for projectIds (MongoDB ObjectIds)
      if (field === 'projectIds') {
        const wouldBeIds = wouldBeArr.map((id) => id.toString()).sort();
        const versionIds = lastVersionArr.map((id) => id.toString()).sort();

        if (!wouldBeIds.every((id, i) => id === versionIds[i])) {
          isMatch = false;
          break;
        }
      }
      // Handle arrays of objects
      else if (
        wouldBeArr.length > 0 &&
        typeof wouldBeArr[0] === 'object' &&
        wouldBeArr[0] !== null
      ) {
        const sortedWouldBe = [...wouldBeArr].map((item) => JSON.stringify(item)).sort();
        const sortedVersion = [...lastVersionArr].map((item) => JSON.stringify(item)).sort();

        if (!sortedWouldBe.every((item, i) => item === sortedVersion[i])) {
          isMatch = false;
          break;
        }
      } else {
        const sortedWouldBe = [...wouldBeArr].sort();
        const sortedVersion = [...lastVersionArr].sort();

        if (!sortedWouldBe.every((item, i) => item === sortedVersion[i])) {
          isMatch = false;
          break;
        }
      }
    }
    // Handle objects
    else if (typeof wouldBeValue === 'object' && wouldBeValue !== null) {
      const lastVersionObj =
        typeof lastVersionValue === 'object' && lastVersionValue !== null ? lastVersionValue : {};

      // For empty objects, normalize the comparison
      const wouldBeKeys = Object.keys(wouldBeValue);
      const lastVersionKeys = Object.keys(lastVersionObj);

      // If both are empty objects, they're equal
      if (wouldBeKeys.length === 0 && lastVersionKeys.length === 0) {
        continue;
      }

      // Otherwise do a deep comparison
      if (JSON.stringify(wouldBeValue) !== JSON.stringify(lastVersionObj)) {
        isMatch = false;
        break;
      }
    }
    // Handle primitive values
    else {
      // For primitives, handle the case where one is undefined and the other is a default value
      if (wouldBeValue !== lastVersionValue) {
        // Special handling for boolean false vs undefined
        if (
          typeof wouldBeValue === 'boolean' &&
          wouldBeValue === false &&
          lastVersionValue === undefined
        ) {
          continue;
        }
        // Special handling for empty string vs undefined
        if (
          typeof wouldBeValue === 'string' &&
          wouldBeValue === '' &&
          lastVersionValue === undefined
        ) {
          continue;
        }
        isMatch = false;
        break;
      }
    }
  }

  return isMatch ? lastVersion : null;
};

/**
 * Update an agent with new data without overwriting existing
 *  properties, or create a new agent if it doesn't exist.
 * When an agent is updated, a copy of the current state will be saved to the versions array.
 *
 * @param {Object} searchParameter - The search parameters to find the agent to update.
 * @param {string} searchParameter.id - The ID of the agent to update.
 * @param {string} [searchParameter.author] - The user ID of the agent's author.
 * @param {Object} updateData - An object containing the properties to update.
 * @param {Object} [options] - Optional configuration object.
 * @param {string} [options.updatingUserId] - The ID of the user performing the update (used for tracking non-author updates).
 * @param {boolean} [options.forceVersion] - Force creation of a new version even if no fields changed.
 * @param {boolean} [options.skipVersioning] - Skip version creation entirely (useful for isolated operations like sharing).
 * @returns {Promise<Agent>} The updated or newly created agent document as a plain object.
 * @throws {Error} If the update would create a duplicate version
 */
const updateAgent = async (searchParameter, updateData, options = {}) => {
  normalizeAgentReasoningData(updateData);
  const { updatingUserId = null, forceVersion = false, skipVersioning = false } = options;
  const mongoOptions = { new: true, upsert: false };

  const currentAgent = await Agent.findOne(searchParameter);
  if (currentAgent) {
    const normalizedCurrentAgent = normalizeGovernance(currentAgent.toObject());
    const {
      __v,
      _id,
      id: __id,
      versions,
      author: _author,
      ...versionData
    } = normalizedCurrentAgent;
    const { $push, $pull, $addToSet, ...directUpdates } = updateData;

    if (directUpdates.governance !== undefined) {
      directUpdates.governance = {
        ...versionData.governance,
        ...directUpdates.governance,
      };
      updateData.governance = directUpdates.governance;
      updateData.is_promoted =
        directUpdates.governance.isOfficial ?? updateData.is_promoted ?? versionData.is_promoted;
    }

    // Sync mcpServerNames when tools are updated
    if (directUpdates.tools !== undefined) {
      const mcpServerNames = extractMCPServerNames(directUpdates.tools);
      directUpdates.mcpServerNames = mcpServerNames;
      updateData.mcpServerNames = mcpServerNames; // Also update the original updateData
    }

    let actionsHash = null;

    // Generate actions hash if agent has actions
    if (currentAgent.actions && currentAgent.actions.length > 0) {
      // Extract action IDs from the format "domain_action_id"
      const actionIds = currentAgent.actions
        .map((action) => {
          const parts = action.split(actionDelimiter);
          return parts[1]; // Get just the action ID part
        })
        .filter(Boolean);

      if (actionIds.length > 0) {
        try {
          const actions = await getActions(
            {
              action_id: { $in: actionIds },
            },
            true,
          ); // Include sensitive data for hash

          actionsHash = await generateActionMetadataHash(currentAgent.actions, actions);
        } catch (error) {
          logger.error('Error fetching actions for hash generation:', error);
        }
      }
    }

    const shouldCreateVersion =
      !skipVersioning &&
      (forceVersion || Object.keys(directUpdates).length > 0 || $push || $pull || $addToSet);

    if (shouldCreateVersion) {
      const duplicateVersion = isDuplicateVersion(updateData, versionData, versions, actionsHash);
      if (duplicateVersion && !forceVersion) {
        // No changes detected, return the current agent without creating a new version
        const agentObj = currentAgent.toObject();
        agentObj.version = versions.length;
        return normalizeGovernance(agentObj);
      }
    }

    const versionEntry = {
      ...versionData,
      ...directUpdates,
      updatedAt: new Date(),
    };

    // Include actions hash in version if available
    if (actionsHash) {
      versionEntry.actionsHash = actionsHash;
    }

    // Always store updatedBy field to track who made the change
    if (updatingUserId) {
      versionEntry.updatedBy = new mongoose.Types.ObjectId(updatingUserId);
    }

    if (shouldCreateVersion) {
      updateData.$push = {
        ...($push || {}),
        versions: versionEntry,
      };
    }
  }

  return normalizeGovernance(
    await Agent.findOneAndUpdate(searchParameter, updateData, mongoOptions).lean(),
  );
};

/**
 * Modifies an agent with the resource file id.
 * @param {object} params
 * @param {ServerRequest} params.req
 * @param {string} params.agent_id
 * @param {string} params.tool_resource
 * @param {string} params.file_id
 * @returns {Promise<Agent>} The updated agent.
 */
const addAgentResourceFile = async ({ req, agent_id, tool_resource, file_id }) => {
  const searchParameter = { id: agent_id };
  let agent = await getAgent(searchParameter);
  if (!agent) {
    throw new Error('Agent not found for adding resource file');
  }
  const fileIdsPath = `tool_resources.${tool_resource}.file_ids`;
  await Agent.updateOne(
    {
      id: agent_id,
      [`${fileIdsPath}`]: { $exists: false },
    },
    {
      $set: {
        [`${fileIdsPath}`]: [],
      },
    },
  );

  const updateData = {
    $addToSet: {
      tools: tool_resource,
      [fileIdsPath]: file_id,
    },
  };

  const updatedAgent = await updateAgent(searchParameter, updateData, {
    updatingUserId: req?.user?.id,
  });
  if (updatedAgent) {
    return updatedAgent;
  } else {
    throw new Error('Agent not found for adding resource file');
  }
};

/**
 * Removes multiple resource files from an agent using atomic operations.
 * @param {object} params
 * @param {string} params.agent_id
 * @param {Array<{tool_resource: string, file_id: string}>} params.files
 * @returns {Promise<Agent>} The updated agent.
 * @throws {Error} If the agent is not found or update fails.
 */
const removeAgentResourceFiles = async ({ agent_id, files }) => {
  const searchParameter = { id: agent_id };

  // Group files to remove by resource
  const filesByResource = files.reduce((acc, { tool_resource, file_id }) => {
    if (!acc[tool_resource]) {
      acc[tool_resource] = [];
    }
    acc[tool_resource].push(file_id);
    return acc;
  }, {});

  // Step 1: Atomically remove file IDs using $pull
  const pullOps = {};
  const resourcesToCheck = new Set();
  for (const [resource, fileIds] of Object.entries(filesByResource)) {
    const fileIdsPath = `tool_resources.${resource}.file_ids`;
    pullOps[fileIdsPath] = { $in: fileIds };
    resourcesToCheck.add(resource);
  }

  const updatePullData = { $pull: pullOps };
  const agentAfterPull = await Agent.findOneAndUpdate(searchParameter, updatePullData, {
    new: true,
  }).lean();

  if (!agentAfterPull) {
    // Agent might have been deleted concurrently, or never existed.
    // Check if it existed before trying to throw.
    const agentExists = await getAgent(searchParameter);
    if (!agentExists) {
      throw new Error('Agent not found for removing resource files');
    }
    // If it existed but findOneAndUpdate returned null, something else went wrong.
    throw new Error('Failed to update agent during file removal (pull step)');
  }

  // Return the agent state directly after the $pull operation.
  // Skipping the $unset step for now to simplify and test core $pull atomicity.
  // Empty arrays might remain, but the removal itself should be correct.
  return agentAfterPull;
};

/**
 * Deletes an agent based on the provided ID.
 *
 * @param {Object} searchParameter - The search parameters to find the agent to delete.
 * @param {string} searchParameter.id - The ID of the agent to delete.
 * @param {string} [searchParameter.author] - The user ID of the agent's author.
 * @returns {Promise<void>} Resolves when the agent has been successfully deleted.
 */
const createAgentCleanupTasks = (agent) => {
  const requiredCleanupTasks = [
    {
      label: 'projects',
      run: () => removeAgentFromAllProjects(agent.id),
    },
    {
      label: 'agent permissions',
      run: () =>
        removeAllPermissions({
          resourceType: ResourceType.AGENT,
          resourceId: agent._id,
        }),
    },
    {
      label: 'remote agent permissions',
      run: () =>
        removeAllPermissions({
          resourceType: ResourceType.REMOTE_AGENT,
          resourceId: agent._id,
        }),
    },
  ];
  const bestEffortCleanupTasks = [
    {
      label: 'agent relationships',
      run: () =>
        Promise.all([
          Agent.updateMany(
            {
              $or: [{ 'edges.to': agent.id }, { 'edges.from': agent.id }],
            },
            {
              $pull: {
                edges: {
                  $or: [{ to: agent.id }, { from: agent.id }],
                },
              },
            },
          ),
          Agent.updateMany(
            {
              $or: [{ agent_ids: agent.id }, { 'subagents.agent_ids': agent.id }],
            },
            {
              $pull: {
                agent_ids: agent.id,
                'subagents.agent_ids': agent.id,
              },
            },
          ),
        ]),
    },
    {
      label: 'user favorites',
      run: () =>
        User.updateMany(
          { 'favorites.agentId': agent.id },
          { $pull: { favorites: { agentId: agent.id } } },
        ),
    },
    {
      label: 'sidebar usage',
      run: () => removeAgentUsageByAgentIds([agent._id]),
    },
  ];

  return { requiredCleanupTasks, bestEffortCleanupTasks };
};

const logCleanupFailures = (tasks, results) => {
  const cleanupFailures = [];
  for (let index = 0; index < results.length; index += 1) {
    const result = results[index];
    if (result.status !== 'rejected') {
      continue;
    }
    logger.error(`[deleteAgent] Error removing agent from ${tasks[index].label}`, result.reason);
    cleanupFailures.push(result.reason);
  }
  return cleanupFailures;
};

const deleteAgent = async (searchParameter, { throwOnCleanupError = false } = {}) => {
  if (!throwOnCleanupError) {
    const agent = await Agent.findOneAndDelete(searchParameter);
    if (!agent) {
      return agent;
    }
    const { requiredCleanupTasks, bestEffortCleanupTasks } = createAgentCleanupTasks(agent);
    await requiredCleanupTasks[0].run();
    await Promise.all(requiredCleanupTasks.slice(1).map((task) => task.run()));
    const results = await Promise.allSettled(bestEffortCleanupTasks.map((task) => task.run()));
    logCleanupFailures(bestEffortCleanupTasks, results);
    return agent;
  }

  const agent = await Agent.findOne(searchParameter);
  if (!agent) {
    return agent;
  }
  const { requiredCleanupTasks, bestEffortCleanupTasks } = createAgentCleanupTasks(agent);
  const cleanupTasks = [...requiredCleanupTasks, ...bestEffortCleanupTasks];
  const results = await Promise.allSettled(cleanupTasks.map((task) => task.run()));
  const cleanupFailures = logCleanupFailures(cleanupTasks, results);
  if (cleanupFailures.length > 0) {
    throw new AggregateError(cleanupFailures, `Agent ${agent.id} cleanup was incomplete`);
  }

  return (await Agent.findOneAndDelete({ _id: agent._id })) ?? agent;
};

const serializeAclSnapshotEntry = (entry) => ({
  principalType: entry.principalType,
  principalId: entry.principalId != null ? entry.principalId.toString() : null,
  principalModel: entry.principalModel ?? null,
  resourceType: entry.resourceType,
  resourceId: entry.resourceId != null ? entry.resourceId.toString() : null,
  permBits: entry.permBits,
  roleId: entry.roleId != null ? entry.roleId.toString() : null,
  inheritedFrom: entry.inheritedFrom != null ? entry.inheritedFrom.toString() : null,
  grantedBy: entry.grantedBy != null ? entry.grantedBy.toString() : null,
  grantedAt: entry.grantedAt ?? null,
});

const toObjectIdOrNull = (value) => {
  if (!value || !mongoose.Types.ObjectId.isValid(value)) {
    return null;
  }
  return new mongoose.Types.ObjectId(value);
};

const buildAclRestoreDocument = (entry, resourceId) => {
  const doc = {
    principalType: entry.principalType,
    resourceType: entry.resourceType,
    resourceId,
    permBits: Number(entry.permBits ?? 0),
    roleId: toObjectIdOrNull(entry.roleId),
    inheritedFrom: toObjectIdOrNull(entry.inheritedFrom),
    grantedBy: toObjectIdOrNull(entry.grantedBy),
    grantedAt: entry.grantedAt ? new Date(entry.grantedAt) : new Date(),
  };

  if (entry.principalType !== PrincipalType.PUBLIC) {
    doc.principalId =
      entry.principalType === PrincipalType.ROLE
        ? entry.principalId
        : toObjectIdOrNull(entry.principalId);
    doc.principalModel = entry.principalModel;
  }

  Object.keys(doc).forEach((key) => {
    if (doc[key] == null) {
      delete doc[key];
    }
  });

  return doc;
};

/**
 * Soft-deletes an agent while preserving enough state for an administrator to restore it.
 * @param {Object} searchParameter
 * @param {Object} options
 * @param {string} options.deletedBy
 * @param {Date} [options.deletedAt]
 * @returns {Promise<Agent|null>}
 */
const softDeleteAgent = async (searchParameter, { deletedBy, deletedAt = new Date() }) => {
  const agent = await Agent.findOne(searchParameter);
  if (!agent) {
    return null;
  }

  const agentObject = normalizeGovernance(agent.toObject());
  if (agentObject.governance?.status === AgentGovernanceStatus.DELETED) {
    return agentObject;
  }

  const aclEntries = await AclEntry.find({
    resourceId: agent._id,
    resourceType: { $in: [ResourceType.AGENT, ResourceType.REMOTE_AGENT] },
  }).lean();
  const projectIds = Array.isArray(agent.projectIds) ? agent.projectIds : [];
  const governanceEvents = [
    ...(agentObject.governanceEvents ?? []),
    {
      type: 'soft_deleted',
      actor: deletedBy,
      occurredAt: deletedAt,
      metadata: {
        previousStatus: agentObject.governance?.status ?? AgentGovernanceStatus.DRAFT,
        previousVisibility: agentObject.visibility ?? AgentVisibility.PRIVATE,
        sharedAclCount: aclEntries.length,
        projectCount: projectIds.length,
      },
    },
  ];
  const nextGovernance = {
    ...agentObject.governance,
    status: AgentGovernanceStatus.DELETED,
  };
  delete nextGovernance.pendingPublicShareRequest;

  const updatedAgent = await Agent.findOneAndUpdate(
    { _id: agent._id },
    {
      $set: {
        governance: nextGovernance,
        visibility: AgentVisibility.PRIVATE,
        projectIds: [],
        governanceEvents,
        deletion: {
          deletedAt,
          deletedBy,
          previousStatus: agentObject.governance?.status ?? AgentGovernanceStatus.DRAFT,
          previousVisibility: agentObject.visibility ?? AgentVisibility.PRIVATE,
          aclSnapshot: aclEntries.map(serializeAclSnapshotEntry),
          projectIds,
        },
      },
    },
    { new: true },
  ).lean();

  await removeAgentFromAllProjects(agent.id);
  await Promise.all([
    removeAllPermissions({
      resourceType: ResourceType.AGENT,
      resourceId: agent._id,
    }),
    removeAllPermissions({
      resourceType: ResourceType.REMOTE_AGENT,
      resourceId: agent._id,
    }),
  ]);

  try {
    await Agent.updateMany({ 'edges.to': agent.id }, { $pull: { edges: { to: agent.id } } });
  } catch (error) {
    logger.error('[softDeleteAgent] Error removing agent from handoff edges', error);
  }

  try {
    await User.updateMany(
      { 'favorites.agentId': agent.id },
      { $pull: { favorites: { agentId: agent.id } } },
    );
  } catch (error) {
    logger.error('[softDeleteAgent] Error removing agent from user favorites', error);
  }

  try {
    await removeAgentUsageByAgentIds([agent._id]);
  } catch (error) {
    logger.error('[softDeleteAgent] Error removing agent from sidebar usage', error);
  }

  return normalizeGovernance(updatedAgent);
};

/**
 * Restores a soft-deleted agent from its deletion snapshot.
 * @param {Object} searchParameter
 * @param {Object} options
 * @param {string} options.restoredBy
 * @param {Date} [options.restoredAt]
 * @returns {Promise<Agent|null>}
 */
const restoreSoftDeletedAgent = async (
  searchParameter,
  { restoredBy, restoredAt = new Date() },
) => {
  const agent = await Agent.findOne(searchParameter);
  if (!agent) {
    return null;
  }

  const agentObject = normalizeGovernance(agent.toObject());
  if (agentObject.governance?.status !== AgentGovernanceStatus.DELETED) {
    return agentObject;
  }

  const deletion = agentObject.deletion ?? {};
  const nextStatus =
    deletion.previousStatus && deletion.previousStatus !== AgentGovernanceStatus.DELETED
      ? deletion.previousStatus
      : AgentGovernanceStatus.DRAFT;
  const nextVisibility = deletion.previousVisibility ?? AgentVisibility.PRIVATE;
  const projectIds = Array.isArray(deletion.projectIds) ? deletion.projectIds : [];
  const governanceEvents = [
    ...(agentObject.governanceEvents ?? []),
    {
      type: 're_enabled',
      actor: restoredBy,
      occurredAt: restoredAt,
      metadata: {
        previousStatus: AgentGovernanceStatus.DELETED,
        nextStatus,
        trigger: 'admin_restore',
      },
    },
  ];

  const updatedAgent = await Agent.findOneAndUpdate(
    { _id: agent._id },
    {
      $set: {
        governance: {
          ...agentObject.governance,
          status: nextStatus,
        },
        visibility: nextVisibility,
        projectIds,
        governanceEvents,
      },
      $unset: {
        deletion: '',
      },
    },
    { new: true },
  ).lean();

  await Promise.all(projectIds.map((projectId) => addAgentIdsToProject(projectId, [agent.id])));

  await AclEntry.deleteMany({
    resourceType: { $in: [ResourceType.AGENT, ResourceType.REMOTE_AGENT] },
    resourceId: agent._id,
  });

  const restoreDocs = (deletion.aclSnapshot ?? []).map((entry) =>
    buildAclRestoreDocument(entry, agent._id),
  );
  if (restoreDocs.length > 0) {
    await AclEntry.insertMany(restoreDocs, { ordered: false });
  }

  return normalizeGovernance(updatedAgent);
};

/**
 * Deletes agents solely owned by the user and cleans up their ACLs/project references.
 * Agents with other owners are left intact; the caller is responsible for
 * removing the user's own ACL principal entries separately.
 *
 * Also handles legacy (pre-ACL) agents that only have the author field set,
 * ensuring they are not orphaned if no permission migration has been run.
 * @param {string} userId - The ID of the user whose agents should be deleted.
 * @returns {Promise<void>}
 */
const deleteUserAgents = async (userId) => {
  try {
    const userObjectId = new mongoose.Types.ObjectId(userId);
    const soleOwnedObjectIds = await getSoleOwnedResourceIds(userObjectId, [
      ResourceType.AGENT,
      ResourceType.REMOTE_AGENT,
    ]);

    const authoredAgents = await Agent.find({ author: userObjectId }).select('id _id').lean();

    const migratedEntries =
      authoredAgents.length > 0
        ? await AclEntry.find({
            resourceType: { $in: [ResourceType.AGENT, ResourceType.REMOTE_AGENT] },
            resourceId: { $in: authoredAgents.map((a) => a._id) },
          })
            .select('resourceId')
            .lean()
        : [];
    const migratedIds = new Set(migratedEntries.map((e) => e.resourceId.toString()));
    const legacyAgents = authoredAgents.filter((a) => !migratedIds.has(a._id.toString()));

    /** resourceId is the MongoDB _id; agent.id is the string identifier for project/edge queries */
    const soleOwnedAgents =
      soleOwnedObjectIds.length > 0
        ? await Agent.find({ _id: { $in: soleOwnedObjectIds } })
            .select('id _id')
            .lean()
        : [];

    const allAgents = [...soleOwnedAgents, ...legacyAgents];

    if (allAgents.length === 0) {
      return;
    }

    const agentIds = allAgents.map((agent) => agent.id);
    const agentObjectIds = allAgents.map((agent) => agent._id);

    await Promise.all(agentIds.map((id) => removeAgentFromAllProjects(id)));

    await AclEntry.deleteMany({
      resourceType: { $in: [ResourceType.AGENT, ResourceType.REMOTE_AGENT] },
      resourceId: { $in: agentObjectIds },
    });

    try {
      await Agent.updateMany(
        { 'edges.to': { $in: agentIds } },
        { $pull: { edges: { to: { $in: agentIds } } } },
      );
    } catch (error) {
      logger.error('[deleteUserAgents] Error removing agents from handoff edges', error);
    }

    try {
      await User.updateMany(
        { 'favorites.agentId': { $in: agentIds } },
        { $pull: { favorites: { agentId: { $in: agentIds } } } },
      );
    } catch (error) {
      logger.error('[deleteUserAgents] Error removing agents from user favorites', error);
    }

    try {
      await removeAgentUsageByAgentIds(agentObjectIds);
    } catch (error) {
      logger.error('[deleteUserAgents] Error removing agents from sidebar usage', error);
    }

    await Agent.deleteMany({ _id: { $in: agentObjectIds } });
  } catch (error) {
    logger.error('[deleteUserAgents] General error:', error);
  }
};

/**
 * Get agents by accessible IDs with optional cursor-based pagination.
 * @param {Object} params - The parameters for getting accessible agents.
 * @param {Array} [params.accessibleIds] - Array of agent ObjectIds the user has ACL access to.
 * @param {Object} [params.otherParams] - Additional query parameters (including author filter).
 * @param {number} [params.limit] - Number of agents to return (max 100). If not provided, returns all agents.
 * @param {string} [params.after] - Cursor for pagination - get agents after this cursor. // base64 encoded JSON string with updatedAt and _id.
 * @param {number|string} [params.page] - One-based page number for offset pagination.
 * @returns {Promise<Object>} A promise that resolves to an object containing the agents data and pagination info.
 */
const agentListProjection = {
  id: 1,
  _id: 1,
  name: 1,
  name_en: 1,
  name_fr: 1,
  avatar: 1,
  visualMode: 1,
  iconKey: 1,
  author: 1,
  provider: 1,
  model: 1,
  dataClassification: 1,
  projectIds: 1,
  description: 1,
  description_en: 1,
  description_fr: 1,
  updatedAt: 1,
  category: 1,
  support_contact: 1,
  is_promoted: 1,
  governance: 1,
  visibility: 1,
  reasoning_effort: 1,
  allow_reasoning_effort_override: 1,
  'model_parameters.reasoning_effort': 1,
};

const getAgentListProjection = ({ includeSkillConfig = false } = {}) => ({
  ...agentListProjection,
  ...(includeSkillConfig ? { skills_enabled: 1, skills: 1 } : {}),
});

const buildAccessibleAgentsQuery = ({ accessibleIds = [], otherParams = {}, after = null }) => {
  const baseQuery = { ...otherParams, _id: { $in: accessibleIds } };

  if (!after) {
    return baseQuery;
  }

  try {
    const cursor = JSON.parse(Buffer.from(after, 'base64').toString('utf8'));
    const { updatedAt, _id } = cursor;
    const cursorCondition = {
      $or: [
        { updatedAt: { $lt: new Date(updatedAt) } },
        { updatedAt: new Date(updatedAt), _id: { $gt: new mongoose.Types.ObjectId(_id) } },
      ],
    };

    if (Object.keys(baseQuery).length > 0) {
      baseQuery.$and = [{ ...baseQuery }, cursorCondition];
      Object.keys(baseQuery).forEach((key) => {
        if (key !== '$and') {
          delete baseQuery[key];
        }
      });
      return baseQuery;
    }

    return cursorCondition;
  } catch (error) {
    logger.warn('Invalid cursor:', error.message);
    return baseQuery;
  }
};

const getListAgentsByAccess = async ({
  accessibleIds = [],
  otherParams = {},
  limit = null,
  after = null,
  page = null,
  includeSkillConfig = false,
}) => {
  const isPaginated = limit !== null && limit !== undefined;
  const isPagePaginated = isPaginated && page !== null && page !== undefined;
  const normalizedLimit = isPaginated ? Math.min(Math.max(1, parseInt(limit) || 20), 100) : null;
  const normalizedPage = isPagePaginated ? Math.max(1, parseInt(page, 10) || 1) : null;
  const baseQuery = buildAccessibleAgentsQuery({
    accessibleIds,
    otherParams,
    after: isPagePaginated ? null : after,
  });

  let agents;
  let hasMore = false;
  let nextCursor = null;
  let pagination;

  if (isPagePaginated) {
    const totalItems = await Agent.countDocuments(baseQuery);
    const totalPages = Math.max(1, Math.ceil(totalItems / normalizedLimit));
    const currentPage = totalItems === 0 ? 1 : Math.min(normalizedPage, totalPages);
    const skip = (currentPage - 1) * normalizedLimit;

    agents = await Agent.find(baseQuery, getAgentListProjection({ includeSkillConfig }))
      .sort({ updatedAt: -1, _id: 1 })
      .skip(skip)
      .limit(normalizedLimit)
      .lean();

    hasMore = currentPage < totalPages;
    pagination = {
      page: currentPage,
      pageSize: normalizedLimit,
      totalItems,
      totalPages,
      hasPreviousPage: currentPage > 1,
      hasNextPage: hasMore,
    };
  } else {
    let query = Agent.find(baseQuery, getAgentListProjection({ includeSkillConfig })).sort({
      updatedAt: -1,
      _id: 1,
    });

    if (isPaginated) {
      query = query.limit(normalizedLimit + 1);
    }

    agents = await query.lean();
    hasMore = isPaginated ? agents.length > normalizedLimit : false;

    if (isPaginated && hasMore) {
      const lastAgent = agents[normalizedLimit - 1];
      nextCursor = Buffer.from(
        JSON.stringify({
          updatedAt: lastAgent.updatedAt.toISOString(),
          _id: lastAgent._id.toString(),
        }),
      ).toString('base64');
    }
  }

  const data = (isPaginated && !isPagePaginated ? agents.slice(0, normalizedLimit) : agents).map(
    (agent) => {
      const normalizedAgent = normalizeGovernance(agent);
      if (normalizedAgent.author) {
        normalizedAgent.author = normalizedAgent.author.toString();
      }
      return normalizedAgent;
    },
  );

  return {
    object: 'list',
    data,
    first_id: data.length > 0 ? data[0].id : null,
    last_id: data.length > 0 ? data[data.length - 1].id : null,
    has_more: hasMore,
    after: nextCursor,
    ...(pagination ? { pagination } : {}),
  };
};

/**
 * Get all agents.
 * @deprecated Use getListAgentsByAccess for ACL-aware agent listing
 * @param {Object} searchParameter - The search parameters to find matching agents.
 * @param {string} searchParameter.author - The user ID of the agent's author.
 * @returns {Promise<Object>} A promise that resolves to an object containing the agents data and pagination info.
 */
const _getListAgents = async (searchParameter) => {
  const { author, ...otherParams } = searchParameter;

  let query = Object.assign({ author }, otherParams);

  const globalProject = await getProjectByName(GLOBAL_PROJECT_NAME, ['agentIds']);
  if (globalProject && (globalProject.agentIds?.length ?? 0) > 0) {
    const globalQuery = { id: { $in: globalProject.agentIds }, ...otherParams };
    delete globalQuery.author;
    query = { $or: [globalQuery, query] };
  }
  const agents = (
    await Agent.find(query, {
      id: 1,
      _id: 1,
      name: 1,
      name_en: 1,
      name_fr: 1,
      avatar: 1,
      author: 1,
      provider: 1,
      model: 1,
      projectIds: 1,
      description: 1,
      description_en: 1,
      description_fr: 1,
      // @deprecated - isCollaborative replaced by ACL permissions
      isCollaborative: 1,
      category: 1,
    }).lean()
  ).map((agent) => {
    if (agent.author?.toString() !== author) {
      delete agent.author;
    }
    if (agent.author) {
      agent.author = agent.author.toString();
    }
    return agent;
  });

  const hasMore = agents.length > 0;
  const firstId = agents.length > 0 ? agents[0].id : null;
  const lastId = agents.length > 0 ? agents[agents.length - 1].id : null;

  return {
    data: agents,
    has_more: hasMore,
    first_id: firstId,
    last_id: lastId,
  };
};
/**
 * Updates the projects associated with an agent, adding and removing project IDs as specified.
 * This function also updates the corresponding projects to include or exclude the agent ID.
 *
 * @param {Object} params - Parameters for updating the agent's projects.
 * @param {IUser} params.user - Parameters for updating the agent's projects.
 * @param {string} params.agentId - The ID of the agent to update.
 * @param {string[]} [params.projectIds] - Array of project IDs to add to the agent.
 * @param {string[]} [params.removeProjectIds] - Array of project IDs to remove from the agent.
 * @returns {Promise<MongoAgent>} The updated agent document.
 * @throws {Error} If there's an error updating the agent or projects.
 */
const updateAgentProjects = async ({ user, agentId, projectIds, removeProjectIds }) => {
  const updateOps = {};

  if (removeProjectIds && removeProjectIds.length > 0) {
    for (const projectId of removeProjectIds) {
      await removeAgentIdsFromProject(projectId, [agentId]);
    }
    updateOps.$pull = { projectIds: { $in: removeProjectIds } };
  }

  if (projectIds && projectIds.length > 0) {
    for (const projectId of projectIds) {
      await addAgentIdsToProject(projectId, [agentId]);
    }
    updateOps.$addToSet = { projectIds: { $each: projectIds } };
  }

  if (Object.keys(updateOps).length === 0) {
    return await getAgent({ id: agentId });
  }

  const updateQuery = { id: agentId, author: user.id };
  if (user.role === SystemRoles.ADMIN) {
    delete updateQuery.author;
  }

  const updatedAgent = await updateAgent(updateQuery, updateOps, {
    updatingUserId: user.id,
    skipVersioning: true,
  });
  if (updatedAgent) {
    return updatedAgent;
  }
  if (updateOps.$addToSet) {
    for (const projectId of projectIds) {
      await removeAgentIdsFromProject(projectId, [agentId]);
    }
  } else if (updateOps.$pull) {
    for (const projectId of removeProjectIds) {
      await addAgentIdsToProject(projectId, [agentId]);
    }
  }

  return await getAgent({ id: agentId });
};

/**
 * Reverts an agent to a specific version in its version history.
 * @param {Object} searchParameter - The search parameters to find the agent to revert.
 * @param {string} searchParameter.id - The ID of the agent to revert.
 * @param {string} [searchParameter.author] - The user ID of the agent's author.
 * @param {number} versionIndex - The index of the version to revert to in the versions array.
 * @returns {Promise<MongoAgent>} The updated agent document after reverting.
 * @throws {Error} If the agent is not found or the specified version does not exist.
 */
const revertAgentVersion = async (searchParameter, versionIndex) => {
  const agent = await Agent.findOne(searchParameter);
  if (!agent) {
    throw new Error('Agent not found');
  }

  if (!agent.versions || !agent.versions[versionIndex]) {
    throw new Error(`Version ${versionIndex} not found`);
  }

  const revertToVersion = agent.versions[versionIndex];

  const updateData = {
    ...revertToVersion,
  };

  delete updateData._id;
  delete updateData.id;
  delete updateData.versions;
  delete updateData.author;
  delete updateData.updatedBy;

  return normalizeGovernance(
    await Agent.findOneAndUpdate(searchParameter, updateData, { new: true }).lean(),
  );
};

/**
 * Generates a hash of action metadata for version comparison
 * @param {string[]} actionIds - Array of action IDs in format "domain_action_id"
 * @param {Action[]} actions - Array of action documents
 * @returns {Promise<string>} - SHA256 hash of the action metadata
 */
const generateActionMetadataHash = async (actionIds, actions) => {
  if (!actionIds || actionIds.length === 0) {
    return '';
  }

  // Create a map of action_id to metadata for quick lookup
  const actionMap = new Map();
  actions.forEach((action) => {
    actionMap.set(action.action_id, action.metadata);
  });

  // Sort action IDs for consistent hashing
  const sortedActionIds = [...actionIds].sort();

  // Build a deterministic string representation of all action metadata
  const metadataString = sortedActionIds
    .map((actionFullId) => {
      // Extract just the action_id part (after the delimiter)
      const parts = actionFullId.split(actionDelimiter);
      const actionId = parts[1];

      const metadata = actionMap.get(actionId);
      if (!metadata) {
        return `${actionId}:null`;
      }

      // Sort metadata keys for deterministic output
      const sortedKeys = Object.keys(metadata).sort();
      const metadataStr = sortedKeys
        .map((key) => `${key}:${JSON.stringify(metadata[key])}`)
        .join(',');
      return `${actionId}:{${metadataStr}}`;
    })
    .join(';');

  // Use Web Crypto API to generate hash
  const encoder = new TextEncoder();
  const data = encoder.encode(metadataString);
  const hashBuffer = await crypto.webcrypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');

  return hashHex;
};
/**
 * Counts the number of official marketplace agents.
 * @returns  {Promise<number>} - The count of official marketplace agents
 */
const countOfficialAgents = async () => {
  const count = await Agent.countDocuments({
    visibility: AgentVisibility.MARKETPLACE,
    'governance.status': AgentGovernanceStatus.PUBLISHED,
    'governance.isOfficial': true,
  });
  return count;
};

/**
 * Load a default agent based on the endpoint
 * @param {string} endpoint
 * @returns {Agent | null}
 */

module.exports = {
  getAgent,
  getAgents,
  loadAgent,
  createAgent,
  updateAgent,
  deleteAgent,
  softDeleteAgent,
  restoreSoftDeletedAgent,
  deleteUserAgents,
  revertAgentVersion,
  updateAgentProjects,
  countOfficialAgents,
  addAgentResourceFile,
  getListAgentsByAccess,
  removeAgentResourceFiles,
  generateActionMetadataHash,
  normalizeGovernance,
  AgentGovernanceStatus,
  AgentVisibility,
};
