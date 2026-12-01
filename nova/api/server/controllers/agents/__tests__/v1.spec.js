jest.mock('~/models', () => ({
  createAgent: jest.fn(),
  getFiles: jest.fn().mockResolvedValue([]),
}));
jest.mock('~/models/Agent', () => ({
  getAgent: jest.fn(),
  createAgent: jest.fn(),
  AgentGovernanceStatus: {
    DRAFT: 'draft',
    PUBLISHED: 'published',
  },
  AgentVisibility: {
    PRIVATE: 'private',
    MARKETPLACE: 'marketplace',
  },
}));
jest.mock('~/models/Action', () => ({
  getActions: jest.fn(),
  updateAction: jest.fn(),
}));
jest.mock('~/models/AgentUsage', () => ({
  getSidebarUsageEntries: jest.fn(),
  recordAgentUsage: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('~/server/services/Config', () => ({
  getCachedTools: jest.fn().mockResolvedValue({ file_search: true }),
}));
jest.mock('~/server/services/MCP', () => ({
  resolveConfigServers: jest.fn().mockResolvedValue({}),
  createMCPPermissionContext: jest.fn(() => ({
    canUseServers: jest.fn().mockResolvedValue(true),
  })),
  userCanUseMCPServers: jest.fn().mockResolvedValue(true),
}));
jest.mock('~/config', () => ({
  getMCPServersRegistry: jest.fn(() => ({
    getAllServerConfigs: jest.fn().mockResolvedValue({}),
  })),
}));
jest.mock('~/server/services/PermissionService', () => ({
  findPubliclyAccessibleResources: jest.fn(),
  getResourcePermissionsMap: jest.fn(),
  findAccessibleResources: jest.fn(),
  hasPublicPermission: jest.fn(),
  grantPermission: jest.fn().mockResolvedValue({}),
  bulkUpdateResourcePermissions: jest.fn().mockResolvedValue({}),
}));
jest.mock('~/server/services/ProtectedBService', () => ({
  getClassificationPoliciesConfig: jest.fn().mockResolvedValue({ policies: [] }),
  getClassificationPolicy: jest.fn(() => ({ enabled: true })),
  isAllowedClassificationModel: jest.fn(() => true),
  isAllowedClassificationToolSet: jest.fn(() => true),
  isProtectedBClassification: jest.fn(() => false),
}));
jest.mock('nanoid');
jest.mock('~/server/services/AgentBuilderTranslationService', () => ({
  translateAgentMetadata: jest.fn(),
}));

const { duplicateAgent } = require('../v1');
const { createAgent } = require('~/models');
const { getAgent } = require('~/models/Agent');
const { getActions } = require('~/models/Action');
const { nanoid } = require('nanoid');
const { GuardrailError } = require('@librechat/api');
const { translateAgentMetadata: translateMetadataHandler } = require('../v1');
const { translateAgentMetadata } = require('~/server/services/AgentBuilderTranslationService');

describe('basic agent visibility', () => {
  test('preserves explicit expansion for the separately authorized EDIT route', async () => {
    getAgent.mockResolvedValue({
      id: 'synthetic-agent',
      author: 'synthetic-owner',
      model: 'gpt-test',
      provider: 'azure',
      instructions: 'private-configuration',
      governance: { status: 'draft' },
      versions: [],
    });
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await require('../v1').getAgent(
      { params: { id: 'synthetic-agent' }, user: { id: 'synthetic-editor' } },
      res,
      true,
    );
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0]).toHaveProperty('instructions', 'private-configuration');
  });
  test.each([undefined, jest.fn()])(
    'never expands a VIEW response for Express next=%s',
    async (next) => {
      getAgent.mockResolvedValue({
        id: 'synthetic-agent',
        author: 'synthetic-owner',
        model: 'gpt-test',
        provider: 'azure',
        instructions: 'private-configuration',
        dataClassification: 'protected_b',
        tools: ['execute_code', 'file_search', 'private_mcp_tool'],
        tool_resources: { execute_code: { file_ids: ['private-file'] } },
        model_parameters: {
          useResponsesApi: true,
          resendFiles: false,
          maxContextTokens: 64000,
          apiKey: 'private-key',
        },
        versions: [],
        governance: { status: 'draft' },
      });
      const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
      await require('../v1').getAgent(
        { params: { id: 'synthetic-agent' }, user: { id: 'synthetic-viewer' } },
        res,
        next,
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json.mock.calls[0][0]).not.toHaveProperty('instructions');
      expect(res.json.mock.calls[0][0]).toHaveProperty('dataClassification', 'protected_b');
      expect(res.json.mock.calls[0][0]).toHaveProperty('tools', ['execute_code', 'file_search']);
      expect(res.json.mock.calls[0][0]).not.toHaveProperty('tool_resources');
      expect(res.json.mock.calls[0][0].model_parameters).toEqual({
        useResponsesApi: true,
        resendFiles: false,
        maxContextTokens: 64000,
      });
    },
  );
});

describe('agent metadata translation safety errors', () => {
  test.each([
    ['en', 'guardrail_blocked', 422, 'Translation was stopped'],
    ['fr', 'guardrail_unavailable', 503, 'La traduction a été arrêtée'],
    ['en', 'guardrail_evaluation_failed', 502, 'Translation was stopped'],
  ])('returns a safe %s response for %s', async (language, code, status, message) => {
    translateAgentMetadata.mockRejectedValue(new GuardrailError(code));
    const req = {
      user: { id: 'synthetic-user', language },
      body: {
        direction: 'en_to_fr',
        dataClassification: 'unclassified',
        name_en: 'Synthetic helper',
        name_fr: '',
      },
    };
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    await translateMetadataHandler(req, res);
    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json).toHaveBeenCalledWith({
      code,
      error: expect.stringContaining(message),
      guardrail: expect.objectContaining({ errorId: expect.any(String) }),
    });
  });
});

describe('duplicateAgent', () => {
  let req, res;

  beforeEach(() => {
    req = {
      params: { id: 'agent_123' },
      user: { id: 'user_456' },
    };
    res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    jest.clearAllMocks();
  });

  it('should duplicate an agent successfully', async () => {
    const mockAgent = {
      id: 'agent_123',
      name: 'Test Agent',
      description: 'Test Description',
      instructions: 'Test Instructions',
      provider: 'openai',
      model: 'gpt-4',
      tools: ['file_search'],
      actions: [],
      author: 'user_789',
      versions: [{ name: 'Test Agent', version: 1 }],
      __v: 0,
    };

    const mockNewAgent = {
      id: 'agent_new_123',
      name: 'Test Agent (1/2/23, 12:34)',
      description: 'Test Description',
      instructions: 'Test Instructions',
      provider: 'openai',
      model: 'gpt-4',
      tools: ['file_search'],
      actions: [],
      author: 'user_456',
      versions: [
        {
          name: 'Test Agent (1/2/23, 12:34)',
          description: 'Test Description',
          instructions: 'Test Instructions',
          provider: 'openai',
          model: 'gpt-4',
          tools: ['file_search'],
          actions: [],
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    };

    getAgent.mockResolvedValue(mockAgent);
    getActions.mockResolvedValue([]);
    nanoid.mockReturnValue('new_123');
    createAgent.mockResolvedValue(mockNewAgent);

    await duplicateAgent(req, res);

    expect(getAgent).toHaveBeenCalledWith({ id: 'agent_123' });
    expect(getActions).toHaveBeenCalledWith({ agent_id: 'agent_123' }, true);
    expect(createAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        id: 'agent_new_123',
        author: 'user_456',
        name: expect.stringContaining('Test Agent ('),
        description: 'Test Description',
        instructions: 'Test Instructions',
        provider: 'openai',
        model: 'gpt-4',
        tools: ['file_search'],
        actions: [],
      }),
    );

    expect(createAgent).toHaveBeenCalledWith(
      expect.not.objectContaining({
        versions: expect.anything(),
        __v: expect.anything(),
      }),
    );

    expect(res.status).toHaveBeenCalledWith(201);
    expect(res.json).toHaveBeenCalledWith({
      agent: mockNewAgent,
      actions: [],
    });
  });

  it('should ensure duplicated agent has clean versions array without nested fields', async () => {
    const mockAgent = {
      id: 'agent_123',
      name: 'Test Agent',
      description: 'Test Description',
      versions: [
        {
          name: 'Test Agent',
          versions: [{ name: 'Nested' }],
          __v: 1,
        },
      ],
      __v: 2,
    };

    const mockNewAgent = {
      id: 'agent_new_123',
      name: 'Test Agent (1/2/23, 12:34)',
      description: 'Test Description',
      versions: [
        {
          name: 'Test Agent (1/2/23, 12:34)',
          description: 'Test Description',
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    };

    getAgent.mockResolvedValue(mockAgent);
    getActions.mockResolvedValue([]);
    nanoid.mockReturnValue('new_123');
    createAgent.mockResolvedValue(mockNewAgent);

    await duplicateAgent(req, res);

    expect(mockNewAgent.versions).toHaveLength(1);

    const firstVersion = mockNewAgent.versions[0];
    expect(firstVersion).not.toHaveProperty('versions');
    expect(firstVersion).not.toHaveProperty('__v');

    expect(mockNewAgent).not.toHaveProperty('__v');

    expect(res.status).toHaveBeenCalledWith(201);
  });

  it('should return 404 if agent not found', async () => {
    getAgent.mockResolvedValue(null);

    await duplicateAgent(req, res);

    expect(res.status).toHaveBeenCalledWith(404);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Agent not found',
      status: 'error',
    });
  });

  it('should convert `tool_resources.ocr` to `tool_resources.context`', async () => {
    const mockAgent = {
      id: 'agent_123',
      name: 'Test Agent',
      tool_resources: {
        ocr: { enabled: true, config: 'test' },
        other: { should: 'not be copied' },
      },
    };

    getAgent.mockResolvedValue(mockAgent);
    getActions.mockResolvedValue([]);
    nanoid.mockReturnValue('new_123');
    createAgent.mockResolvedValue({ id: 'agent_new_123' });

    await duplicateAgent(req, res);

    expect(createAgent).toHaveBeenCalledWith(
      expect.objectContaining({
        tool_resources: {
          context: { enabled: true, config: 'test' },
        },
      }),
    );
  });

  it('should handle errors gracefully', async () => {
    getAgent.mockRejectedValue(new Error('Database error'));

    await duplicateAgent(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({ error: 'Database error' });
  });
});
