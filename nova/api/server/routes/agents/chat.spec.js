const mockRouter = {
  use: jest.fn(),
  post: jest.fn(),
};
const mockEnforceClassification = jest.fn();
const mockBuildEndpointOption = jest.fn();
const mockEnforceResolvedModel = jest.fn();
const mockSynchronizeResolvedAgentId = jest.fn();
const mockCheckAgentResourceAccess = jest.fn();
const mockStartProcessingTiming = jest.fn();
const mockValidateGuardrailSkillRetry = jest.fn();
const mockApplyInteractionModeModelPolicy = jest.fn(async ({ req }) => req.config);
const mockEnforceInteractionModeReasoningPolicy = jest.fn();

jest.mock('express', () => ({
  Router: () => mockRouter,
}));

jest.mock('@librechat/api', () => ({
  generateCheckAccess: () => jest.fn(),
  skipAgentCheck: jest.fn(),
  startProcessingTiming: mockStartProcessingTiming,
  validateGuardrailSkillRetry: mockValidateGuardrailSkillRetry,
}));

jest.mock('~/server/middleware/guardrails', () => jest.fn());
jest.mock('~/server/middleware/enforceModelImageInput', () => jest.fn());

jest.mock('librechat-data-provider', () => ({
  PermissionTypes: { AGENTS: 'agents' },
  Permissions: { USE: 'use' },
  PermissionBits: { VIEW: 1 },
}));

jest.mock('~/server/middleware', () => ({
  moderateText: jest.fn(),
  sanitizeAgentChatRequestUnicode: jest.fn(),
  validateConvoAccess: jest.fn(),
  buildEndpointOption: mockBuildEndpointOption,
  canAccessAgentFromBody: () => mockCheckAgentResourceAccess,
}));

jest.mock('~/server/middleware/enforceProtectedB', () => {
  mockEnforceClassification.enforceResolvedClassificationModel = mockEnforceResolvedModel;
  mockEnforceClassification.synchronizeResolvedAgentId = mockSynchronizeResolvedAgentId;
  return mockEnforceClassification;
});

jest.mock('~/server/services/Endpoints/agents', () => ({
  initializeClient: jest.fn(),
}));

jest.mock('~/server/services/ModelPolicyService', () => ({
  applyInteractionModeModelPolicy: (...args) => mockApplyInteractionModeModelPolicy(...args),
  enforceInteractionModeReasoningPolicy: (...args) =>
    mockEnforceInteractionModeReasoningPolicy(...args),
}));

jest.mock('~/server/controllers/agents/request', () => jest.fn());
jest.mock('~/server/services/Endpoints/agents/title', () => jest.fn());
jest.mock('~/models', () => ({ getRoleByName: jest.fn() }));

const classificationMiddleware = require('~/server/middleware/enforceProtectedB');
const {
  enforceResolvedClassificationModel: resolvedModelMiddleware,
  synchronizeResolvedAgentId: resolvedAgentIdMiddleware,
} = classificationMiddleware;
const { buildEndpointOption: buildEndpointMiddleware } = require('~/server/middleware');

describe('agents chat classification middleware order', () => {
  it('sanitizes classification before building and validates the resolved model afterward', () => {
    require('./chat');
    const middleware = mockRouter.use.mock.calls.map(([handler]) => handler);
    const classificationIndex = middleware.indexOf(classificationMiddleware);
    const buildIndex = middleware.indexOf(buildEndpointMiddleware);
    const policyParameterIndex = middleware.findIndex(
      (handler, index) => index > buildIndex && handler !== resolvedAgentIdMiddleware,
    );
    const synchronizeIndex = middleware.indexOf(resolvedAgentIdMiddleware);
    const resourceAccessIndex = middleware.indexOf(mockCheckAgentResourceAccess);
    const resolvedModelIndex = middleware.indexOf(resolvedModelMiddleware);

    expect(classificationIndex).toBeGreaterThanOrEqual(0);
    expect(buildIndex).toBeGreaterThan(classificationIndex);
    expect(policyParameterIndex).toBeGreaterThan(buildIndex);
    expect(synchronizeIndex).toBeGreaterThan(policyParameterIndex);
    expect(resourceAccessIndex).toBeGreaterThan(synchronizeIndex);
    expect(resolvedModelIndex).toBeGreaterThan(resourceAccessIndex);
  });
});

describe('agents chat processing timing boundary', () => {
  it('starts timing after authorization and classification, immediately before guardrails', () => {
    let guardrailsMiddleware;
    jest.isolateModules(() => {
      require('./chat');
      guardrailsMiddleware = require('~/server/middleware/guardrails');
    });
    const middleware = mockRouter.use.mock.calls.map(([handler]) => handler);
    const timingIndex = middleware.indexOf(mockStartProcessingTiming);

    expect(timingIndex).toBeGreaterThan(middleware.indexOf(mockCheckAgentResourceAccess));
    expect(timingIndex).toBeGreaterThan(middleware.indexOf(resolvedModelMiddleware));
    expect(middleware.indexOf(guardrailsMiddleware)).toBe(timingIndex + 1);
  });
});

describe('agents chat model image input boundary', () => {
  it('checks image input for the resolved model before timing and guardrails', () => {
    let imageInputMiddleware;
    jest.isolateModules(() => {
      require('./chat');
      imageInputMiddleware = require('~/server/middleware/enforceModelImageInput');
    });
    const middleware = mockRouter.use.mock.calls.map(([handler]) => handler);
    const imageInputIndex = middleware.indexOf(imageInputMiddleware);

    expect(imageInputIndex).toBeGreaterThan(middleware.indexOf(resolvedModelMiddleware));
    expect(imageInputIndex).toBeLessThan(middleware.indexOf(mockStartProcessingTiming));
  });
});

describe('agents chat guardrail skill retry boundary', () => {
  it('validates a retry request before any screening or generation', () => {
    let guardrailsMiddleware;
    jest.isolateModules(() => {
      require('./chat');
      guardrailsMiddleware = require('~/server/middleware/guardrails');
    });
    const middleware = mockRouter.use.mock.calls.map(([handler]) => handler);
    const retryIndex = middleware.indexOf(mockValidateGuardrailSkillRetry);

    expect(retryIndex).toBeGreaterThanOrEqual(0);
    expect(retryIndex).toBeLessThan(middleware.indexOf(mockBuildEndpointOption));
    expect(retryIndex).toBeLessThan(middleware.indexOf(guardrailsMiddleware));
  });
});
