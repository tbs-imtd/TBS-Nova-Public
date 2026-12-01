const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { AccessRoleIds, PrincipalType, ResourceType } = require('librechat-data-provider');

jest.mock('~/server/services/GraphApiService', () => ({
  entraIdPrincipalFeatureEnabled: jest.fn().mockReturnValue(false),
  getUserOwnedEntraGroups: jest.fn().mockResolvedValue([]),
  getUserEntraGroups: jest.fn().mockResolvedValue([]),
  getEntraGroupDetailsBatch: jest.fn().mockResolvedValue([]),
  getGroupMembers: jest.fn().mockResolvedValue([]),
  getGroupOwners: jest.fn().mockResolvedValue([]),
}));

const {
  AgentGovernanceStatus,
  AgentVisibility,
  createAgent,
  deleteAgent,
  updateAgent,
} = require('~/models/Agent');
const { recordAgentUsage } = require('~/models/AgentUsage');
const { seedDefaultRoles } = require('~/models');
const { grantPermission } = require('~/server/services/PermissionService');
const {
  AgentClusterPersistenceError,
  persistAgentCluster,
} = require('./AgentBuilderClusterService');

const makeDraft = (draftKey) => ({
  draft_key: draftKey,
  name_en: `${draftKey} EN`,
  name_fr: `${draftKey} FR`,
  description_en: `${draftKey} description EN`,
  description_fr: `${draftKey} description FR`,
  instructions: `${draftKey} instructions`,
  conversation_starters: [`Start ${draftKey}`],
  dataClassification: 'unclassified',
  category: 'analysis',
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
  model_parameters: {
    max_output_tokens: null,
    max_tokens: null,
  },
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
});

const makeBundle = () => ({
  data_classification: 'unclassified',
  runtime_defaults: {
    provider: 'azureOpenAI',
    model: 'gpt-5.4',
  },
  root_draft_key: 'primary',
  drafts: [makeDraft('primary'), makeDraft('researcher')],
  relationships: [
    {
      from_draft_key: 'primary',
      to_kind: 'draft',
      to_ref: 'researcher',
      edge_type: 'handoff',
      description: 'Collect evidence',
    },
  ],
});

describe('persistAgentCluster database rollback', () => {
  let mongoServer;
  let Agent;
  let AgentUsage;
  let AclEntry;
  let Project;
  let User;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    const dbModels = require('~/db/models');
    Agent = dbModels.Agent;
    AgentUsage = dbModels.AgentUsage;
    AclEntry = dbModels.AclEntry;
    Project = dbModels.Project;
    User = dbModels.User;
    await seedDefaultRoles();
  }, 20000);

  afterAll(async () => {
    await mongoose.disconnect();
    if (mongoServer) {
      await mongoServer.stop();
    }
  });

  beforeEach(async () => {
    await Promise.all([
      Agent.deleteMany({}),
      AgentUsage.deleteMany({}),
      AclEntry.deleteMany({}),
      Project.deleteMany({}),
      User.deleteMany({}),
    ]);
  });

  it('removes drafts, owner ACLs, project references, favorites, and usage after phase-two failure', async () => {
    const user = await User.create({
      name: 'Cluster Owner',
      email: 'cluster-owner@example.gc.ca',
      provider: 'local',
      favorites: [],
    });
    const observer = await createAgent({
      id: 'agent_observer',
      name: 'Observer',
      author: user._id,
      provider: 'azureOpenAI',
      model: 'gpt-5.4',
      edges: [],
    });
    const project = await Project.create({
      name: 'Cluster rollback project',
      agentIds: [],
    });
    const generatedIds = {
      primary: 'agent_cluster_primary',
      researcher: 'agent_cluster_researcher',
    };
    const createdResourceIds = [];
    let phaseTwoSnapshot;
    let relationshipUpdateCount = 0;

    const createDraft = async (payload) => {
      const agent = await createAgent({
        ...payload,
        author: user._id,
        visibility: AgentVisibility.PRIVATE,
        governance: {
          status: AgentGovernanceStatus.DRAFT,
          isOfficial: false,
        },
      });
      await Promise.all([
        grantPermission({
          principalType: PrincipalType.USER,
          principalId: user._id,
          resourceType: ResourceType.AGENT,
          resourceId: agent._id,
          accessRoleId: AccessRoleIds.AGENT_OWNER,
          grantedBy: user._id,
        }),
        grantPermission({
          principalType: PrincipalType.USER,
          principalId: user._id,
          resourceType: ResourceType.REMOTE_AGENT,
          resourceId: agent._id,
          accessRoleId: AccessRoleIds.REMOTE_AGENT_OWNER,
          grantedBy: user._id,
        }),
      ]);
      await recordAgentUsage({
        userId: user._id,
        agentId: agent._id,
      });
      createdResourceIds.push(agent._id);
      return agent;
    };

    const updateRelationships = async (id, data) => {
      relationshipUpdateCount += 1;
      if (relationshipUpdateCount === 1) {
        return updateAgent({ id, author: user._id }, data, {
          updatingUserId: user._id,
        });
      }

      await Promise.all([
        Project.updateOne(
          { _id: project._id },
          { $addToSet: { agentIds: { $each: Object.values(generatedIds) } } },
        ),
        User.updateOne(
          { _id: user._id },
          {
            $set: {
              favorites: Object.values(generatedIds).map((agentId) => ({ agentId })),
            },
          },
        ),
        Agent.updateOne(
          { id: observer.id },
          {
            $set: {
              edges: Object.values(generatedIds).map((agentId) => ({
                from: observer.id,
                to: agentId,
                edgeType: 'handoff',
              })),
            },
          },
        ),
      ]);

      phaseTwoSnapshot = {
        agents: await Agent.countDocuments({ id: { $in: Object.values(generatedIds) } }),
        aclEntries: await AclEntry.countDocuments({
          resourceId: { $in: createdResourceIds },
        }),
        usageEntries: await AgentUsage.countDocuments({
          agent: { $in: createdResourceIds },
        }),
        projectAgentIds: (await Project.findById(project._id).lean()).agentIds,
        favoriteAgentIds: (await User.findById(user._id).lean()).favorites.map(
          ({ agentId }) => agentId,
        ),
      };
      throw new Error('relationship target disappeared during phase two');
    };

    let persistenceError;
    try {
      await persistAgentCluster({
        resolvedBundle: makeBundle(),
        createId: (draftKey) => generatedIds[draftKey],
        createDraft,
        updateRelationships,
        rollbackDraft: (agent) =>
          deleteAgent({ id: agent.id, author: user._id }, { throwOnCleanupError: true }),
      });
    } catch (error) {
      persistenceError = error;
    }

    expect(persistenceError).toBeInstanceOf(AgentClusterPersistenceError);
    expect(persistenceError).toMatchObject({
      code: 'cluster_create_failed',
      createdAgentIds: Object.values(generatedIds),
      rollbackFailures: [],
    });
    expect(persistenceError.cause).toEqual(
      new Error('relationship target disappeared during phase two'),
    );
    expect(phaseTwoSnapshot).toEqual({
      agents: 2,
      aclEntries: 4,
      usageEntries: 2,
      projectAgentIds: Object.values(generatedIds),
      favoriteAgentIds: Object.values(generatedIds),
    });

    expect(await Agent.countDocuments({ id: { $in: Object.values(generatedIds) } })).toBe(0);
    expect(
      await AclEntry.countDocuments({
        resourceId: { $in: createdResourceIds },
      }),
    ).toBe(0);
    expect(
      await AgentUsage.countDocuments({
        agent: { $in: createdResourceIds },
      }),
    ).toBe(0);
    expect((await Project.findById(project._id).lean()).agentIds).toEqual([]);
    expect((await User.findById(user._id).lean()).favorites).toEqual([]);
    expect((await Agent.findOne({ id: observer.id }).lean()).edges).toEqual([]);
  });
});
