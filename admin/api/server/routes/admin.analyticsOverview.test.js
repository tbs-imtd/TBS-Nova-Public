const express = require('express');
const request = require('supertest');

const mockOrder = [];
let mockAuthStrategy = 'openidJwt';
let mockIsAdmin = true;
const mockCreateRouter = () => require('express').Router();

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => {
    mockOrder.push('requireJwtAuth');
    req.authStrategy = mockAuthStrategy;
    req.user = { id: 'admin-1' };
    next();
  },
  checkAdmin: (_req, res, next) => {
    mockOrder.push('checkAdmin');
    if (!mockIsAdmin) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    next();
  },
}));
jest.mock('~/server/services/AuditService', () => ({
  buildSafeChangedMetadata: jest.fn(),
  createResponseAuditMiddleware: () => (_req, _res, next) => {
    mockOrder.push('audit');
    next();
  },
}));
jest.mock('~/models', () => ({
  generateToken: jest.fn(async (_user, ttl) => {
    mockOrder.push(`generateToken:${ttl}`);
    return 'minted-application-token';
  }),
}));
jest.mock(
  '~/server/controllers/AdminController',
  () =>
    new Proxy(
      {},
      {
        get: (_target, property) => (req, res) => {
          mockOrder.push(String(property));
          res.status(200).json({
            novaProxyAuthorization: req.novaProxyAuthorization,
            ok: true,
          });
        },
      },
    ),
);
jest.mock('~/server/controllers/LearningController', () => ({
  getAdminLearningSummary: (_req, res) => res.status(200).json({ ok: true }),
}));
jest.mock('~/server/routes/admin/knowledgeBases', () => mockCreateRouter());
jest.mock('~/server/routes/admin/agents', () => {
  const router = mockCreateRouter();
  router.post('/bulk/model-migration', (req, res) => {
    mockOrder.push('bulkMigrateAgentModels');
    res.json({ novaProxyAuthorization: req.novaProxyAuthorization });
  });
  return router;
});
jest.mock('~/server/routes/admin/modelBilling', () => mockCreateRouter());
jest.mock('~/server/routes/admin/modelMetadata', () => mockCreateRouter());
jest.mock('~/server/routes/admin/modelPolicy', () => mockCreateRouter());
jest.mock('~/server/routes/admin/azureRetailPrices', () => mockCreateRouter());
jest.mock('~/server/routes/admin/finOpsPolicy', () => mockCreateRouter());
jest.mock('~/server/routes/admin/protectedB', () => {
  const router = mockCreateRouter();
  router.get('/', (req, res) => {
    mockOrder.push('getProtectedBSettings');
    res.json({ novaProxyAuthorization: req.novaProxyAuthorization });
  });
  return router;
});
jest.mock('~/server/routes/admin/notifications', () => mockCreateRouter());
jest.mock('~/server/routes/admin/retentionPolicy', () => mockCreateRouter());
jest.mock('~/server/routes/admin/usageLimitAdjustments', () => {
  const router = mockCreateRouter();
  router.get('/config', (req, res) => {
    mockOrder.push('getUsageLimitAdjustmentConfig');
    res.status(200).json({ novaProxyAuthorization: req.novaProxyAuthorization });
  });
  return router;
});
jest.mock('~/server/routes/admin/webServices', () => mockCreateRouter());

const adminRouter = require('./admin');
const { generateToken } = require('~/models');

const app = express();
app.use('/api/admin', adminRouter);
app.use((error, _req, res, _next) => res.status(500).json({ message: error.message }));

describe('admin analytics overview proxy authentication order', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockOrder.length = 0;
    mockAuthStrategy = 'openidJwt';
    mockIsAdmin = true;
  });

  it('authenticates and authorizes agent migration before preparing Nova identity', async () => {
    const response = await request(app).post('/api/admin/agents/bulk/model-migration').expect(200);
    expect(response.body.novaProxyAuthorization).toBe('Bearer minted-application-token');
    expect(mockOrder).toEqual([
      'requireJwtAuth',
      'checkAdmin',
      'audit',
      'generateToken:60000',
      'bulkMigrateAgentModels',
    ]);
    mockIsAdmin = false;
    mockOrder.length = 0;
    generateToken.mockClear();
    await request(app).post('/api/admin/agents/bulk/model-migration').expect(403);
    expect(generateToken).not.toHaveBeenCalled();
    expect(mockOrder).toEqual(['requireJwtAuth', 'checkAdmin']);
  });

  it('prepares security catalogue authentication after admin authorization', async () => {
    const response = await request(app).get('/api/admin/security/protected-b').expect(200);
    expect(mockOrder).toEqual([
      'requireJwtAuth',
      'checkAdmin',
      'audit',
      'generateToken:60000',
      'getProtectedBSettings',
    ]);
    expect(response.body.novaProxyAuthorization).toBe('Bearer minted-application-token');
  });

  it('does not prepare security catalogue authentication for non-admins', async () => {
    mockIsAdmin = false;
    await request(app).get('/api/admin/security/protected-b').expect(403);
    expect(generateToken).not.toHaveBeenCalled();
    expect(mockOrder).toEqual(['requireJwtAuth', 'checkAdmin']);
  });

  it('runs the overview controller after global auth, admin, and audit middleware', async () => {
    const response = await request(app)
      .get('/api/admin/analytics/overview')
      .set('authorization', 'Bearer original-identity-provider-token')
      .expect(200);

    expect(mockOrder).toEqual(['requireJwtAuth', 'checkAdmin', 'audit', 'getAnalyticsOverview']);
    expect(generateToken).not.toHaveBeenCalled();
    expect(response.body).not.toHaveProperty('novaProxyAuthorization');
    expect(JSON.stringify(response.body)).not.toContain('original-identity-provider-token');
  });

  it('does not mint Nova proxy authentication for unrelated analytics routes', async () => {
    await request(app).get('/api/admin/usage/summary').expect(200);

    expect(mockOrder).toEqual(['requireJwtAuth', 'checkAdmin', 'audit', 'getUsageSummary']);
    expect(generateToken).not.toHaveBeenCalled();
  });

  it('prepares Nova authentication only after protecting the usage-limit route', async () => {
    const response = await request(app)
      .get('/api/admin/usage/limits')
      .set('authorization', 'Bearer original-identity-provider-token')
      .expect(200);

    expect(mockOrder).toEqual([
      'requireJwtAuth',
      'checkAdmin',
      'audit',
      'generateToken:60000',
      'getUsageLimits',
    ]);
    expect(response.body.novaProxyAuthorization).toBe('Bearer minted-application-token');
    expect(JSON.stringify(response.body)).not.toContain('original-identity-provider-token');
  });

  it('mounts the usage-limit adjustment proxy after authentication and authorization', async () => {
    const response = await request(app)
      .get('/api/admin/usage-limit-adjustments/config')
      .set('authorization', 'Bearer original-identity-provider-token')
      .expect(200);

    expect(mockOrder).toEqual([
      'requireJwtAuth',
      'checkAdmin',
      'audit',
      'generateToken:60000',
      'getUsageLimitAdjustmentConfig',
    ]);
    expect(response.body.novaProxyAuthorization).toBe('Bearer minted-application-token');
    expect(JSON.stringify(response.body)).not.toContain('original-identity-provider-token');
  });

  it('passes application JWT requests through without minting a replacement', async () => {
    mockAuthStrategy = 'jwt';

    const response = await request(app)
      .get('/api/admin/analytics/overview')
      .set('authorization', 'Bearer application-token')
      .expect(200);

    expect(mockOrder).toEqual(['requireJwtAuth', 'checkAdmin', 'audit', 'getAnalyticsOverview']);
    expect(generateToken).not.toHaveBeenCalled();
    expect(response.body).not.toHaveProperty('novaProxyAuthorization');
  });

  it('does not mint a proxy token or execute the controller when admin authorization fails', async () => {
    mockIsAdmin = false;

    await request(app).get('/api/admin/analytics/overview').expect(403);

    expect(mockOrder).toEqual(['requireJwtAuth', 'checkAdmin']);
    expect(generateToken).not.toHaveBeenCalled();
  });
});
