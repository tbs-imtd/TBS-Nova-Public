jest.mock('@librechat/agents', () => ({
  AnthropicClientOptions: jest.fn(),
  BashExecutionToolDefinition: {
    name: 'bash_tool',
    description: 'Run bash commands',
    parameters: { type: 'object' },
    responseFormat: 'content',
  },
  CalculatorToolDefinition: {
    name: 'calculator',
    description: 'Calculate values',
    parameters: { type: 'object' },
    responseFormat: 'content',
  },
  CODE_EXECUTION_TOOLS: ['bash_tool', 'read_file'],
  Constants: new Proxy({}, { get: (_target, prop) => String(prop) }),
  GraphEvents: new Proxy({}, { get: (_target, prop) => String(prop) }),
  Providers: {
    XAI: 'xai',
    DEEPSEEK: 'deepseek',
    MOONSHOT: 'moonshot',
    OPENROUTER: 'openrouter',
    VERTEXAI: 'vertexai',
    OPENAI: 'openAI',
  },
  ReadFileToolDefinition: {
    name: 'read_file',
    description: 'Read files',
    parameters: { type: 'object' },
    responseFormat: 'content',
  },
  Run: jest.fn(),
  SkillToolDefinition: {
    name: 'skill',
    description: 'Use skills',
    parameters: { type: 'object' },
    responseFormat: 'content',
  },
  WebSearchToolDefinition: {
    name: 'web_search',
    description: 'Search the web',
    parameters: { type: 'object' },
    responseFormat: 'content',
  },
  buildBashExecutionToolDescription: jest.fn(() => 'Run bash commands'),
  createBashProgrammaticToolCallingTool: jest.fn(() => ({ name: 'bash_tool' })),
  createContentAggregator: jest.fn(() => ({})),
  estimateAnthropicImageTokens: jest.fn(() => 0),
  formatSkillCatalog: jest.fn(() => ''),
}));

jest.mock('~/models', () => ({
  getRoleByName: jest.fn(),
}));

jest.mock('~/server/middleware/roles/capabilities', () => ({
  hasCapability: jest.fn(),
}));

jest.mock('~/server/services/PermissionService', () => ({
  getEffectivePermissionDetails: jest.fn(),
}));

const { ResourceType, PermissionTypes, Permissions } = require('librechat-data-provider');
const { hasCapability } = require('~/server/middleware/roles/capabilities');
const { checkShareAccess, checkSharePublicAccess } = require('./checkSharePublicAccess');
const { getRoleByName } = require('~/models');
const { getEffectivePermissionDetails } = require('~/server/services/PermissionService');

describe('checkSharePublicAccess middleware', () => {
  let mockReq;
  let mockRes;
  let mockNext;

  beforeEach(() => {
    jest.clearAllMocks();
    hasCapability.mockResolvedValue(false);
    mockReq = {
      user: { id: 'user123', role: 'USER' },
      params: { resourceType: ResourceType.AGENT },
      body: {},
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    mockNext = jest.fn();
    getEffectivePermissionDetails.mockResolvedValue({
      permissionBits: 0,
      explicitPermissionBits: 0,
      isAuthor: false,
    });
  });

  it('should call next() when public is not true', async () => {
    mockReq.body = { public: false };

    await checkSharePublicAccess(mockReq, mockRes, mockNext);

    expect(mockNext).toHaveBeenCalled();
    expect(mockRes.status).not.toHaveBeenCalled();
  });

  it('should call next() when public is undefined', async () => {
    mockReq.body = { updated: [] };

    await checkSharePublicAccess(mockReq, mockRes, mockNext);

    expect(mockNext).toHaveBeenCalled();
    expect(mockRes.status).not.toHaveBeenCalled();
  });

  it('should return 401 when user is not authenticated', async () => {
    mockReq.body = { public: true };
    mockReq.user = null;

    await checkSharePublicAccess(mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith({
      error: 'Unauthorized',
      message: 'Authentication required',
    });
    expect(mockNext).not.toHaveBeenCalled();
  });

  it('should return 403 when user role has no SHARE_PUBLIC permission for agents', async () => {
    mockReq.body = { public: true };
    mockReq.params = { resourceType: ResourceType.AGENT, resourceId: 'agent123' };
    getRoleByName.mockResolvedValue({
      permissions: {
        [PermissionTypes.AGENTS]: {
          [Permissions.SHARE]: true,
          [Permissions.SHARE_PUBLIC]: false,
        },
      },
    });

    await checkSharePublicAccess(mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(403);
    expect(mockRes.json).toHaveBeenCalledWith({
      error: 'Forbidden',
      message: `You do not have permission to share ${ResourceType.AGENT} resources publicly`,
    });
    expect(mockNext).not.toHaveBeenCalled();
  });

  it('should call next() when agent author has no SHARE_PUBLIC role permission', async () => {
    mockReq.body = { public: true };
    mockReq.params = { resourceType: ResourceType.AGENT, resourceId: 'agent123' };
    getEffectivePermissionDetails.mockResolvedValue({
      permissionBits: 15,
      explicitPermissionBits: 0,
      isAuthor: true,
    });

    await checkSharePublicAccess(mockReq, mockRes, mockNext);

    expect(mockNext).toHaveBeenCalled();
    expect(getRoleByName).not.toHaveBeenCalled();
  });

  it('should call next() when user has explicit resource SHARE permission', async () => {
    mockReq.body = { public: true };
    mockReq.params = { resourceType: ResourceType.AGENT, resourceId: 'agent123' };
    getEffectivePermissionDetails.mockResolvedValue({
      permissionBits: 9,
      explicitPermissionBits: 8,
      isAuthor: false,
    });

    await checkSharePublicAccess(mockReq, mockRes, mockNext);

    expect(mockNext).toHaveBeenCalled();
    expect(getRoleByName).not.toHaveBeenCalled();
  });

  it('should call next() when user has SHARE_PUBLIC permission for agents', async () => {
    mockReq.body = { public: true };
    mockReq.params = { resourceType: ResourceType.AGENT };
    getRoleByName.mockResolvedValue({
      permissions: {
        [PermissionTypes.AGENTS]: {
          [Permissions.SHARE]: true,
          [Permissions.SHARE_PUBLIC]: true,
        },
      },
    });

    await checkSharePublicAccess(mockReq, mockRes, mockNext);

    expect(mockNext).toHaveBeenCalled();
    expect(mockRes.status).not.toHaveBeenCalled();
  });

  it('should check prompts permission for promptgroup resource type', async () => {
    mockReq.body = { public: true };
    mockReq.params = { resourceType: ResourceType.PROMPTGROUP };
    getRoleByName.mockResolvedValue({
      permissions: {
        [PermissionTypes.PROMPTS]: {
          [Permissions.SHARE_PUBLIC]: true,
        },
      },
    });

    await checkSharePublicAccess(mockReq, mockRes, mockNext);

    expect(mockNext).toHaveBeenCalled();
  });

  it('should check mcp_servers permission for mcpserver resource type', async () => {
    mockReq.body = { public: true };
    mockReq.params = { resourceType: ResourceType.MCPSERVER };
    getRoleByName.mockResolvedValue({
      permissions: {
        [PermissionTypes.MCP_SERVERS]: {
          [Permissions.SHARE_PUBLIC]: true,
        },
      },
    });

    await checkSharePublicAccess(mockReq, mockRes, mockNext);

    expect(mockNext).toHaveBeenCalled();
  });

  it('should return 400 for unsupported resource type', async () => {
    mockReq.body = { public: true };
    mockReq.params = { resourceType: 'unsupported' };

    await checkSharePublicAccess(mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(400);
    expect(mockRes.json).toHaveBeenCalledWith({
      error: 'Bad Request',
      message: 'Unsupported resource type for public sharing: unsupported',
    });
  });

  it('should return 403 when role has no permissions object', async () => {
    mockReq.body = { public: true };
    getRoleByName.mockResolvedValue({ permissions: null });

    await checkSharePublicAccess(mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(403);
  });

  it('should return 500 on error', async () => {
    mockReq.body = { public: true };
    getRoleByName.mockRejectedValue(new Error('Database error'));

    await checkSharePublicAccess(mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(500);
    expect(mockRes.json).toHaveBeenCalledWith({
      error: 'Internal Server Error',
      message: 'Failed to check public sharing permissions',
    });
  });
});

describe('checkShareAccess middleware', () => {
  let mockReq;
  let mockRes;
  let mockNext;

  beforeEach(() => {
    jest.clearAllMocks();
    hasCapability.mockResolvedValue(false);
    mockReq = {
      user: { id: 'user123', role: 'USER' },
      params: { resourceType: ResourceType.SKILL },
      body: { updated: [] },
    };
    mockRes = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn(),
    };
    mockNext = jest.fn();
  });

  it('should return 403 when user role has no SHARE permission for skills', async () => {
    getRoleByName.mockResolvedValue({
      permissions: {
        [PermissionTypes.SKILLS]: {
          [Permissions.SHARE]: false,
          [Permissions.SHARE_PUBLIC]: false,
        },
      },
    });

    await checkShareAccess(mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(403);
    expect(mockRes.json).toHaveBeenCalledWith({
      error: 'Forbidden',
      message: `You do not have permission to share ${ResourceType.SKILL} resources`,
    });
    expect(mockNext).not.toHaveBeenCalled();
  });

  it('should call next() when user has resource management capability for skills', async () => {
    hasCapability.mockResolvedValue(true);

    await checkShareAccess(mockReq, mockRes, mockNext);

    expect(hasCapability).toHaveBeenCalledWith(mockReq.user, 'manage:skills');
    expect(getRoleByName).not.toHaveBeenCalled();
    expect(mockNext).toHaveBeenCalled();
    expect(mockRes.status).not.toHaveBeenCalled();
  });

  it('should call next() when user role has SHARE permission for skills', async () => {
    getRoleByName.mockResolvedValue({
      permissions: {
        [PermissionTypes.SKILLS]: {
          [Permissions.SHARE]: true,
          [Permissions.SHARE_PUBLIC]: false,
        },
      },
    });

    await checkShareAccess(mockReq, mockRes, mockNext);

    expect(hasCapability).toHaveBeenCalledWith(mockReq.user, 'manage:skills');
    expect(mockNext).toHaveBeenCalled();
    expect(mockRes.status).not.toHaveBeenCalled();
  });

  it('should return 401 when user is not authenticated', async () => {
    mockReq.user = null;

    await checkShareAccess(mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(401);
    expect(mockRes.json).toHaveBeenCalledWith({
      error: 'Unauthorized',
      message: 'Authentication required',
    });
    expect(mockNext).not.toHaveBeenCalled();
  });

  it('should return 400 for unsupported resource type', async () => {
    mockReq.params = { resourceType: 'unsupported' };

    await checkShareAccess(mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(400);
    expect(mockRes.json).toHaveBeenCalledWith({
      error: 'Bad Request',
      message: 'Unsupported resource type for sharing: unsupported',
    });
  });

  it('should return 403 when role has no permissions object', async () => {
    getRoleByName.mockResolvedValue({ permissions: null });

    await checkShareAccess(mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(403);
    expect(mockNext).not.toHaveBeenCalled();
  });

  it('should return 500 on error', async () => {
    getRoleByName.mockRejectedValue(new Error('Database error'));

    await checkShareAccess(mockReq, mockRes, mockNext);

    expect(mockRes.status).toHaveBeenCalledWith(500);
    expect(mockRes.json).toHaveBeenCalledWith({
      error: 'Internal Server Error',
      message: 'Failed to check sharing permissions',
    });
  });

  it('should reuse the role permission lookup for public sharing checks', async () => {
    mockReq.body = { updated: [], public: true };
    getRoleByName.mockResolvedValue({
      permissions: {
        [PermissionTypes.SKILLS]: {
          [Permissions.SHARE]: true,
          [Permissions.SHARE_PUBLIC]: true,
        },
      },
    });

    await checkShareAccess(mockReq, mockRes, mockNext);
    await checkSharePublicAccess(mockReq, mockRes, mockNext);

    expect(getRoleByName).toHaveBeenCalledTimes(1);
    expect(mockNext).toHaveBeenCalledTimes(2);
    expect(mockRes.status).not.toHaveBeenCalled();
  });
});
