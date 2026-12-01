const mongoose = require('mongoose');

const mockLogger = { error: jest.fn(), warn: jest.fn(), info: jest.fn(), debug: jest.fn() };

jest.mock(
  '@librechat/data-schemas',
  () => ({
    logger: mockLogger,
  }),
  { virtual: true },
);

const { ResourceType, PrincipalType } = jest.requireActual('librechat-data-provider');

jest.mock('librechat-data-provider', () => ({
  ...jest.requireActual('librechat-data-provider'),
}));

jest.mock('@librechat/api', () => ({
  enrichRemoteAgentPrincipals: jest.fn(),
  backfillRemoteAgentPermissions: jest.fn(),
}));

const mockBulkUpdateResourcePermissions = jest.fn();
const mockSeedAgentUsageForUsers = jest.fn();
const mockRemoveAgentUsageForUsers = jest.fn();
const mockResolveUserIdsFromPrincipals = jest.fn();
const mockCreateNotifications = jest.fn();
const mockGetAgent = jest.fn();
const mockUpdateAgent = jest.fn();
const mockAclEntryFind = jest.fn();
const mockAclEntryAggregate = jest.fn();
const mockAclEntryCountDocuments = jest.fn();
const mockUserFind = jest.fn();
const mockGroupFind = jest.fn();

jest.mock('~/server/services/PermissionService', () => ({
  bulkUpdateResourcePermissions: (...args) => mockBulkUpdateResourcePermissions(...args),
  ensureGroupPrincipalExists: jest.fn(),
  getEffectivePermissionDetails: jest.fn(),
  ensurePrincipalExists: jest.fn(),
  getAvailableRoles: jest.fn(),
  findAccessibleResources: jest.fn(),
  getResourcePermissionsMap: jest.fn(),
}));

jest.mock('~/models/AgentUsage', () => ({
  seedAgentUsageForUsers: (...args) => mockSeedAgentUsageForUsers(...args),
  removeAgentUsageForUsers: (...args) => mockRemoveAgentUsageForUsers(...args),
  resolveUserIdsFromPrincipals: (...args) => mockResolveUserIdsFromPrincipals(...args),
}));

jest.mock('~/models/Notification', () => ({
  createNotifications: (...args) => mockCreateNotifications(...args),
}));

jest.mock('~/models', () => ({
  searchPrincipals: jest.fn(),
  sortPrincipalsByRelevance: jest.fn(),
  calculateRelevanceScore: jest.fn(),
}));

jest.mock('~/models/Agent', () => ({
  getAgent: (...args) => mockGetAgent(...args),
  updateAgent: (...args) => mockUpdateAgent(...args),
  AgentGovernanceStatus: {
    DRAFT: 'draft',
    IN_REVIEW: 'in_review',
    PUBLISHED: 'published',
    ARCHIVED: 'archived',
    DISABLED: 'disabled',
  },
  AgentVisibility: {
    PRIVATE: 'private',
    SHARED_ONLY: 'shared_only',
    MARKETPLACE: 'marketplace',
  },
}));

jest.mock('~/server/services/GraphApiService', () => ({
  entraIdPrincipalFeatureEnabled: jest.fn(() => false),
  searchEntraIdPrincipals: jest.fn(),
}));

const mockAgentFindOne = jest.fn();
const mockUserUpdateMany = jest.fn();

jest.mock('~/db/models', () => ({
  Agent: {
    findOne: (...args) => mockAgentFindOne(...args),
  },
  AclEntry: {
    find: (...args) => mockAclEntryFind(...args),
    aggregate: (...args) => mockAclEntryAggregate(...args),
    countDocuments: (...args) => mockAclEntryCountDocuments(...args),
  },
  AccessRole: {},
  Group: {
    find: (...args) => mockGroupFind(...args),
  },
  User: {
    updateMany: (...args) => mockUserUpdateMany(...args),
    find: (...args) => mockUserFind(...args),
  },
}));

const models = require('~/models');
const graphApiService = require('~/server/services/GraphApiService');

process.env.NOVA_ADMIN_URL = 'https://admin.example.test/';

const {
  searchPrincipals,
  getResourcePermissions,
  updateResourcePermissions,
} = require('../PermissionsController');

const createMockReq = (overrides = {}) => ({
  params: { resourceType: ResourceType.AGENT, resourceId: '507f1f77bcf86cd799439011' },
  body: { updated: [], removed: [], public: false },
  user: { id: 'user-1', role: 'USER' },
  headers: { authorization: '' },
  ...overrides,
});

const createMockRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

const flushPromises = () => new Promise((resolve) => setImmediate(resolve));
const createLeanQueryResult = (data) => ({
  select: jest.fn().mockReturnValue({
    lean: jest.fn().mockResolvedValue(data),
  }),
});

describe('PermissionsController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockResolveUserIdsFromPrincipals.mockResolvedValue([]);
    mockCreateNotifications.mockResolvedValue([]);
    mockAclEntryCountDocuments.mockResolvedValue(0);
    mockAclEntryAggregate.mockResolvedValue([]);
    mockGetAgent.mockResolvedValue({
      _id: new mongoose.Types.ObjectId().toString(),
      id: 'agent_abc123',
      name: 'Treasury Agent',
      governance: {
        status: 'draft',
      },
      visibility: 'private',
      governanceEvents: [],
    });
    mockUpdateAgent.mockResolvedValue({
      _id: new mongoose.Types.ObjectId().toString(),
      id: 'agent_abc123',
      governance: {
        status: 'in_review',
        pendingPublicShareRequest: {
          requestedBy: 'user-1',
          requestedAt: new Date(),
          accessRoleId: 'agent_viewer',
        },
      },
      visibility: 'private',
      governanceEvents: [],
    });
    mockAclEntryFind.mockReturnValue(createLeanQueryResult([]));
    mockUserFind.mockReturnValue(createLeanQueryResult([]));
    mockGroupFind.mockReturnValue(createLeanQueryResult([]));
    graphApiService.entraIdPrincipalFeatureEnabled.mockReturnValue(false);
    graphApiService.searchEntraIdPrincipals.mockResolvedValue([]);
    models.searchPrincipals.mockResolvedValue([]);
    models.calculateRelevanceScore.mockReturnValue(50);
    models.sortPrincipalsByRelevance.mockImplementation((results) =>
      [...results].sort((a, b) => (b._searchScore || 0) - (a._searchScore || 0)),
    );
  });

  describe('getResourcePermissions', () => {
    it('returns OpenID users with Entra source metadata when idOnTheSource is present', async () => {
      const resourceId = new mongoose.Types.ObjectId().toString();
      const userId = new mongoose.Types.ObjectId();
      mockAclEntryAggregate.mockResolvedValue([
        {
          principalType: PrincipalType.USER,
          accessRoleId: 'agent_editor',
          userInfo: {
            _id: userId,
            name: 'Entra User',
            email: 'entra.user@example.com',
            username: 'entra.user@example.com',
            avatar: 'avatar-url',
            idOnTheSource: 'entra-source-user-id',
          },
        },
      ]);

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId },
      });
      const res = createMockRes();

      await getResourcePermissions(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          principals: [
            expect.objectContaining({
              type: PrincipalType.USER,
              id: userId.toString(),
              source: 'entra',
              idOnTheSource: 'entra-source-user-id',
              accessRoleId: 'agent_editor',
            }),
          ],
        }),
      );
    });
  });

  describe('searchPrincipals', () => {
    it('searches Entra even when local results already meet the requested limit', async () => {
      const localResults = [
        {
          id: 'local-user-id',
          type: PrincipalType.USER,
          name: 'Alex Example',
          email: 'user-74b3a7f8@example.gc.ca',
          source: 'entra',
          idOnTheSource: 'local-source-id',
        },
      ];
      const entraResult = {
        id: null,
        type: PrincipalType.USER,
        name: 'Alex Example PC',
        email: 'user-ec9daea5@example.gc.ca',
        source: 'entra',
        idOnTheSource: 'entra-admin-source-id',
      };
      graphApiService.entraIdPrincipalFeatureEnabled.mockReturnValue(true);
      graphApiService.searchEntraIdPrincipals.mockResolvedValue([entraResult]);
      models.searchPrincipals.mockResolvedValue(localResults);
      models.calculateRelevanceScore.mockImplementation((principal) =>
        principal.email === entraResult.email ? 100 : 50,
      );

      const req = createMockReq({
        query: { q: 'user-ec9daea5@example.gc.ca', limit: '1', types: PrincipalType.USER },
        user: { provider: 'openid', openidId: 'openid-user-id', role: 'USER' },
        headers: { authorization: 'Bearer access-token' },
      });
      const res = createMockRes();

      await searchPrincipals(req, res);

      expect(graphApiService.searchEntraIdPrincipals).toHaveBeenCalledWith(
        'access-token',
        'openid-user-id',
        'user-ec9daea5@example.gc.ca',
        'users',
        1,
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          results: [expect.objectContaining({ email: entraResult.email })],
          sources: { local: 0, entra: 1 },
        }),
      );
    });

    it('does not search Entra for role-only searches', async () => {
      const roleResult = {
        id: 'ADMIN',
        type: PrincipalType.ROLE,
        name: 'ADMIN',
        source: 'local',
        idOnTheSource: 'ADMIN',
      };
      graphApiService.entraIdPrincipalFeatureEnabled.mockReturnValue(true);
      models.searchPrincipals.mockResolvedValue([roleResult]);
      models.calculateRelevanceScore.mockReturnValue(100);

      const req = createMockReq({
        query: { q: 'admin', limit: '1', types: PrincipalType.ROLE },
        user: { provider: 'openid', openidId: 'openid-user-id', role: 'USER' },
        headers: { authorization: 'Bearer access-token' },
      });
      const res = createMockRes();

      await searchPrincipals(req, res);

      expect(graphApiService.searchEntraIdPrincipals).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          results: [expect.objectContaining({ type: PrincipalType.ROLE })],
          sources: { local: 1, entra: 0 },
        }),
      );
    });
  });

  describe('updateResourcePermissions — favorites cleanup', () => {
    const agentObjectId = new mongoose.Types.ObjectId().toString();
    const revokedUserId = new mongoose.Types.ObjectId().toString();

    beforeEach(() => {
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [],
        updated: [],
        revoked: [{ type: PrincipalType.USER, id: revokedUserId, name: 'Revoked User' }],
        errors: [],
      });

      mockAgentFindOne.mockReturnValue({
        lean: () => Promise.resolve({ _id: agentObjectId, id: 'agent_abc123' }),
      });
      mockUserUpdateMany.mockResolvedValue({ modifiedCount: 1 });
    });

    it('removes agent from revoked users favorites on AGENT resource type', async () => {
      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [],
          removed: [{ type: PrincipalType.USER, id: revokedUserId }],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);
      await flushPromises();

      expect(res.status).toHaveBeenCalledWith(200);
      expect(mockAgentFindOne).toHaveBeenCalledWith({ _id: agentObjectId }, { id: 1 });
      expect(mockUserUpdateMany).toHaveBeenCalledWith(
        { _id: { $in: [revokedUserId] }, 'favorites.agentId': 'agent_abc123' },
        { $pull: { favorites: { agentId: 'agent_abc123' } } },
      );
      expect(mockResolveUserIdsFromPrincipals).toHaveBeenCalledWith([
        { type: PrincipalType.USER, id: revokedUserId, name: 'Revoked User' },
      ]);
    });

    it('removes agent from revoked users favorites on REMOTE_AGENT resource type', async () => {
      const req = createMockReq({
        params: { resourceType: ResourceType.REMOTE_AGENT, resourceId: agentObjectId },
        body: {
          updated: [],
          removed: [{ type: PrincipalType.USER, id: revokedUserId }],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);
      await flushPromises();

      expect(mockAgentFindOne).toHaveBeenCalledWith({ _id: agentObjectId }, { id: 1 });
      expect(mockUserUpdateMany).toHaveBeenCalled();
    });

    it('seeds sidebar usage for granted user and group principals', async () => {
      const grantedGroupId = new mongoose.Types.ObjectId().toString();
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [
          { type: PrincipalType.USER, id: revokedUserId },
          { type: PrincipalType.GROUP, id: grantedGroupId },
        ],
        updated: [],
        revoked: [],
        errors: [],
      });
      mockResolveUserIdsFromPrincipals.mockResolvedValue([revokedUserId, 'user-from-group']);

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [
            { type: PrincipalType.USER, id: revokedUserId },
            { type: PrincipalType.GROUP, id: grantedGroupId },
          ],
          removed: [],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);
      await flushPromises();

      expect(mockSeedAgentUsageForUsers).toHaveBeenCalledWith({
        userIds: [revokedUserId, 'user-from-group'],
        agentId: agentObjectId,
      });
    });

    it('removes sidebar usage for revoked group principals', async () => {
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [],
        updated: [],
        revoked: [{ type: PrincipalType.GROUP, id: 'group-1' }],
        errors: [],
      });
      mockResolveUserIdsFromPrincipals.mockResolvedValue(['user-a', 'user-b']);

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [],
          removed: [{ type: PrincipalType.GROUP, id: 'group-1' }],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);
      await flushPromises();

      expect(mockRemoveAgentUsageForUsers).toHaveBeenCalledWith({
        userIds: ['user-a', 'user-b'],
        agentId: agentObjectId,
      });
    });

    it('uses results.revoked (validated) not raw request payload', async () => {
      const validId = new mongoose.Types.ObjectId().toString();
      const invalidId = 'not-a-valid-id';

      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [],
        updated: [],
        revoked: [{ type: PrincipalType.USER, id: validId }],
        errors: [{ principal: { type: PrincipalType.USER, id: invalidId }, error: 'Invalid ID' }],
      });

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [],
          removed: [
            { type: PrincipalType.USER, id: validId },
            { type: PrincipalType.USER, id: invalidId },
          ],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);
      await flushPromises();

      expect(mockUserUpdateMany).toHaveBeenCalledWith(
        expect.objectContaining({ _id: { $in: [validId] } }),
        expect.any(Object),
      );
    });

    it('skips cleanup when no USER principals are revoked', async () => {
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [],
        updated: [],
        revoked: [{ type: PrincipalType.GROUP, id: 'group-1' }],
        errors: [],
      });

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [],
          removed: [{ type: PrincipalType.GROUP, id: 'group-1' }],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);
      await flushPromises();

      expect(mockAgentFindOne).not.toHaveBeenCalled();
      expect(mockUserUpdateMany).not.toHaveBeenCalled();
    });

    it('skips cleanup for non-agent resource types', async () => {
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [],
        updated: [],
        revoked: [{ type: PrincipalType.USER, id: revokedUserId }],
        errors: [],
      });

      const req = createMockReq({
        params: { resourceType: ResourceType.PROMPTGROUP, resourceId: agentObjectId },
        body: {
          updated: [],
          removed: [{ type: PrincipalType.USER, id: revokedUserId }],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);
      await flushPromises();

      expect(res.status).toHaveBeenCalledWith(200);
      expect(mockAgentFindOne).not.toHaveBeenCalled();
    });

    it('handles agent not found gracefully', async () => {
      mockAgentFindOne.mockReturnValue({
        lean: () => Promise.resolve(null),
      });

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [],
          removed: [{ type: PrincipalType.USER, id: revokedUserId }],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);
      await flushPromises();

      expect(mockAgentFindOne).toHaveBeenCalled();
      expect(mockUserUpdateMany).not.toHaveBeenCalled();
      expect(res.status).toHaveBeenCalledWith(200);
    });

    it('logs error when User.updateMany fails without blocking response', async () => {
      mockUserUpdateMany.mockRejectedValue(new Error('DB connection lost'));

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [],
          removed: [{ type: PrincipalType.USER, id: revokedUserId }],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);
      await flushPromises();

      expect(res.status).toHaveBeenCalledWith(200);
      expect(mockLogger.error).toHaveBeenCalledWith(
        '[removeRevokedAgentFromFavorites] Error cleaning up favorites',
        expect.any(Error),
      );
    });

    it('creates a targeted notification when a user is newly granted access to an agent', async () => {
      const agentObjectId = new mongoose.Types.ObjectId().toString();
      const recipientId = new mongoose.Types.ObjectId().toString();
      const recipientObjectId = new mongoose.Types.ObjectId(recipientId);

      mockResolveUserIdsFromPrincipals
        .mockResolvedValueOnce([recipientId])
        .mockResolvedValueOnce([recipientId]);
      mockUserFind.mockReturnValue(
        createLeanQueryResult([{ _id: recipientObjectId, idOnTheSource: null }]),
      );
      mockAclEntryFind.mockReturnValueOnce(createLeanQueryResult([])).mockReturnValueOnce(
        createLeanQueryResult([
          {
            principalType: PrincipalType.USER,
            principalId: recipientObjectId,
          },
        ]),
      );
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [{ type: PrincipalType.USER, id: recipientId }],
        updated: [],
        revoked: [],
        errors: [],
      });

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [{ type: PrincipalType.USER, id: recipientId, accessRoleId: 'agent_viewer' }],
          removed: [],
          public: false,
        },
        user: {
          id: new mongoose.Types.ObjectId().toString(),
          role: 'USER',
          name: 'Sharer User',
          email: 'sharer@example.com',
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);
      await flushPromises();

      expect(mockCreateNotifications).toHaveBeenCalledWith([
        expect.objectContaining({
          source: 'agent_share',
          delivery: 'recipient',
          recipientUserId: recipientId,
          resourceType: ResourceType.AGENT,
          actionPath: '/c/new?agent_id=agent_abc123',
          titleEn: 'Agent shared with you',
          bodyEn: expect.stringContaining('Sharer User shared the agent **Treasury Agent**'),
        }),
      ]);
    });

    it('does not notify when a user already had access before the update', async () => {
      const agentObjectId = new mongoose.Types.ObjectId().toString();
      const recipientId = new mongoose.Types.ObjectId().toString();
      const recipientObjectId = new mongoose.Types.ObjectId(recipientId);

      mockResolveUserIdsFromPrincipals
        .mockResolvedValueOnce([recipientId])
        .mockResolvedValueOnce([recipientId]);
      mockUserFind.mockReturnValue(
        createLeanQueryResult([{ _id: recipientObjectId, idOnTheSource: null }]),
      );
      mockAclEntryFind
        .mockReturnValueOnce(
          createLeanQueryResult([
            {
              principalType: PrincipalType.USER,
              principalId: recipientObjectId,
            },
          ]),
        )
        .mockReturnValueOnce(
          createLeanQueryResult([
            {
              principalType: PrincipalType.USER,
              principalId: recipientObjectId,
            },
          ]),
        );
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [{ type: PrincipalType.USER, id: recipientId }],
        updated: [],
        revoked: [],
        errors: [],
      });

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [{ type: PrincipalType.USER, id: recipientId, accessRoleId: 'agent_editor' }],
          removed: [],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);
      await flushPromises();

      expect(mockCreateNotifications).not.toHaveBeenCalled();
    });

    it('does not notify when a user already had role-based access before the update', async () => {
      const agentObjectId = new mongoose.Types.ObjectId().toString();
      const recipientId = new mongoose.Types.ObjectId().toString();
      const recipientObjectId = new mongoose.Types.ObjectId(recipientId);

      mockResolveUserIdsFromPrincipals
        .mockResolvedValueOnce([recipientId])
        .mockResolvedValueOnce([recipientId]);
      mockUserFind.mockReturnValue(
        createLeanQueryResult([{ _id: recipientObjectId, idOnTheSource: null, role: 'EDITOR' }]),
      );
      mockAclEntryFind
        .mockReturnValueOnce(
          createLeanQueryResult([
            {
              principalType: PrincipalType.ROLE,
              principalId: 'EDITOR',
            },
          ]),
        )
        .mockReturnValueOnce(
          createLeanQueryResult([
            {
              principalType: PrincipalType.ROLE,
              principalId: 'EDITOR',
            },
            {
              principalType: PrincipalType.USER,
              principalId: recipientObjectId,
            },
          ]),
        );
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [{ type: PrincipalType.USER, id: recipientId }],
        updated: [],
        revoked: [],
        errors: [],
      });

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [{ type: PrincipalType.USER, id: recipientId, accessRoleId: 'agent_editor' }],
          removed: [],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);
      await flushPromises();

      expect(mockCreateNotifications).not.toHaveBeenCalled();
    });

    it('creates one notification per current group member when a group is newly granted access', async () => {
      const agentObjectId = new mongoose.Types.ObjectId().toString();
      const groupId = new mongoose.Types.ObjectId().toString();
      const recipientA = new mongoose.Types.ObjectId();
      const recipientB = new mongoose.Types.ObjectId();
      const groupObjectId = new mongoose.Types.ObjectId(groupId);

      mockResolveUserIdsFromPrincipals
        .mockResolvedValueOnce([recipientA.toString(), recipientB.toString()])
        .mockResolvedValueOnce([recipientA.toString(), recipientB.toString()]);
      mockUserFind.mockReturnValue(
        createLeanQueryResult([
          { _id: recipientA, idOnTheSource: null },
          { _id: recipientB, idOnTheSource: null },
        ]),
      );
      mockGroupFind.mockReturnValue(
        createLeanQueryResult([
          {
            _id: groupObjectId,
            memberIds: [recipientA.toString(), recipientB.toString()],
          },
        ]),
      );
      mockAclEntryFind.mockReturnValueOnce(createLeanQueryResult([])).mockReturnValueOnce(
        createLeanQueryResult([
          {
            principalType: PrincipalType.GROUP,
            principalId: groupObjectId,
          },
        ]),
      );
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [{ type: PrincipalType.GROUP, id: groupId }],
        updated: [],
        revoked: [],
        errors: [],
      });

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [{ type: PrincipalType.GROUP, id: groupId, accessRoleId: 'agent_viewer' }],
          removed: [],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);
      await flushPromises();

      expect(mockCreateNotifications).toHaveBeenCalledWith([
        expect.objectContaining({ recipientUserId: recipientA.toString() }),
        expect.objectContaining({ recipientUserId: recipientB.toString() }),
      ]);
    });

    it('does not create recipient notifications for public sharing changes or revocations', async () => {
      const agentObjectId = new mongoose.Types.ObjectId().toString();
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [{ type: PrincipalType.PUBLIC, accessRoleId: 'agent_viewer' }],
        updated: [],
        revoked: [{ type: PrincipalType.USER, id: new mongoose.Types.ObjectId().toString() }],
        errors: [],
      });

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [],
          removed: [{ type: PrincipalType.USER, id: new mongoose.Types.ObjectId().toString() }],
          public: true,
          publicAccessRoleId: 'agent_viewer',
        },
        user: { id: 'admin-1', role: 'ADMIN' },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);
      await flushPromises();

      expect(mockCreateNotifications).not.toHaveBeenCalled();
    });

    it('creates a pending public share request instead of granting public ACL for unpublished agents', async () => {
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [],
        updated: [],
        revoked: [],
        errors: [],
      });
      mockGetAgent.mockResolvedValue({
        _id: agentObjectId,
        id: 'agent_abc123',
        governance: {
          status: 'draft',
        },
        visibility: 'private',
        governanceEvents: [],
      });

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [],
          removed: [],
          public: true,
          publicAccessRoleId: 'agent_viewer',
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);

      expect(mockUpdateAgent).toHaveBeenCalled();
      expect(mockBulkUpdateResourcePermissions).toHaveBeenCalledWith(
        expect.objectContaining({
          updatedPrincipals: [],
        }),
      );
      expect(res.status).toHaveBeenCalledWith(200);
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          results: expect.objectContaining({
            public: false,
            pendingPublicShareRequest: expect.objectContaining({
              requestedBy: 'user-1',
              accessRoleId: 'agent_viewer',
            }),
          }),
        }),
      );
    });

    it('creates a pending public share request for admins when the agent is unpublished', async () => {
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [],
        updated: [],
        revoked: [{ type: PrincipalType.PUBLIC }],
        errors: [],
      });
      mockGetAgent.mockResolvedValue({
        _id: agentObjectId,
        id: 'agent_abc123',
        governance: {
          status: 'draft',
        },
        visibility: 'private',
        governanceEvents: [],
      });

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        user: { id: 'admin-1', role: 'ADMIN' },
        body: {
          updated: [],
          removed: [],
          public: true,
          publicAccessRoleId: 'agent_viewer',
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);

      expect(mockUpdateAgent).toHaveBeenCalled();
      expect(mockBulkUpdateResourcePermissions).toHaveBeenCalledWith(
        expect.objectContaining({
          updatedPrincipals: [],
          revokedPrincipals: [
            {
              type: PrincipalType.PUBLIC,
              id: null,
            },
          ],
        }),
      );
      expect(res.json).toHaveBeenCalledWith(
        expect.objectContaining({
          results: expect.objectContaining({
            public: false,
            publicAccessRoleId: undefined,
            pendingPublicShareRequest: expect.objectContaining({
              requestedBy: 'admin-1',
              accessRoleId: 'agent_viewer',
            }),
          }),
        }),
      );
    });
  });

  describe('updateResourcePermissions — visibility sync', () => {
    const agentObjectId = new mongoose.Types.ObjectId().toString();
    const ownerObjectId = new mongoose.Types.ObjectId().toString();

    const mockUnsharedAgent = (visibility) => {
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [],
        updated: [],
        revoked: [],
        errors: [],
      });
      mockGetAgent.mockResolvedValue({
        _id: agentObjectId,
        id: 'agent_abc123',
        author: ownerObjectId,
        governance: { status: 'draft' },
        visibility,
        governanceEvents: [],
      });
    };

    it('promotes a private agent to shared_only when shared with a user', async () => {
      mockUnsharedAgent('private');
      mockAclEntryCountDocuments.mockResolvedValue(1);

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [{ type: PrincipalType.USER, id: 'user-2', accessRoleId: 'agent_viewer' }],
          removed: [],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);

      expect(mockAclEntryCountDocuments).toHaveBeenCalledWith(
        expect.objectContaining({
          resourceType: ResourceType.AGENT,
          principalType: { $in: [PrincipalType.USER, PrincipalType.GROUP] },
          principalId: { $ne: expect.anything() },
        }),
      );
      expect(mockUpdateAgent).toHaveBeenCalledWith(
        { id: 'agent_abc123' },
        { visibility: 'shared_only' },
        expect.objectContaining({ updatingUserId: 'user-1' }),
      );
    });

    it('reverts a shared_only agent to private when the last share is removed', async () => {
      mockUnsharedAgent('shared_only');
      mockAclEntryCountDocuments.mockResolvedValue(0);

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [],
          removed: [{ type: PrincipalType.USER, id: 'user-2' }],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);

      expect(mockUpdateAgent).toHaveBeenCalledWith(
        { id: 'agent_abc123' },
        { visibility: 'private' },
        expect.objectContaining({ updatingUserId: 'user-1' }),
      );
    });

    it('leaves marketplace agents untouched regardless of share state', async () => {
      mockUnsharedAgent('marketplace');
      mockAclEntryCountDocuments.mockResolvedValue(0);

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: {
          updated: [{ type: PrincipalType.USER, id: 'user-2', accessRoleId: 'agent_viewer' }],
          removed: [],
          public: false,
        },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);

      expect(mockAclEntryCountDocuments).not.toHaveBeenCalled();
      expect(mockUpdateAgent).not.toHaveBeenCalled();
    });

    it('does not rewrite visibility when it already matches the share state', async () => {
      mockUnsharedAgent('private');
      mockAclEntryCountDocuments.mockResolvedValue(0);

      const req = createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: { updated: [], removed: [], public: false },
      });
      const res = createMockRes();

      await updateResourcePermissions(req, res);

      expect(mockUpdateAgent).not.toHaveBeenCalled();
    });
  });

  describe('updateResourcePermissions — admin review notifications', () => {
    const agentObjectId = new mongoose.Types.ObjectId().toString();
    const adminA = new mongoose.Types.ObjectId();
    const adminB = new mongoose.Types.ObjectId();

    const requestPublicShare = () =>
      createMockReq({
        params: { resourceType: ResourceType.AGENT, resourceId: agentObjectId },
        body: { updated: [], removed: [], public: true, publicAccessRoleId: 'agent_viewer' },
      });

    it('notifies all admins when a user newly submits an agent for review', async () => {
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [],
        updated: [],
        revoked: [],
        errors: [],
      });
      mockGetAgent.mockResolvedValue({
        _id: agentObjectId,
        id: 'agent_abc123',
        name: 'Treasury Agent',
        name_en: 'Treasury Agent',
        name_fr: 'Agent du Trésor',
        governance: { status: 'draft' },
        visibility: 'private',
        governanceEvents: [],
      });
      mockUserFind.mockReturnValue(createLeanQueryResult([{ _id: adminA }, { _id: adminB }]));

      const res = createMockRes();
      await updateResourcePermissions(requestPublicShare(), res);
      await flushPromises();

      expect(mockCreateNotifications).toHaveBeenCalledTimes(1);
      const [payloads] = mockCreateNotifications.mock.calls[0];
      expect(payloads).toHaveLength(2);
      expect(payloads[0]).toMatchObject({
        source: 'agent_share',
        delivery: 'recipient',
        titleEn: 'Agent awaiting marketplace review',
        titleFr: 'Agent en attente de révision',
        actionPath: 'https://admin.example.test/d/admin/agents',
      });
      expect(payloads.map((p) => p.recipientUserId.toString())).toEqual([
        adminA.toString(),
        adminB.toString(),
      ]);
    });

    it('does not notify admins when a public share request already existed', async () => {
      mockBulkUpdateResourcePermissions.mockResolvedValue({
        granted: [],
        updated: [],
        revoked: [],
        errors: [],
      });
      mockGetAgent.mockResolvedValue({
        _id: agentObjectId,
        id: 'agent_abc123',
        name: 'Treasury Agent',
        governance: {
          status: 'in_review',
          pendingPublicShareRequest: {
            requestedBy: 'user-1',
            requestedAt: new Date('2026-01-01T00:00:00.000Z'),
            accessRoleId: 'agent_viewer',
          },
        },
        visibility: 'private',
        governanceEvents: [],
      });
      mockUserFind.mockReturnValue(createLeanQueryResult([{ _id: adminA }]));

      const res = createMockRes();
      await updateResourcePermissions(requestPublicShare(), res);
      await flushPromises();

      expect(mockCreateNotifications).not.toHaveBeenCalled();
    });
  });
});
