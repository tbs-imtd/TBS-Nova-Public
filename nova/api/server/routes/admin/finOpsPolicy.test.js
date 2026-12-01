const express = require('express');
const request = require('supertest');

const mockRequireJwtAuth = jest.fn((req, _res, next) => {
  req.user = { id: 'admin-1', role: 'ADMIN', tenantId: 'tenant-a' };
  next();
});
const mockCheckAdmin = jest.fn((_req, _res, next) => next());
const mockLimitPressureHandler = jest.fn((_req, res) => res.status(200).json({ month: '2026-08' }));
const mockLimitPressureRosterHandler = jest.fn((_req, res) => res.status(200).json({ users: [] }));
const mockLimitPressureService = {
  getLimitPressure: jest.fn(),
  getLimitPressureRoster: jest.fn(),
};
const mockCreateLimitPressureHandler = jest.fn(() => mockLimitPressureHandler);
const mockCreateLimitPressureRosterHandler = jest.fn(() => mockLimitPressureRosterHandler);
const mockCreateLimitPressureService = jest.fn(() => mockLimitPressureService);
const mockLifecycleHandlers = {
  getState: jest.fn(),
  saveDraft: jest.fn(),
  discardDraft: jest.fn(),
  publish: jest.fn(),
  getHistory: jest.fn(),
  rollback: jest.fn(),
};
const mockCreateLifecycleHandlers = jest.fn(() => mockLifecycleHandlers);
const mockGetCurrentMonth = jest.fn(() => '2026-08');

jest.mock('@librechat/api', () => ({
  createFinOpsLimitPressureHandler: mockCreateLimitPressureHandler,
  createFinOpsLimitPressureRosterHandler: mockCreateLimitPressureRosterHandler,
  createFinOpsLimitPressureService: mockCreateLimitPressureService,
  createFinOpsPolicyLifecycleHandlers: mockCreateLifecycleHandlers,
  validateFinOpsPolicyDraft: jest.fn(),
}));

jest.mock('~/db/models', () => ({
  FinOpsPolicy: { modelName: 'FinOpsPolicy' },
  MonthlyUsage: { modelName: 'MonthlyUsage' },
  User: { modelName: 'User' },
}));
jest.mock('~/models/MonthlyUsage', () => ({
  getCurrentMonth: mockGetCurrentMonth,
  getQuotaForAccountType: (accountType) => (accountType === 'Pro' ? 500 : 100),
}));
jest.mock('~/models/currency', () => ({ CREDITS_PER_CAD: 1000 }));
jest.mock('~/server/middleware', () => ({
  requireJwtAuth: mockRequireJwtAuth,
  checkAdmin: mockCheckAdmin,
}));

describe('admin FinOps policy routes', () => {
  const createApp = () => {
    const router = require('./finOpsPolicy');
    const app = express();
    app.use('/api/admin/finops-policy', router);
    return app;
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('authenticates and authorizes the bounded limit pressure handler', async () => {
    const response = await request(createApp())
      .get('/api/admin/finops-policy/limit-pressure')
      .expect(200);

    expect(response.body).toEqual({ month: '2026-08' });
    expect(mockRequireJwtAuth).toHaveBeenCalledTimes(1);
    expect(mockCheckAdmin).toHaveBeenCalledTimes(1);
    expect(mockLimitPressureHandler).toHaveBeenCalledTimes(1);
    expect(mockCreateLimitPressureService).toHaveBeenCalledWith({
      FinOpsPolicy: { modelName: 'FinOpsPolicy' },
      MonthlyUsage: { modelName: 'MonthlyUsage' },
      User: { modelName: 'User' },
      creditsPerCad: 1000,
      legacyPlusQuotaCredits: 100,
      legacyProQuotaCredits: 500,
      getMonth: mockGetCurrentMonth,
    });
    expect(mockCreateLimitPressureHandler).toHaveBeenCalledWith(mockLimitPressureService);
    expect(mockCreateLimitPressureRosterHandler).toHaveBeenCalledWith(mockLimitPressureService);
  });

  it('protects the limit pressure roster with the same admin middleware', async () => {
    const response = await request(createApp())
      .get('/api/admin/finops-policy/limit-pressure/users?limit=25')
      .expect(200);

    expect(response.body).toEqual({ users: [] });
    expect(mockRequireJwtAuth).toHaveBeenCalledTimes(1);
    expect(mockCheckAdmin).toHaveBeenCalledTimes(1);
    expect(mockLimitPressureRosterHandler).toHaveBeenCalledTimes(1);
  });
});
