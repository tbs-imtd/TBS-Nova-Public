const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { ResourceType } = require('librechat-data-provider');

const mockRemoveAgentFromAllProjects = jest.fn();
const mockRemoveAllPermissions = jest.fn();
const mockRemoveAgentUsageByAgentIds = jest.fn();

jest.mock('./Project', () => ({
  removeAgentFromAllProjects: mockRemoveAgentFromAllProjects,
  removeAgentIdsFromProject: jest.fn(),
  addAgentIdsToProject: jest.fn(),
  getProjectByName: jest.fn(),
}));

jest.mock('~/server/services/PermissionService', () => ({
  getSoleOwnedResourceIds: jest.fn(),
  removeAllPermissions: mockRemoveAllPermissions,
}));

jest.mock('./AgentUsage', () => ({
  removeAgentUsageByAgentIds: mockRemoveAgentUsageByAgentIds,
}));

jest.mock('~/server/services/Config', () => ({
  getMCPServerTools: jest.fn(),
}));

jest.mock('./Action', () => ({
  getActions: jest.fn(),
}));

const { Agent, User } = require('~/db/models');
const { deleteAgent } = require('./Agent');

let mongoServer;

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await Promise.all([Agent.deleteMany({}), User.deleteMany({})]);
  mockRemoveAgentFromAllProjects.mockReset();
  mockRemoveAllPermissions.mockReset();
  mockRemoveAgentUsageByAgentIds.mockReset();
});

describe('deleteAgent strict cleanup', () => {
  it('runs every cleanup operation before reporting aggregate rollback failure', async () => {
    const author = new mongoose.Types.ObjectId().toString();
    const target = await Agent.create({
      id: 'agent_cleanup_target',
      author,
      name: 'Cleanup target',
      provider: 'openAI',
      model: 'gpt-4.1',
      tools: [],
    });
    const parent = await Agent.create({
      id: 'agent_cleanup_parent',
      author,
      name: 'Cleanup parent',
      provider: 'openAI',
      model: 'gpt-4.1',
      tools: [],
      edges: [
        {
          from: 'agent_cleanup_parent',
          to: target.id,
          edgeType: 'handoff',
        },
        {
          from: [target.id],
          to: 'agent_cleanup_parent',
          edgeType: 'direct',
        },
      ],
      agent_ids: [target.id],
      subagents: {
        enabled: true,
        allowSelf: false,
        agent_ids: [target.id],
      },
    });
    const userId = new mongoose.Types.ObjectId();
    await User.collection.insertOne({
      _id: userId,
      email: 'cleanup@example.test',
      username: 'cleanup-user',
      favorites: [{ agentId: target.id }],
    });

    const projectFailure = new Error('project cleanup failed');
    const permissionFailure = new Error('agent permission cleanup failed');
    mockRemoveAgentFromAllProjects.mockRejectedValue(projectFailure);
    mockRemoveAllPermissions.mockImplementation(({ resourceType }) =>
      resourceType === ResourceType.AGENT ? Promise.reject(permissionFailure) : Promise.resolve(),
    );
    mockRemoveAgentUsageByAgentIds.mockResolvedValue(undefined);

    let rollbackError;
    try {
      await deleteAgent({ id: target.id }, { throwOnCleanupError: true });
    } catch (error) {
      rollbackError = error;
    }

    expect(rollbackError).toBeInstanceOf(AggregateError);
    expect(rollbackError.errors).toEqual(
      expect.arrayContaining([projectFailure, permissionFailure]),
    );
    expect(mockRemoveAllPermissions).toHaveBeenCalledTimes(2);
    expect(mockRemoveAgentUsageByAgentIds).toHaveBeenCalledWith([target._id]);
    expect(await Agent.findOne({ id: target.id })).not.toBeNull();
    const cleanedParent = await Agent.findOne({ id: parent.id });
    expect(cleanedParent.edges).toEqual([]);
    expect(cleanedParent.agent_ids).toEqual([]);
    expect(cleanedParent.subagents.agent_ids).toEqual([]);
    expect((await User.findById(userId)).favorites).toEqual([]);

    mockRemoveAgentFromAllProjects.mockResolvedValue(undefined);
    mockRemoveAllPermissions.mockResolvedValue(undefined);

    await deleteAgent({ id: target.id }, { throwOnCleanupError: true });

    expect(await Agent.findOne({ id: target.id })).toBeNull();
  });
});
