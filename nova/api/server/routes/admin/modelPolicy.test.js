const express = require('express');
const request = require('supertest');

const mockRequireJwtAuth = jest.fn((req, _res, next) => {
  req.user = { id: 'admin-1', role: 'ADMIN' };
  next();
});
const mockCheckAdmin = jest.fn((_req, _res, next) => next());
const mockConfigMiddleware = jest.fn((req, _res, next) => {
  req.config = { config: { modelPolicy: {} } };
  next();
});
const mockGetCatalogue = jest.fn((_req, res) => res.status(200).json({ catalogue: true }));
const mockValidateDraft = jest.fn((_req, res) => res.status(200).json({ validation: true }));
const mockGetReviewerOptions = jest.fn((_req, res) => res.status(200).json({ options: true }));
const mockLifecycleHandlers = {
  getState: jest.fn((_req, res) => res.status(200).json({ draft: null, published: null })),
  saveDraft: jest.fn((_req, res) => res.status(200).json({ policy: { status: 'draft' } })),
  discardDraft: jest.fn((_req, res) => res.status(200).json({ discardedVersion: 1 })),
  publish: jest.fn((_req, res) => res.status(200).json({ policy: { status: 'published' } })),
  getHistory: jest.fn((_req, res) => res.status(200).json({ policies: [] })),
  rollback: jest.fn((_req, res) => res.status(200).json({ policy: { status: 'published' } })),
};
const mockCreateLifecycleHandlers = jest.fn(() => mockLifecycleHandlers);
const mockCachePublishedGlobalModelPolicy = jest.fn();

jest.mock('@librechat/api', () => ({
  createModelPolicyLifecycleHandlers: mockCreateLifecycleHandlers,
  getDeploymentModelCatalogue: mockGetCatalogue,
  validateDeploymentModelPolicyDraft: mockValidateDraft,
}));

jest.mock('~/db/models', () => ({ ModelPolicy: { modelName: 'ModelPolicy' } }));

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: mockRequireJwtAuth,
  checkAdmin: mockCheckAdmin,
}));

jest.mock('~/server/middleware/config/app', () => mockConfigMiddleware);
jest.mock('~/server/controllers/GuardrailReviewerOptionsController', () => ({
  getGuardrailReviewerOptions: mockGetReviewerOptions,
}));
jest.mock('~/server/services/ModelPolicyService', () => ({
  cachePublishedGlobalModelPolicy: mockCachePublishedGlobalModelPolicy,
}));

describe('admin model policy routes', () => {
  const createApp = () => {
    const router = require('./modelPolicy');
    const app = express();
    app.use(express.json());
    app.use('/api/admin/model-policy', router);
    return app;
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('authenticates and authorizes catalogue reads before loading resolved config', async () => {
    const response = await request(createApp())
      .get('/api/admin/model-policy/catalogue')
      .expect(200);

    expect(response.body).toEqual({ catalogue: true });
    expect(mockRequireJwtAuth).toHaveBeenCalledTimes(1);
    expect(mockCheckAdmin).toHaveBeenCalledTimes(1);
    expect(mockConfigMiddleware).toHaveBeenCalledTimes(1);
    expect(mockGetCatalogue).toHaveBeenCalledTimes(1);
    expect(mockCreateLifecycleHandlers).toHaveBeenCalledWith({
      mongoose: expect.any(Object),
      ModelPolicy: { modelName: 'ModelPolicy' },
      onPublishedPolicyChanged: mockCachePublishedGlobalModelPolicy,
    });
  });

  it('serves guardrail reviewer options only to authenticated admins with resolved config', async () => {
    const response = await request(createApp())
      .get('/api/admin/model-policy/guardrail-reviewer-options')
      .expect(200);

    expect(response.body).toEqual({ options: true });
    expect(mockRequireJwtAuth).toHaveBeenCalledTimes(1);
    expect(mockCheckAdmin).toHaveBeenCalledTimes(1);
    expect(mockConfigMiddleware).toHaveBeenCalledTimes(1);
    expect(mockGetReviewerOptions).toHaveBeenCalledTimes(1);
  });

  it('uses the same boundary for draft validation', async () => {
    const response = await request(createApp())
      .post('/api/admin/model-policy/validate')
      .send({ catalogueVersion: 'a'.repeat(64), assignments: {}, billing: [] })
      .expect(200);

    expect(response.body).toEqual({ validation: true });
    expect(mockRequireJwtAuth).toHaveBeenCalledTimes(1);
    expect(mockCheckAdmin).toHaveBeenCalledTimes(1);
    expect(mockValidateDraft).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['GET', '/state', 'getState'],
    ['PUT', '/draft', 'saveDraft'],
    ['DELETE', '/draft', 'discardDraft'],
    ['POST', '/publish', 'publish'],
    ['GET', '/history', 'getHistory'],
    ['POST', '/rollback', 'rollback'],
  ])('protects and routes %s %s through the lifecycle handler', async (method, path, handler) => {
    await request(createApp())
      [method.toLowerCase()](`/api/admin/model-policy${path}`)
      .send({})
      .expect(200);

    expect(mockRequireJwtAuth).toHaveBeenCalledTimes(1);
    expect(mockCheckAdmin).toHaveBeenCalledTimes(1);
    expect(mockConfigMiddleware).toHaveBeenCalledTimes(1);
    expect(mockLifecycleHandlers[handler]).toHaveBeenCalledTimes(1);
  });
});
