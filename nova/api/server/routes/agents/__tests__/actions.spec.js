const express = require('express');
const request = require('supertest');

const mockIsActionDomainAllowed = jest.fn();
jest.mock('@librechat/api', () => ({
  generateCheckAccess: jest.fn(() => (_req, _res, next) => next()),
  isActionDomainAllowed: (...args) => mockIsActionDomainAllowed(...args),
  validateActionOAuthMetadata: jest.fn().mockResolvedValue(undefined),
}));

const mockGetAgent = jest.fn();
const mockUpdateAgent = jest.fn();
const mockGetListAgentsByAccess = jest.fn();
jest.mock('~/models/Agent', () => ({
  getAgent: (...args) => mockGetAgent(...args),
  updateAgent: (...args) => mockUpdateAgent(...args),
  getListAgentsByAccess: (...args) => mockGetListAgentsByAccess(...args),
}));

const mockUpdateAction = jest.fn();
const mockGetActions = jest.fn();
const mockDeleteAction = jest.fn();
jest.mock('~/models/Action', () => ({
  updateAction: (...args) => mockUpdateAction(...args),
  getActions: (...args) => mockGetActions(...args),
  deleteAction: (...args) => mockDeleteAction(...args),
}));

jest.mock('~/models', () => ({
  getRoleByName: jest.fn(),
  getAgent: (...args) => mockGetAgent(...args),
  updateAgent: (...args) => mockUpdateAgent(...args),
  getActions: (...args) => mockGetActions(...args),
  updateAction: (...args) => mockUpdateAction(...args),
  deleteAction: (...args) => mockDeleteAction(...args),
  getListAgentsByAccess: (...args) => mockGetListAgentsByAccess(...args),
}));

jest.mock('~/server/services/PermissionService', () => ({
  findAccessibleResources: jest.fn().mockResolvedValue([]),
}));

jest.mock('~/server/middleware', () => ({
  canAccessAgentResource: jest.fn(() => (_req, _res, next) => next()),
}));

jest.mock('~/models/Role', () => ({
  getRoleByName: jest.fn(),
}));

const mockEncryptMetadata = jest.fn();
const mockDomainParser = jest.fn();
jest.mock('~/server/services/ActionService', () => ({
  legacyDomainEncode: jest.fn((domain) => domain.replace(/[^a-z0-9]/gi, '_')),
  encryptMetadata: (...args) => mockEncryptMetadata(...args),
  domainParser: (...args) => mockDomainParser(...args),
}));

const mockGetClassificationPoliciesConfig = jest.fn();
const mockGetClassificationPolicy = jest.fn();
jest.mock('~/server/services/ProtectedBService', () => ({
  getClassificationPoliciesConfig: (...args) => mockGetClassificationPoliciesConfig(...args),
  getClassificationPolicy: (...args) => mockGetClassificationPolicy(...args),
}));

const router = require('../actions');

describe('agent actions route classification policy', () => {
  let app;

  beforeEach(() => {
    jest.clearAllMocks();
    app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { id: 'user_123', role: 'USER' };
      req.config = { actions: { allowedDomains: ['example.com'] } };
      next();
    });
    app.use('/', router);

    mockEncryptMetadata.mockImplementation(async (metadata) => metadata);
    mockDomainParser.mockResolvedValue('example_com');
    mockIsActionDomainAllowed.mockResolvedValue(true);
    mockGetActions.mockResolvedValue([]);
    mockGetAgent.mockResolvedValue({
      id: 'agent_123',
      author: 'user_123',
      dataClassification: 'unclassified',
      actions: [],
      tools: [],
    });
    mockGetClassificationPoliciesConfig.mockResolvedValue({
      policies: {
        protected_b: {
          enabled: true,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        unclassified: {
          enabled: true,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: null,
        },
      },
    });
    mockGetClassificationPolicy.mockImplementation((config, classification) => {
      return config?.policies?.[classification] ?? null;
    });
  });

  it('rejects action creation when the classification disallows actions', async () => {
    const response = await request(app)
      .post('/agent_123')
      .send({
        functions: [{ function: { name: 'get_weather' } }],
        metadata: { domain: 'https://example.com' },
      });

    expect(response.status).toBe(403);
    expect(response.body).toEqual({
      message: 'Actions are not permitted for Unclassified agents',
    });
    expect(mockUpdateAgent).not.toHaveBeenCalled();
    expect(mockUpdateAction).not.toHaveBeenCalled();
  });

  it('allows action creation when the classification permits actions', async () => {
    mockGetClassificationPoliciesConfig.mockResolvedValue({
      policies: {
        protected_b: {
          enabled: true,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        unclassified: {
          enabled: true,
          allowedModels: {},
          allowedTools: [],
          allowActions: true,
          defaultAgentId: null,
        },
      },
    });
    mockUpdateAgent.mockResolvedValue({ id: 'agent_123' });
    mockUpdateAction.mockResolvedValue({ metadata: {}, agent_id: 'agent_123' });

    const response = await request(app)
      .post('/agent_123')
      .send({
        functions: [{ function: { name: 'get_weather' } }],
        metadata: { domain: 'https://example.com' },
      });

    expect(response.status).toBe(200);
    expect(mockUpdateAgent).toHaveBeenCalled();
    expect(mockUpdateAction).toHaveBeenCalled();
  });
});
