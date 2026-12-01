const { nanoid } = require('nanoid');
const { Tools, normalizeAgentMaxOutputTokens } = require('librechat-data-provider');

const RELATIONSHIP_TARGET_KINDS = new Set(['draft', 'existing_agent']);
const ROUTED_RELATIONSHIP_TYPES = new Set(['handoff', 'direct']);
const RELATIONSHIP_TYPES = new Set([...ROUTED_RELATIONSHIP_TYPES, 'subagent', 'chain']);
const MAX_CHAIN_ORDER = 100;

class AgentClusterPersistenceError extends Error {
  constructor(message, { cause, code, createdAgentIds, rollbackFailures } = {}) {
    super(message, { cause });
    this.name = 'AgentClusterPersistenceError';
    this.code = code;
    this.statusCode = 500;
    this.createdAgentIds = createdAgentIds ?? [];
    this.rollbackFailures = rollbackFailures ?? [];
  }
}

const toAgentId = () => `agent_${nanoid()}`;

const resolveRelationshipTarget = (relationship, draftIdByKey) => {
  if (!RELATIONSHIP_TARGET_KINDS.has(relationship.to_kind)) {
    throw new Error(`Unsupported relationship target kind: ${relationship.to_kind}`);
  }
  if (relationship.to_kind === 'existing_agent') {
    return relationship.to_ref;
  }

  const targetId = draftIdByKey.get(relationship.to_ref);
  if (!targetId) {
    throw new Error(`Unknown draft relationship target: ${relationship.to_ref}`);
  }
  return targetId;
};

const buildBaseTools = (draft) => {
  const tools = new Set(draft.tools ?? []);
  if (draft.execute_code) {
    tools.add(Tools.execute_code);
  }
  if (draft.file_search) {
    tools.add(Tools.file_search);
  }
  if (draft.web_search) {
    tools.add(Tools.web_search);
  }
  return [...tools];
};

const toBaseAgentPayload = (draft, id) => ({
  id,
  name: draft.name_en,
  name_en: draft.name_en,
  name_fr: draft.name_fr,
  description: draft.description_en,
  description_en: draft.description_en,
  description_fr: draft.description_fr,
  instructions: draft.instructions,
  conversation_starters: draft.conversation_starters,
  conversation_starters_fr: draft.conversation_starters_fr,
  dataClassification: draft.dataClassification,
  category: draft.category,
  provider: draft.provider,
  model: draft.model,
  model_parameters: normalizeAgentMaxOutputTokens(draft.model_parameters ?? {}),
  tools: buildBaseTools(draft),
  tool_options: draft.tool_options,
  artifacts: draft.artifacts,
  end_after_tools: draft.end_after_tools,
  hide_sequential_outputs: draft.hide_sequential_outputs,
  visualMode: draft.visualMode,
  iconKey: draft.iconKey || null,
  reasoning_effort: draft.reasoning_effort,
  allow_reasoning_effort_override: draft.allow_reasoning_effort_override,
  recursion_limit: draft.recursion_limit ?? undefined,
  support_contact: draft.support_contact ?? undefined,
  skills_enabled: draft.skills_enabled,
  skills: draft.skills == null ? undefined : [...new Set(draft.skills)],
  subagents: {
    enabled: draft.subagents.enabled,
    allowSelf: draft.subagents.allowSelf,
    agent_ids: [],
  },
});

const createRelationshipState = (draft) => ({
  edges: [],
  edgeKeys: new Set(),
  subagentIds: new Set(draft.subagents.agent_ids),
  subagentsEnabled: draft.subagents.enabled === true,
  allowSelf: draft.subagents.allowSelf === true,
  chain: [],
  chainOrders: new Set(),
  chainOrderByTarget: new Map(),
});

const addRoutedRelationship = ({ relationship, sourceId, targetId, state }) => {
  const edge = {
    from: sourceId,
    to: targetId,
    edgeType: relationship.edge_type,
    ...(relationship.description ? { description: relationship.description } : {}),
    ...(relationship.prompt ? { prompt: relationship.prompt } : {}),
    ...(relationship.promptKey ? { promptKey: relationship.promptKey } : {}),
    ...(relationship.excludeResults !== undefined
      ? { excludeResults: relationship.excludeResults }
      : {}),
  };
  const key = `${sourceId}:${targetId}:${relationship.edge_type}`;
  if (state.edgeKeys.has(key)) {
    return;
  }
  state.edgeKeys.add(key);
  state.edges.push(edge);
};

const addChainRelationship = ({ relationship, targetId, state }) => {
  if (
    !Number.isInteger(relationship.order) ||
    relationship.order < 0 ||
    relationship.order > MAX_CHAIN_ORDER
  ) {
    throw new Error('Chain relationships require an order');
  }
  const existingOrder = state.chainOrderByTarget.get(targetId);
  if (existingOrder !== undefined) {
    if (existingOrder === relationship.order) {
      return;
    }
    throw new Error(`Duplicate chain target: ${targetId}`);
  }
  if (state.chainOrders.has(relationship.order)) {
    throw new Error(`Duplicate chain order: ${relationship.order}`);
  }
  state.chainOrders.add(relationship.order);
  state.chainOrderByTarget.set(targetId, relationship.order);
  state.chain.push({ order: relationship.order, targetId });
};

const buildAgentClusterPlan = (resolvedBundle, createId = toAgentId) => {
  const draftIdByKey = new Map();
  const usedAgentIds = new Set();
  for (const draft of resolvedBundle.drafts) {
    if (draftIdByKey.has(draft.draft_key)) {
      throw new Error(`Duplicate draft key: ${draft.draft_key}`);
    }
    const id = createId(draft.draft_key);
    if (typeof id !== 'string' || id.trim() === '') {
      throw new Error(`Invalid generated agent identity for ${draft.draft_key}`);
    }
    if (usedAgentIds.has(id)) {
      throw new Error(`Duplicate generated agent identity: ${id}`);
    }
    draftIdByKey.set(draft.draft_key, id);
    usedAgentIds.add(id);
  }

  const rootId = draftIdByKey.get(resolvedBundle.root_draft_key);
  if (!rootId) {
    throw new Error(`Unknown root draft: ${resolvedBundle.root_draft_key}`);
  }

  const nodes = resolvedBundle.drafts.map((draft) => {
    const id = draftIdByKey.get(draft.draft_key);
    return {
      draftKey: draft.draft_key,
      id,
      basePayload: toBaseAgentPayload(draft, id),
    };
  });
  const nodeByDraftKey = new Map(nodes.map((node) => [node.draftKey, node]));
  const relationshipStateByDraftKey = new Map(
    resolvedBundle.drafts.map((draft) => [draft.draft_key, createRelationshipState(draft)]),
  );

  for (const relationship of resolvedBundle.relationships) {
    if (!RELATIONSHIP_TYPES.has(relationship.edge_type)) {
      throw new Error(`Unsupported relationship type: ${relationship.edge_type}`);
    }
    if (relationship.edge_type !== 'chain' && relationship.order != null) {
      throw new Error('Only chain relationships can include order');
    }
    const sourceNode = nodeByDraftKey.get(relationship.from_draft_key);
    if (!sourceNode) {
      throw new Error(`Unknown draft relationship source: ${relationship.from_draft_key}`);
    }
    const state = relationshipStateByDraftKey.get(relationship.from_draft_key);
    const targetId = resolveRelationshipTarget(relationship, draftIdByKey);

    if (relationship.edge_type === 'subagent') {
      state.subagentsEnabled = true;
      state.subagentIds.add(targetId);
      continue;
    }
    if (relationship.edge_type === 'chain') {
      addChainRelationship({ relationship, targetId, state });
      continue;
    }
    addRoutedRelationship({
      relationship,
      sourceId: sourceNode.id,
      targetId,
      state,
    });
  }

  const relationshipPatches = nodes.map((node) => {
    const state = relationshipStateByDraftKey.get(node.draftKey);
    return {
      draftKey: node.draftKey,
      id: node.id,
      data: {
        edges: state.edges,
        agent_ids: state.chain
          .sort((left, right) => left.order - right.order)
          .map(({ targetId }) => targetId),
        subagents: {
          enabled: state.subagentsEnabled,
          allowSelf: state.allowSelf,
          agent_ids: [...state.subagentIds],
        },
      },
    };
  });

  return {
    rootId,
    nodes,
    relationshipPatches,
    draftIdByKey: Object.fromEntries(draftIdByKey),
  };
};

const rollbackCreatedAgents = async (createdAgents, rollbackDraft) => {
  const rollbackFailures = [];
  for (let index = createdAgents.length - 1; index >= 0; index -= 1) {
    const agent = createdAgents[index];
    try {
      await rollbackDraft(agent);
    } catch (error) {
      rollbackFailures.push({
        agentId: agent.id,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return rollbackFailures;
};

const combinePersistenceDiagnostics = ({ createdAgents, error, rollbackFailures }) => {
  const nestedError = error instanceof AgentClusterPersistenceError ? error : null;
  const createdAgentIds = new Set(createdAgents.map(({ id }) => id));
  for (const agentId of nestedError?.createdAgentIds ?? []) {
    createdAgentIds.add(agentId);
  }
  const combinedRollbackFailures = [...(nestedError?.rollbackFailures ?? []), ...rollbackFailures];
  const rollbackIncomplete =
    nestedError?.code === 'rollback_incomplete' || combinedRollbackFailures.length > 0;

  return {
    createdAgentIds: [...createdAgentIds],
    rollbackFailures: combinedRollbackFailures,
    rollbackIncomplete,
  };
};

const persistAgentCluster = async ({
  resolvedBundle,
  createDraft,
  updateRelationships,
  rollbackDraft,
  createId,
}) => {
  const plan = buildAgentClusterPlan(resolvedBundle, createId);
  const createdAgents = [];

  try {
    for (const node of plan.nodes) {
      const created = await createDraft(node.basePayload);
      if (created?.id !== node.id) {
        if (created?.id) {
          createdAgents.push(created);
        }
        throw new Error(
          `Created agent identity mismatch for ${node.draftKey}: expected ${node.id}, received ${
            created?.id ?? 'missing'
          }`,
        );
      }
      createdAgents.push(created);
    }

    const updatedById = new Map();
    for (const patch of plan.relationshipPatches) {
      const updated = await updateRelationships(patch.id, patch.data);
      if (updated?.id !== patch.id) {
        throw new Error(
          `Updated agent identity mismatch for ${patch.draftKey}: expected ${patch.id}, received ${
            updated?.id ?? 'missing'
          }`,
        );
      }
      updatedById.set(patch.id, updated);
    }

    return {
      rootAgent: updatedById.get(plan.rootId) ?? createdAgents.find(({ id }) => id === plan.rootId),
      agents: createdAgents.map((agent) => updatedById.get(agent.id) ?? agent),
      draftIdByKey: plan.draftIdByKey,
    };
  } catch (error) {
    const rollbackFailures = await rollbackCreatedAgents(createdAgents, rollbackDraft);
    const diagnostics = combinePersistenceDiagnostics({
      createdAgents,
      error,
      rollbackFailures,
    });
    throw new AgentClusterPersistenceError(
      diagnostics.rollbackIncomplete
        ? 'Agent cluster creation failed and rollback was incomplete'
        : 'Agent cluster creation failed and all created agents were rolled back',
      {
        cause: error,
        code: diagnostics.rollbackIncomplete ? 'rollback_incomplete' : 'cluster_create_failed',
        createdAgentIds: diagnostics.createdAgentIds,
        rollbackFailures: diagnostics.rollbackFailures,
      },
    );
  }
};

module.exports = {
  AgentClusterPersistenceError,
  buildAgentClusterPlan,
  persistAgentCluster,
};
