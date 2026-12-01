const mongoose = require('mongoose');

const mockLogger = { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() };

jest.mock('@librechat/data-schemas', () => ({
  logger: mockLogger,
}));

const { ResourceType } = jest.requireActual('librechat-data-provider');

jest.mock('librechat-data-provider', () => ({
  ...jest.requireActual('librechat-data-provider'),
}));

/** The real bundle cannot load under this suite's runtime; the schemas themselves are covered by
 * `packages/api/src/agents/validation.spec.ts`, so parsing is a passthrough here. */
jest.mock('@librechat/api', () => ({
  agentAdminGovernanceUpdateSchema: { parse: (body) => body },
  agentAdminUpdateSchema: { parse: (body) => body },
}));

const mockGetAgent = jest.fn();
const mockUpdateAgent = jest.fn();
const mockBulkUpdateResourcePermissions = jest.fn();
const mockCreateNotifications = jest.fn();
const mockGetModelsConfig = jest.fn();
const mockGetEndpointsConfig = jest.fn();

const mockAgentGovernanceStatus = Object.freeze({
  DRAFT: 'draft',
  IN_REVIEW: 'in_review',
  PUBLISHED: 'published',
  ARCHIVED: 'archived',
  DISABLED: 'disabled',
  DELETED: 'deleted',
});
const mockAgentVisibility = Object.freeze({
  PRIVATE: 'private',
  SHARED_ONLY: 'shared_only',
  MARKETPLACE: 'marketplace',
});

jest.mock('~/models/Agent', () => ({
  getAgent: (...args) => mockGetAgent(...args),
  updateAgent: (...args) => mockUpdateAgent(...args),
  normalizeGovernance: (agent) => agent,
  AgentGovernanceStatus: mockAgentGovernanceStatus,
  AgentVisibility: mockAgentVisibility,
}));

jest.mock('~/server/services/PermissionService', () => ({
  bulkUpdateResourcePermissions: (...args) => mockBulkUpdateResourcePermissions(...args),
}));

jest.mock('~/models/Notification', () => ({
  createNotifications: (...args) => mockCreateNotifications(...args),
}));

jest.mock('~/server/services/AuditService', () => ({
  trackAuditEvent: jest.fn(),
}));

jest.mock('~/server/services/NovaModelCatalogueService', () => ({
  ...jest.requireActual('~/server/services/NovaModelCatalogueService'),
  getConfiguredNovaModels: (...args) => mockGetModelsConfig(...args),
  getNovaEndpointsConfig: (...args) => mockGetEndpointsConfig(...args),
}));

jest.mock('~/db/models', () => ({
  Agent: {
    findOne: jest.fn(),
    find: jest.fn(),
    aggregate: jest.fn(),
    countDocuments: jest.fn(),
  },
  User: { findById: jest.fn() },
}));

jest.mock('~/models', () => ({
  createCategory: jest.fn(),
  findCategoryByValue: jest.fn(),
  getAllCategories: jest.fn(),
  updateCategory: jest.fn(),
}));

const { Agent } = require('~/db/models');
const { findCategoryByValue } = require('~/models');
const {
  updateGovernance,
  updateAgentDetails,
  bulkMigrateAgentModels,
  listAgentModelUsage,
} = require('../AgentGovernanceAdminController');

const adminId = new mongoose.Types.ObjectId().toString();
const requesterId = new mongoose.Types.ObjectId().toString();
const agentObjectId = new mongoose.Types.ObjectId().toString();
const ownerId = new mongoose.Types.ObjectId().toString();
const secondOwnerId = new mongoose.Types.ObjectId().toString();

const createMockRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

const createMockReq = (body) => ({
  params: { agentId: 'agent_abc123' },
  body,
  user: { id: adminId, role: 'ADMIN' },
});

const mockAgentFindResult = (agents) => {
  const query = {
    select: jest.fn(),
    sort: jest.fn(),
    limit: jest.fn(),
    lean: jest.fn().mockResolvedValue(agents),
  };
  query.select.mockReturnValue(query);
  query.sort.mockReturnValue(query);
  query.limit.mockReturnValue(query);
  Agent.find.mockReturnValue(query);
  return query;
};

const baseAgent = (overrides = {}) => ({
  _id: agentObjectId,
  id: 'agent_abc123',
  name: 'Treasury Agent',
  name_en: 'Treasury Agent',
  name_fr: 'Agent du Trésor',
  description_en: 'Helps with Treasury Board work.',
  description_fr: 'Aide avec les travaux du Conseil du Trésor.',
  category: 'general',
  provider: 'openAI',
  model: 'legacy-model',
  visibility: mockAgentVisibility.SHARED_ONLY,
  governance: {
    status: mockAgentGovernanceStatus.IN_REVIEW,
    pendingPublicShareRequest: {
      requestedBy: requesterId,
      requestedAt: new Date('2026-01-01T00:00:00.000Z'),
      accessRoleId: 'agent_viewer',
    },
  },
  governanceEvents: [],
  author: null,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  ...overrides,
});

describe('AgentGovernanceAdminController.updateGovernance — public share decision notifications', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBulkUpdateResourcePermissions.mockResolvedValue({});
    mockCreateNotifications.mockResolvedValue([]);
    mockGetModelsConfig.mockResolvedValue({
      openAI: ['gpt-4o', 'gpt-4o-mini'],
    });
    mockGetEndpointsConfig.mockResolvedValue({
      openAI: { userProvide: false },
      agents: { disableBuilder: false },
    });
    // updateAgent echoes the persisted shape back with identity fields the controller relies on.
    mockUpdateAgent.mockImplementation((_search, updateData) =>
      Promise.resolve(
        baseAgent({
          governance: updateData.governance,
          visibility: updateData.visibility,
          governanceEvents: updateData.governanceEvents,
          provider: updateData.provider,
          model: updateData.model,
        }),
      ),
    );
  });

  it('notifies the requester when their public share request is approved', async () => {
    mockGetAgent.mockResolvedValue(baseAgent());
    const req = createMockReq({ status: 'published', visibility: 'marketplace' });
    const res = createMockRes();

    await updateGovernance(req, res);

    expect(mockCreateNotifications).toHaveBeenCalledTimes(1);
    const [payloads] = mockCreateNotifications.mock.calls[0];
    expect(payloads).toHaveLength(1);
    expect(payloads[0]).toMatchObject({
      source: 'agent_share',
      delivery: 'recipient',
      titleEn: 'Marketplace request approved',
      titleFr: 'Demande de partage approuvée',
      resourceType: ResourceType.AGENT,
    });
    expect(payloads[0].recipientUserId.toString()).toBe(requesterId);
    expect(payloads[0].bodyEn).toContain('Treasury Agent');
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('notifies the requester when their request is rejected back to draft', async () => {
    mockGetAgent.mockResolvedValue(baseAgent());
    const req = createMockReq({ status: 'draft' });
    const res = createMockRes();

    await updateGovernance(req, res);

    expect(mockCreateNotifications).toHaveBeenCalledTimes(1);
    const [payloads] = mockCreateNotifications.mock.calls[0];
    expect(payloads[0]).toMatchObject({
      source: 'agent_share',
      titleEn: 'Marketplace request declined',
      titleFr: 'Demande de partage refusée',
    });
    expect(payloads[0].recipientUserId.toString()).toBe(requesterId);
  });

  it('notifies the requester when the agent is archived while a request is pending', async () => {
    mockGetAgent.mockResolvedValue(baseAgent());
    const req = createMockReq({ status: 'archived' });
    const res = createMockRes();

    await updateGovernance(req, res);

    expect(mockCreateNotifications).toHaveBeenCalledTimes(1);
    expect(mockCreateNotifications.mock.calls[0][0][0].titleEn).toBe(
      'Marketplace request declined',
    );
  });

  it('clears the pending request and records a refusal event on reject', async () => {
    mockGetAgent.mockResolvedValue(baseAgent());
    const req = createMockReq({ status: 'draft' });
    const res = createMockRes();

    await updateGovernance(req, res);

    const [, updateData] = mockUpdateAgent.mock.calls[0];
    expect(updateData.governance.pendingPublicShareRequest).toBeUndefined();
    const clearedEvent = updateData.governanceEvents.find(
      (event) => event.type === 'public_share_request_cleared',
    );
    expect(clearedEvent?.metadata?.clearedBy).toBe('refusal');
  });

  it('does not notify when there is no pending public share request', async () => {
    mockGetAgent.mockResolvedValue(
      baseAgent({
        visibility: mockAgentVisibility.PRIVATE,
        governance: { status: mockAgentGovernanceStatus.DRAFT },
      }),
    );
    const req = createMockReq({ status: 'published', visibility: 'marketplace' });
    const res = createMockRes();

    await updateGovernance(req, res);

    expect(mockCreateNotifications).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('blocks marketplace publishing when bilingual metadata is incomplete', async () => {
    mockGetAgent.mockResolvedValue(baseAgent({ description_fr: '   ' }));
    const req = createMockReq({ status: 'published', visibility: 'marketplace' });
    const res = createMockRes();

    await updateGovernance(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Complete English and French agent metadata before marketplace publishing',
      missingFields: ['description_fr'],
    });
    expect(mockUpdateAgent).not.toHaveBeenCalled();
    expect(mockBulkUpdateResourcePermissions).not.toHaveBeenCalled();
  });

  it('does not notify the admin when they resolve their own request', async () => {
    mockGetAgent.mockResolvedValue(
      baseAgent({
        governance: {
          status: mockAgentGovernanceStatus.IN_REVIEW,
          pendingPublicShareRequest: {
            requestedBy: adminId,
            requestedAt: new Date('2026-01-01T00:00:00.000Z'),
            accessRoleId: 'agent_viewer',
          },
        },
      }),
    );
    const req = createMockReq({ status: 'published', visibility: 'marketplace' });
    const res = createMockRes();

    await updateGovernance(req, res);

    expect(mockCreateNotifications).not.toHaveBeenCalled();
  });

  it('still returns success if sending the notification fails', async () => {
    mockGetAgent.mockResolvedValue(baseAgent());
    mockCreateNotifications.mockRejectedValue(new Error('db down'));
    const req = createMockReq({ status: 'published', visibility: 'marketplace' });
    const res = createMockRes();

    await updateGovernance(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(mockLogger.error).toHaveBeenCalled();
  });
});

describe('AgentGovernanceAdminController.bulkMigrateAgentModels', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    Agent.countDocuments.mockResolvedValue(0);
    mockCreateNotifications.mockResolvedValue([]);
    mockGetModelsConfig.mockResolvedValue({
      openAI: ['gpt-4o', 'gpt-4o-mini'],
    });
    mockGetEndpointsConfig.mockResolvedValue({
      openAI: { userProvide: false },
      agents: { disableBuilder: false },
    });
    mockUpdateAgent.mockImplementation((search, updateData) =>
      Promise.resolve(
        baseAgent({
          id: search.id,
          provider: updateData.provider,
          model: updateData.model,
          author: ownerId,
        }),
      ),
    );
  });

  it('validates the Azure GPT-4.1 to GPT-5.6 Luna destination using Nova configuration', async () => {
    mockGetEndpointsConfig.mockResolvedValue({
      azureOpenAI: {},
      agents: { allowedProviders: ['azureOpenAI'] },
    });
    mockGetModelsConfig.mockResolvedValue({ azureOpenAI: ['gpt-5.6-luna'] });
    const req = createMockReq({
      sourceProvider: 'azureOpenAI',
      sourceModel: 'gpt-4.1',
      destinationProvider: 'azureOpenAI',
      destinationModel: 'gpt-5.6-luna',
    });
    const res = createMockRes();
    mockAgentFindResult([]);
    await bulkMigrateAgentModels(req, res);
    expect(mockGetEndpointsConfig).toHaveBeenCalledWith(req);
    expect(mockGetModelsConfig).toHaveBeenCalledWith(req, { availableOnly: true });
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('does not migrate when the authoritative Nova configuration is unavailable', async () => {
    const { NovaModelCatalogueError } = require('~/server/services/NovaModelCatalogueService');
    mockGetEndpointsConfig.mockRejectedValueOnce(new NovaModelCatalogueError(503));
    const req = createMockReq({
      sourceProvider: 'azureOpenAI',
      sourceModel: 'gpt-4.1',
      destinationProvider: 'azureOpenAI',
      destinationModel: 'gpt-5.6-luna',
    });
    const res = createMockRes();
    await bulkMigrateAgentModels(req, res);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(Agent.countDocuments).not.toHaveBeenCalled();
    expect(mockUpdateAgent).not.toHaveBeenCalled();
  });

  it('preserves structured validation details for malformed migration requests', async () => {
    const req = createMockReq({ sourceProvider: 42 });
    const res = createMockRes();

    await bulkMigrateAgentModels(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Invalid request data',
      details: expect.arrayContaining([
        expect.objectContaining({ path: ['sourceProvider'], code: 'invalid_type' }),
      ]),
    });
    expect(mockUpdateAgent).not.toHaveBeenCalled();
  });

  it('rejects identical source and destination models', async () => {
    const req = createMockReq({
      sourceProvider: 'openAI',
      sourceModel: 'gpt-4o',
      destinationProvider: 'openAI',
      destinationModel: 'gpt-4o',
    });
    const res = createMockRes();

    await bulkMigrateAgentModels(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockUpdateAgent).not.toHaveBeenCalled();
  });

  it('rejects unsupported destination models', async () => {
    const req = createMockReq({
      sourceProvider: 'openAI',
      sourceModel: 'legacy-model',
      destinationProvider: 'openAI',
      destinationModel: 'unsupported',
    });
    const res = createMockRes();

    await bulkMigrateAgentModels(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockUpdateAgent).not.toHaveBeenCalled();
  });

  it('rejects destinations whose provider is not a configured endpoint', async () => {
    mockGetModelsConfig.mockResolvedValue({
      openAI: ['gpt-4o', 'gpt-4o-mini'],
      anthropic: ['claude-opus-4-5'],
    });

    const req = createMockReq({
      sourceProvider: 'openAI',
      sourceModel: 'legacy-model',
      destinationProvider: 'anthropic',
      destinationModel: 'claude-opus-4-5',
    });
    const res = createMockRes();

    await bulkMigrateAgentModels(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Destination provider is not configured for this deployment',
    });
    expect(mockUpdateAgent).not.toHaveBeenCalled();
  });

  it('rejects destinations excluded by agents.allowedProviders', async () => {
    mockGetEndpointsConfig.mockResolvedValue({
      openAI: { userProvide: false },
      azureOpenAI: { userProvide: false },
      agents: { allowedProviders: ['azureOpenAI'] },
    });

    const req = createMockReq({
      sourceProvider: 'openAI',
      sourceModel: 'legacy-model',
      destinationProvider: 'openAI',
      destinationModel: 'gpt-4o-mini',
    });
    const res = createMockRes();

    await bulkMigrateAgentModels(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockUpdateAgent).not.toHaveBeenCalled();
  });

  it('migrates matching agents and groups owner notifications', async () => {
    const firstAgent = baseAgent({
      _id: new mongoose.Types.ObjectId().toString(),
      id: 'agent_one',
      name_en: 'Agent One',
      name_fr: 'Agent Un',
      author: ownerId,
    });
    const secondAgent = baseAgent({
      _id: new mongoose.Types.ObjectId().toString(),
      id: 'agent_two',
      name_en: 'Agent Two',
      name_fr: 'Agent Deux',
      author: ownerId,
    });
    const thirdAgent = baseAgent({
      _id: new mongoose.Types.ObjectId().toString(),
      id: 'agent_three',
      name_en: 'Agent Three',
      name_fr: 'Agent Trois',
      author: secondOwnerId,
    });

    mockAgentFindResult([firstAgent, secondAgent, thirdAgent]);
    mockUpdateAgent.mockImplementation((search, updateData) => {
      const source = [firstAgent, secondAgent, thirdAgent].find((agent) => agent.id === search.id);
      return Promise.resolve({
        ...source,
        provider: updateData.provider,
        model: updateData.model,
      });
    });

    const req = createMockReq({
      sourceProvider: 'openAI',
      sourceModel: 'legacy-model',
      destinationProvider: 'openAI',
      destinationModel: 'gpt-4o-mini',
    });
    const res = createMockRes();

    await bulkMigrateAgentModels(req, res);

    expect(Agent.find).toHaveBeenCalledWith({
      provider: 'openAI',
      model: 'legacy-model',
    });
    expect(mockUpdateAgent).toHaveBeenCalledTimes(3);
    expect(mockCreateNotifications).toHaveBeenCalledTimes(2);

    const firstNotification = mockCreateNotifications.mock.calls[0][0][0];
    const secondNotification = mockCreateNotifications.mock.calls[1][0][0];
    expect(firstNotification.titleEn).toBe('Agent models updated by administrator');
    expect(firstNotification.bodyEn).toContain('Agent One');
    expect(firstNotification.bodyEn).toContain('openAI/gpt-4o-mini');
    expect(firstNotification.bodyFr).toContain('Agent Un');
    expect(secondNotification.titleEn).toBe('Agent model updated by administrator');
    expect(secondNotification.bodyEn).toContain('Agent Three');

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        matched: 3,
        succeeded: 3,
        failed: 0,
        ownersNotified: 2,
        notificationErrors: [],
      }),
    );
  });

  it('keeps successful migrations when owner notification delivery fails', async () => {
    const agent = baseAgent({
      id: 'agent_notify_fail',
      author: ownerId,
    });
    mockAgentFindResult([agent]);
    mockUpdateAgent.mockResolvedValue({
      ...agent,
      provider: 'openAI',
      model: 'gpt-4o-mini',
    });
    mockCreateNotifications.mockRejectedValue(new Error('notify failed'));

    const req = createMockReq({
      sourceProvider: 'openAI',
      sourceModel: 'legacy-model',
      destinationProvider: 'openAI',
      destinationModel: 'gpt-4o-mini',
    });
    const res = createMockRes();

    await bulkMigrateAgentModels(req, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        matched: 1,
        succeeded: 1,
        failed: 0,
        ownersNotified: 0,
        notificationErrors: [expect.stringContaining('notify failed')],
      }),
    );
  });

  it('reports partial failures without aborting the batch', async () => {
    const successAgent = baseAgent({
      id: 'agent_ok',
      author: ownerId,
    });
    const failingAgent = baseAgent({
      _id: new mongoose.Types.ObjectId().toString(),
      id: 'agent_fail',
      author: secondOwnerId,
    });
    mockAgentFindResult([successAgent, failingAgent]);
    mockUpdateAgent.mockImplementation((search, updateData) => {
      if (search.id === 'agent_fail') {
        return Promise.reject(new Error('write failed'));
      }
      return Promise.resolve({
        ...successAgent,
        provider: updateData.provider,
        model: updateData.model,
      });
    });

    const req = createMockReq({
      sourceProvider: 'openAI',
      sourceModel: 'legacy-model',
      destinationProvider: 'openAI',
      destinationModel: 'gpt-4o-mini',
    });
    const res = createMockRes();

    await bulkMigrateAgentModels(req, res);

    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        matched: 2,
        succeeded: 1,
        failed: 1,
        errors: [{ agentId: 'agent_fail', error: 'write failed' }],
        ownersNotified: 1,
      }),
    );
  });

  it('scopes migration to the provided agent ids', async () => {
    const agent = baseAgent({
      _id: new mongoose.Types.ObjectId().toString(),
      id: 'agent_one',
      author: ownerId,
      provider: 'openAI',
      model: 'legacy-model',
    });
    mockAgentFindResult([agent]);

    const req = createMockReq({
      destinationProvider: 'openAI',
      destinationModel: 'gpt-4o-mini',
      agentIds: ['agent_one'],
    });
    const res = createMockRes();

    await bulkMigrateAgentModels(req, res);

    expect(Agent.find).toHaveBeenCalledWith({
      id: { $in: ['agent_one'] },
    });
    expect(mockUpdateAgent).toHaveBeenCalledTimes(1);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        matched: 1,
        succeeded: 1,
        failed: 0,
      }),
    );
  });

  it('rejects source migrations that exceed the synchronous safety limit', async () => {
    Agent.countDocuments.mockResolvedValue(1001);
    const req = createMockReq({
      sourceProvider: 'openAI',
      sourceModel: 'legacy-model',
      destinationProvider: 'openAI',
      destinationModel: 'gpt-4o-mini',
    });
    const res = createMockRes();

    await bulkMigrateAgentModels(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Migration matches 1001 agents; narrow the selection to 1000 or fewer',
    });
    expect(Agent.find).not.toHaveBeenCalled();
    expect(mockUpdateAgent).not.toHaveBeenCalled();
  });

  it('rejects requests that omit both agent ids and source model', async () => {
    const req = createMockReq({
      destinationProvider: 'openAI',
      destinationModel: 'gpt-4o-mini',
    });
    const res = createMockRes();

    await bulkMigrateAgentModels(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockUpdateAgent).not.toHaveBeenCalled();
  });
});

describe('AgentGovernanceAdminController.updateAgentDetails', () => {
  const mockReload = (agent) =>
    Agent.findOne.mockReturnValue({
      populate: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue(agent),
      }),
    });

  beforeEach(() => {
    jest.clearAllMocks();
    mockGetModelsConfig.mockResolvedValue({ openAI: ['gpt-4o', 'gpt-4o-mini'] });
    mockGetEndpointsConfig.mockResolvedValue({
      openAI: { userProvide: false },
      agents: { disableBuilder: false },
    });
    findCategoryByValue.mockResolvedValue({ value: 'finance', label: 'Finance' });
    mockUpdateAgent.mockImplementation((_search, updateData) =>
      Promise.resolve(baseAgent(updateData)),
    );
    mockReload(baseAgent());
  });

  it('persists the edited bilingual metadata and instructions', async () => {
    mockGetAgent.mockResolvedValue(baseAgent());
    const req = createMockReq({
      name_en: 'Budget Agent',
      name_fr: 'Agent budgétaire',
      description_en: 'Helps with budgets',
      instructions: 'You are a budget expert.',
    });
    const res = createMockRes();

    await updateAgentDetails(req, res);

    const [, updateData] = mockUpdateAgent.mock.calls[0];
    expect(updateData).toMatchObject({
      name_en: 'Budget Agent',
      name_fr: 'Agent budgétaire',
      description_en: 'Helps with budgets',
      instructions: 'You are a budget expert.',
    });
    expect(res.status).toHaveBeenCalledWith(200);
  });

  it('keeps the legacy name in sync with the English name', async () => {
    mockGetAgent.mockResolvedValue(baseAgent());
    const req = createMockReq({ name_en: 'Budget Agent' });
    const res = createMockRes();

    await updateAgentDetails(req, res);

    const [, updateData] = mockUpdateAgent.mock.calls[0];
    expect(updateData.name).toBe('Budget Agent');
  });

  it('falls back to the French name when the English name is cleared', async () => {
    mockGetAgent.mockResolvedValue(baseAgent());
    const req = createMockReq({ name_en: '' });
    const res = createMockRes();

    await updateAgentDetails(req, res);

    const [, updateData] = mockUpdateAgent.mock.calls[0];
    expect(updateData.name).toBe('Agent du Trésor');
  });

  it('leaves the legacy name untouched when only instructions change', async () => {
    mockGetAgent.mockResolvedValue(baseAgent());
    const req = createMockReq({ instructions: 'Updated instructions' });
    const res = createMockRes();

    await updateAgentDetails(req, res);

    const [, updateData] = mockUpdateAgent.mock.calls[0];
    expect(updateData.name).toBeUndefined();
  });

  it('rejects models that the deployment does not support', async () => {
    mockGetAgent.mockResolvedValue(baseAgent());
    const req = createMockReq({ provider: 'openAI', model: 'retired-model' });
    const res = createMockRes();

    await updateAgentDetails(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockUpdateAgent).not.toHaveBeenCalled();
  });

  it('rejects unknown categories', async () => {
    mockGetAgent.mockResolvedValue(baseAgent());
    findCategoryByValue.mockResolvedValue(null);
    const req = createMockReq({ category: 'not-a-category' });
    const res = createMockRes();

    await updateAgentDetails(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockUpdateAgent).not.toHaveBeenCalled();
  });

  it('refuses to edit soft-deleted agents', async () => {
    mockGetAgent.mockResolvedValue(baseAgent({ governance: { status: 'deleted' } }));
    const req = createMockReq({ name_en: 'Budget Agent' });
    const res = createMockRes();

    await updateAgentDetails(req, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(mockUpdateAgent).not.toHaveBeenCalled();
  });

  it('returns 404 when the agent does not exist', async () => {
    mockGetAgent.mockResolvedValue(null);
    const req = createMockReq({ name_en: 'Budget Agent' });
    const res = createMockRes();

    await updateAgentDetails(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(mockUpdateAgent).not.toHaveBeenCalled();
  });
});

describe('AgentGovernanceAdminController.listAgentModelUsage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('returns the provider/model pairs agents currently use', async () => {
    Agent.aggregate.mockResolvedValue([
      { _id: { provider: 'openAI', model: 'legacy-model' }, count: 2 },
      { _id: { provider: 'azureOpenAI', model: 'gpt-4o' }, count: 1 },
    ]);
    const res = createMockRes();

    await listAgentModelUsage({}, res);

    expect(Agent.aggregate).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json).toHaveBeenCalledWith({
      models: [
        { provider: 'openAI', model: 'legacy-model', count: 2 },
        { provider: 'azureOpenAI', model: 'gpt-4o', count: 1 },
      ],
    });
  });
});
