const {
  AGENT_DRAFT_BUNDLE_V1_VERSION,
  AGENT_DRAFT_V1_EXAMPLE,
} = require('librechat-data-provider');

jest.mock('@librechat/data-schemas', () => ({
  logger: {
    error: jest.fn(),
    warn: jest.fn(),
  },
}));

jest.mock('~/models/Agent', () => ({
  AgentGovernanceStatus: { DRAFT: 'draft' },
  AgentVisibility: { PRIVATE: 'private' },
  createAgent: jest.fn(),
  deleteAgent: jest.fn(),
  getAgent: jest.fn(),
  updateAgent: jest.fn(),
}));

jest.mock('~/models/AgentUsage', () => ({
  recordAgentUsage: jest.fn(),
}));

jest.mock('~/server/services/AgentBuilderConfigService', () => ({
  buildAgentBuilderCapabilityManifest: jest.fn(),
  hydrateAgentBuilderManifestForBundle: jest.fn(),
  resolveAgentDraftBundle: jest.fn(),
  searchAgentBuilderCatalog: jest.fn(),
}));

jest.mock('~/server/services/AgentBuilderClusterService', () => ({
  ...jest.requireActual('~/server/services/AgentBuilderClusterService'),
  persistAgentCluster: jest.fn(),
}));

jest.mock('~/server/services/Config', () => ({
  getCachedTools: jest.fn(),
}));

jest.mock('~/server/services/MCP', () => ({
  createMCPPermissionContext: jest.fn(() => ({ canUseServers: jest.fn() })),
  resolveConfigServers: jest.fn(),
}));

jest.mock('~/server/services/PermissionService', () => ({
  grantPermission: jest.fn(),
}));

jest.mock('~/server/services/AuditService', () => ({
  trackAuditEvent: jest.fn(),
}));

jest.mock('~/server/controllers/agents/v1', () => ({
  classifyAgentReferences: jest.fn(),
  filterAuthorizedTools: jest.fn(),
  validateProtectedBAgentPayload: jest.fn(),
}));

const { createAgent, deleteAgent, getAgent, updateAgent } = require('~/models/Agent');
const { recordAgentUsage } = require('~/models/AgentUsage');
const {
  buildAgentBuilderCapabilityManifest,
  hydrateAgentBuilderManifestForBundle,
  resolveAgentDraftBundle,
  searchAgentBuilderCatalog,
} = require('~/server/services/AgentBuilderConfigService');
const {
  AgentClusterPersistenceError,
  buildAgentClusterPlan,
  persistAgentCluster,
} = require('~/server/services/AgentBuilderClusterService');
const { getCachedTools } = require('~/server/services/Config');
const { grantPermission } = require('~/server/services/PermissionService');
const { trackAuditEvent } = require('~/server/services/AuditService');
const {
  classifyAgentReferences,
  filterAuthorizedTools,
  validateProtectedBAgentPayload,
} = require('~/server/controllers/agents/v1');
const {
  createAgentCluster,
  getAgentBuilderManifest,
  resolveAgentBuilderDraft,
  searchAgentBuilderCatalog: searchAgentBuilderCatalogController,
} = require('./builder');

const createResponse = () => {
  const response = {
    status: jest.fn(),
    json: jest.fn(),
  };
  response.status.mockReturnValue(response);
  return response;
};

const createRequest = ({ body, query } = {}) => ({
  body: body ?? {},
  query: query ?? {},
  config: {
    endpoints: {
      agents: {
        capabilities: [],
      },
    },
  },
  user: {
    id: 'user_1',
    role: 'USER',
  },
});

const createBundle = (postCreate = {}) => {
  const draft = structuredClone(AGENT_DRAFT_V1_EXAMPLE);
  draft.post_create = {
    ...draft.post_create,
    ...postCreate,
  };
  return {
    schema_version: AGENT_DRAFT_BUNDLE_V1_VERSION,
    data_classification: 'unclassified',
    root_draft_key: draft.draft_key,
    drafts: [draft],
    relationships: [],
  };
};

const resolvedDraft = {
  draft_key: 'primary',
  name_en: 'Policy Research Assistant',
  name_fr: 'Assistant de recherche sur les politiques',
  description_en: 'English description',
  description_fr: 'Description francaise',
  instructions: 'Use authoritative sources.',
  conversation_starters: [],
  dataClassification: 'unclassified',
  category: 'general',
  provider: 'azureOpenAI',
  model: 'gpt-5.4',
  execute_code: false,
  web_search: false,
  file_search: false,
  artifacts: '',
  end_after_tools: false,
  hide_sequential_outputs: false,
  visualMode: 'category',
  iconKey: '',
  reasoning_effort: null,
  allow_reasoning_effort_override: true,
  model_parameters: { max_output_tokens: null, max_tokens: null },
  recursion_limit: null,
  support_contact: null,
  tools: [],
  tool_options: {},
  skills_enabled: false,
  skills: null,
  subagents: {
    enabled: false,
    allowSelf: false,
    agent_ids: [],
  },
};

const createResolvedResult = (bundle) => ({
  status: 'resolved',
  bundle,
  resolutions: [],
  issues: [],
  resolved: {
    data_classification: bundle.data_classification,
    root_draft_key: bundle.root_draft_key,
    runtime_defaults: {
      provider: 'azureOpenAI',
      model: 'gpt-5.4',
    },
    drafts: [resolvedDraft],
    relationships: [],
  },
});

describe('Agent Builder controller', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    buildAgentBuilderCapabilityManifest.mockResolvedValue({ schema_version: 'manifest' });
    hydrateAgentBuilderManifestForBundle.mockImplementation(async ({ manifest }) => ({
      manifest,
      exactCatalogKeys: new Set(),
    }));
    searchAgentBuilderCatalog.mockResolvedValue({
      data_classification: 'unclassified',
      kind: 'skill',
      query: 'research',
      items: [],
      truncated: false,
    });
    getCachedTools.mockResolvedValue({});
    filterAuthorizedTools.mockImplementation(async ({ tools }) => tools);
    validateProtectedBAgentPayload.mockResolvedValue(undefined);
    classifyAgentReferences.mockResolvedValue({
      missing: [],
      unauthorized: [],
      incompatible: [],
    });
    createAgent.mockImplementation(async (payload) => ({
      ...payload,
      _id: `mongo_${payload.id}`,
    }));
    getAgent.mockResolvedValue({
      ...resolvedDraft,
      id: 'agent_primary',
      author: 'user_1',
    });
    updateAgent.mockImplementation(async (_query, payload) => ({
      ...resolvedDraft,
      ...payload,
      id: 'agent_primary',
      _id: 'mongo_agent_primary',
    }));
    deleteAgent.mockResolvedValue(undefined);
    grantPermission.mockResolvedValue(undefined);
    recordAgentUsage.mockResolvedValue(undefined);
  });

  test('returns a classification-scoped manifest without recording a change event', async () => {
    const req = createRequest({
      query: { dataClassification: 'protected_b' },
    });
    const res = createResponse();

    await getAgentBuilderManifest(req, res);

    expect(buildAgentBuilderCapabilityManifest).toHaveBeenCalledWith({
      req,
      classification: 'protected_b',
    });
    expect(req.auditBusinessEventHandled).toBe(true);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({ schema_version: 'manifest' });
    expect(trackAuditEvent).not.toHaveBeenCalled();
  });

  test('returns a governed conflict when the classification has no builder model', async () => {
    buildAgentBuilderCapabilityManifest.mockRejectedValue(
      Object.assign(new Error('No Agent Builder model is configured for this classification'), {
        code: 'AGENT_BUILDER_MODEL_UNAVAILABLE_FOR_CLASSIFICATION',
        statusCode: 409,
      }),
    );
    const req = createRequest({
      query: { dataClassification: 'protected_b' },
    });
    const res = createResponse();

    await getAgentBuilderManifest(req, res);

    expect(req.auditBusinessEventHandled).toBe(true);
    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'AGENT_BUILDER_MODEL_UNAVAILABLE_FOR_CLASSIFICATION',
      }),
    );
  });

  test('searches a permission-filtered catalog with validated query parameters', async () => {
    const req = createRequest({
      query: {
        dataClassification: 'unclassified',
        kind: 'skill',
        q: 'research',
        limit: '10',
      },
    });
    const res = createResponse();

    await searchAgentBuilderCatalogController(req, res);

    expect(searchAgentBuilderCatalog).toHaveBeenCalledWith({
      req,
      classification: 'unclassified',
      kind: 'skill',
      query: 'research',
      limit: 10,
    });
    expect(req.auditBusinessEventHandled).toBe(true);
    expect(res.status).toHaveBeenCalledWith(200);
  });

  test('returns blocked draft resolution as an actionable domain result', async () => {
    const bundle = createBundle();
    const blocked = {
      status: 'blocked',
      bundle,
      resolutions: [],
      issues: [{ code: 'AGENT_BUILDER_REFERENCE_UNRESOLVED' }],
      resolved: null,
    };
    resolveAgentDraftBundle.mockReturnValue(blocked);
    const req = createRequest({ body: { bundle } });
    const res = createResponse();

    await resolveAgentBuilderDraft(req, res);

    expect(req.auditBusinessEventHandled).toBe(true);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(blocked);
  });

  test('creates and patches a governed cluster and returns post-create work', async () => {
    const bundle = createBundle({
      file_uploads_requested: true,
      visibility_intent: 'team',
      notes: ['Attach the approved evidence pack.'],
    });
    const resolution = createResolvedResult(bundle);
    resolveAgentDraftBundle.mockReturnValue(resolution);
    persistAgentCluster.mockImplementation(
      async ({ resolvedBundle, createDraft, updateRelationships }) => {
        const plan = buildAgentClusterPlan(resolvedBundle, () => 'agent_primary');
        const created = await createDraft(plan.nodes[0].basePayload);
        const updated = await updateRelationships('agent_primary', {
          edges: [],
          agent_ids: [],
          subagents: {
            enabled: false,
            allowSelf: false,
            agent_ids: [],
          },
        });
        return {
          rootAgent: updated,
          agents: [updated],
          draftIdByKey: { primary: created.id },
        };
      },
    );
    const req = createRequest({ body: { bundle } });
    const res = createResponse();

    await createAgentCluster(req, res);

    expect(createAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'agent_primary',
        author: 'user_1',
        visibility: 'private',
        governance: {
          status: 'draft',
          isOfficial: false,
        },
      }),
    );
    expect(grantPermission).toHaveBeenCalledTimes(2);
    expect(validateProtectedBAgentPayload).toHaveBeenCalledTimes(2);
    expect(classifyAgentReferences).toHaveBeenCalledWith(
      new Set(),
      'user_1',
      'USER',
      expect.objectContaining({
        selfAgentId: 'agent_primary',
      }),
    );
    expect(updateAgent).toHaveBeenCalledWith(
      { id: 'agent_primary', author: 'user_1' },
      expect.objectContaining({
        edges: [],
        agent_ids: [],
      }),
      { updatingUserId: 'user_1' },
    );
    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        draftIdByKey: { primary: 'agent_primary' },
        postCreateTasks: [
          expect.objectContaining({
            draft_key: 'primary',
            agent_id: 'agent_primary',
            file_uploads_requested: true,
            visibility_intent: 'team',
          }),
        ],
      }),
    );
    expect(trackAuditEvent).toHaveBeenCalledWith(
      req,
      expect.objectContaining({
        eventName: 'audit.agent.cluster_created',
        outcome: 'success',
        markHandled: true,
      }),
    );
  });

  test('fails closed when a draft tool is no longer authorized', async () => {
    const bundle = createBundle();
    const resolution = createResolvedResult(bundle);
    resolution.resolved.drafts[0] = {
      ...resolution.resolved.drafts[0],
      tools: ['removed_tool'],
    };
    resolveAgentDraftBundle.mockReturnValue(resolution);
    filterAuthorizedTools.mockResolvedValue([]);
    persistAgentCluster.mockImplementation(async ({ resolvedBundle, createDraft }) => {
      const plan = buildAgentClusterPlan(resolvedBundle, () => 'agent_primary');
      return createDraft(plan.nodes[0].basePayload);
    });
    const req = createRequest({ body: { bundle } });
    const res = createResponse();

    await createAgentCluster(req, res);

    expect(createAgent).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'AGENT_BUILDER_TOOL_UNAVAILABLE',
      }),
    );
  });

  test('rejects a relationship when access changes before the patch phase', async () => {
    const bundle = createBundle();
    const resolution = createResolvedResult(bundle);
    resolveAgentDraftBundle.mockReturnValue(resolution);
    classifyAgentReferences.mockResolvedValue({
      missing: [],
      unauthorized: ['agent_other'],
      incompatible: [],
    });
    persistAgentCluster.mockImplementation(async ({ updateRelationships }) =>
      updateRelationships('agent_primary', {
        edges: [{ from: 'agent_primary', to: 'agent_other', edgeType: 'handoff' }],
        agent_ids: [],
        subagents: {
          enabled: false,
          allowSelf: false,
          agent_ids: [],
        },
      }),
    );
    const req = createRequest({ body: { bundle } });
    const res = createResponse();

    await createAgentCluster(req, res);

    expect(updateAgent).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'AGENT_BUILDER_AGENT_REFERENCE_UNAVAILABLE',
      }),
    );
  });

  test('returns rollback diagnostics for an incomplete persistence rollback', async () => {
    const bundle = createBundle();
    resolveAgentDraftBundle.mockReturnValue(createResolvedResult(bundle));
    const policyError = Object.assign(new Error('Policy changed'), {
      code: 'AGENT_CLASSIFICATION_POLICY_DENIED',
      statusCode: 403,
    });
    persistAgentCluster.mockRejectedValue(
      new AgentClusterPersistenceError('Rollback incomplete', {
        cause: policyError,
        code: 'rollback_incomplete',
        createdAgentIds: ['agent_primary'],
        rollbackFailures: [{ agentId: 'agent_primary', message: 'database unavailable' }],
      }),
    );
    const req = createRequest({ body: { bundle } });
    const res = createResponse();

    await createAgentCluster(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'rollback_incomplete',
        details: {
          createdAgentIds: ['agent_primary'],
          rollbackFailures: [{ agentId: 'agent_primary', message: 'database unavailable' }],
        },
      }),
    );
    expect(trackAuditEvent).toHaveBeenCalledWith(
      req,
      expect.objectContaining({
        outcome: 'failure',
        metadata: expect.objectContaining({
          rollbackFailureCount: 1,
        }),
      }),
    );
  });

  test('waits for every owner permission grant before cleaning up a failed draft', async () => {
    const bundle = createBundle();
    resolveAgentDraftBundle.mockReturnValue(createResolvedResult(bundle));
    let resolveLateGrant;
    grantPermission
      .mockRejectedValueOnce(new Error('agent owner grant failed'))
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveLateGrant = resolve;
          }),
      );
    persistAgentCluster.mockImplementation(async ({ resolvedBundle, createDraft }) => {
      const plan = buildAgentClusterPlan(resolvedBundle, () => 'agent_primary');
      return createDraft(plan.nodes[0].basePayload);
    });
    const req = createRequest({ body: { bundle } });
    const res = createResponse();

    const creation = createAgentCluster(req, res);
    await new Promise((resolve) => setImmediate(resolve));

    expect(grantPermission).toHaveBeenCalledTimes(2);
    expect(deleteAgent).not.toHaveBeenCalled();

    resolveLateGrant();
    await creation;

    expect(deleteAgent).toHaveBeenCalledWith(
      {
        id: 'agent_primary',
        author: 'user_1',
      },
      { throwOnCleanupError: true },
    );
  });

  test('reports an orphan when owner permission setup and creation cleanup both fail', async () => {
    const bundle = createBundle();
    const resolution = createResolvedResult(bundle);
    resolveAgentDraftBundle.mockReturnValue(resolution);
    grantPermission.mockRejectedValue(new Error('permission service unavailable'));
    deleteAgent.mockRejectedValue(new Error('database unavailable'));
    persistAgentCluster.mockImplementation(async ({ resolvedBundle, createDraft }) => {
      const plan = buildAgentClusterPlan(resolvedBundle, () => 'agent_primary');
      return createDraft(plan.nodes[0].basePayload);
    });
    const req = createRequest({ body: { bundle } });
    const res = createResponse();

    await createAgentCluster(req, res);

    expect(createAgent).toHaveBeenCalledTimes(1);
    expect(deleteAgent).toHaveBeenCalledWith(
      {
        id: 'agent_primary',
        author: 'user_1',
      },
      { throwOnCleanupError: true },
    );
    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'rollback_incomplete',
        details: {
          createdAgentIds: ['agent_primary'],
          rollbackFailures: [{ agentId: 'agent_primary', message: 'database unavailable' }],
        },
      }),
    );
    expect(trackAuditEvent).toHaveBeenCalledWith(
      req,
      expect.objectContaining({
        outcome: 'failure',
        metadata: expect.objectContaining({
          rollbackFailureCount: 1,
        }),
      }),
    );
  });

  test('preserves a safe policy denial after a successful rollback', async () => {
    const bundle = createBundle();
    resolveAgentDraftBundle.mockReturnValue(createResolvedResult(bundle));
    const policyError = Object.assign(new Error('Policy changed'), {
      code: 'AGENT_CLASSIFICATION_POLICY_DENIED',
      statusCode: 403,
    });
    persistAgentCluster.mockRejectedValue(
      new AgentClusterPersistenceError('Cluster creation failed', {
        cause: policyError,
        code: 'cluster_create_failed',
        createdAgentIds: ['agent_primary'],
        rollbackFailures: [],
      }),
    );
    const req = createRequest({ body: { bundle } });
    const res = createResponse();

    await createAgentCluster(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Policy changed',
      code: 'AGENT_CLASSIFICATION_POLICY_DENIED',
    });
    expect(trackAuditEvent).toHaveBeenCalledWith(
      req,
      expect.objectContaining({
        outcome: 'rejected',
      }),
    );
  });

  test('rejects invalid request JSON before catalog resolution', async () => {
    const req = createRequest({ body: { bundle: { schema_version: 'unknown' } } });
    const res = createResponse();

    await createAgentCluster(req, res);

    expect(buildAgentBuilderCapabilityManifest).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        code: 'AGENT_BUILDER_INVALID_REQUEST',
      }),
    );
  });
});
