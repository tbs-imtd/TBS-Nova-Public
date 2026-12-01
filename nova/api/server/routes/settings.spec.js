const express = require('express');
const request = require('supertest');

const mockTrackAuditEvent = jest.fn();
const mockGetOnboardingTourState = jest.fn((_req, res) => res.status(200).json({ tours: [] }));
const mockAcknowledgeOnboardingTour = jest.fn((req, res) =>
  res.status(200).json({ receipt: req.body }),
);

jest.mock('@librechat/api', () => ({
  createOnboardingTourHandlers: jest.fn(() => ({
    getState: mockGetOnboardingTourState,
    acknowledge: mockAcknowledgeOnboardingTour,
  })),
}));

jest.mock('@librechat/data-schemas', () => ({
  clientSettingsAuditRequestSchema: (() => {
    const { z } = require('zod');

    return z.object({
      settingKey: z.enum(['autoScroll']),
      oldValue: z.union([z.boolean(), z.number(), z.string(), z.null()]),
      newValue: z.union([z.boolean(), z.number(), z.string(), z.null()]),
      settingsView: z.string(),
      source: z.literal('client-local-storage'),
    });
  })(),
}));

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, _res, next) => {
    req.user = { id: 'user-1', role: 'user', provider: 'local' };
    next();
  },
}));

jest.mock('~/server/controllers/FavoritesController', () => ({
  getFavoritesController: jest.fn((_req, res) => res.status(200).json([])),
  updateFavoritesController: jest.fn((_req, res) => res.status(200).json([])),
}));

jest.mock('~/server/controllers/UserController', () => ({
  updateUserPreferencesController: jest.fn((_req, res) => res.status(204).send()),
}));

jest.mock('~/server/controllers/SkillStatesController', () => ({
  getSkillStatesController: jest.fn((_req, res) => res.status(200).json({ skills: [] })),
  updateSkillStatesController: jest.fn((_req, res) => res.status(204).send()),
}));

jest.mock('~/server/services/AuditService', () => ({
  trackAuditEvent: mockTrackAuditEvent,
}));

jest.mock('~/server/services/Config/app', () => ({
  getAppConfig: jest.fn(),
}));

jest.mock('~/models', () => ({
  getOnboardingTourReceipts: jest.fn(),
  acknowledgeOnboardingTour: jest.fn(),
}));

const settingsRouter = require('./settings');

describe('settings audit route', () => {
  let app;

  beforeEach(() => {
    jest.clearAllMocks();
    app = express();
    app.use(express.json());
    app.use('/', settingsRouter);
  });

  it('accepts valid settings audit payloads', async () => {
    const response = await request(app).post('/audit').send({
      settingKey: 'autoScroll',
      oldValue: false,
      newValue: true,
      settingsView: 'default',
      source: 'client-local-storage',
    });

    expect(response.status).toBe(204);
    expect(mockTrackAuditEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        user: expect.objectContaining({ id: 'user-1' }),
      }),
      expect.objectContaining({
        eventName: 'audit.user.settings_updated',
        category: 'settings',
        metadata: expect.objectContaining({
          settingKey: 'autoScroll',
          oldValue: false,
          newValue: true,
        }),
      }),
    );
  });

  it('rejects unknown setting keys', async () => {
    const response = await request(app).post('/audit').send({
      settingKey: 'unknownSetting',
      oldValue: false,
      newValue: true,
      settingsView: 'default',
      source: 'client-local-storage',
    });

    expect(response.status).toBe(400);
    expect(mockTrackAuditEvent).not.toHaveBeenCalled();
  });
});

describe('settings onboarding tour routes', () => {
  let app;

  beforeEach(() => {
    jest.clearAllMocks();
    app = express();
    app.use(express.json());
    app.use('/', settingsRouter);
  });

  it.each(['/onboarding-tours', '/onboarding-tour'])(
    'wires authenticated onboarding tour state requests at %s',
    async (path) => {
      const response = await request(app).get(path);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ tours: [] });
      expect(mockGetOnboardingTourState).toHaveBeenCalledWith(
        expect.objectContaining({ user: expect.objectContaining({ id: 'user-1' }) }),
        expect.anything(),
        expect.anything(),
      );
    },
  );

  it.each(['/onboarding-tours/receipt', '/onboarding-tour/receipt'])(
    'wires authenticated onboarding tour acknowledgements at %s',
    async (path) => {
      const payload = {
        tourId: 'nova-primary',
        version: '2026-08-v1',
        outcome: 'completed',
      };
      const response = await request(app).put(path).send(payload);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ receipt: payload });
      expect(mockAcknowledgeOnboardingTour).toHaveBeenCalledWith(
        expect.objectContaining({
          body: payload,
          user: expect.objectContaining({ id: 'user-1' }),
        }),
        expect.anything(),
        expect.anything(),
      );
    },
  );
});
