import express from 'express';
import request from 'supertest';
import { FileSources } from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';
import type { ServerRequest } from '~/types/http';
import { createOnboardingTourHandlers } from './handlers';
import type { OnboardingTourServiceDependencies } from './service';

const enabledAppConfig: AppConfig = {
  config: {},
  fileStrategy: FileSources.local,
  imageOutputType: 'png',
  interfaceConfig: {
    onboardingTour: {
      enabled: true,
      tours: [
        {
          tourId: 'nova-primary',
          version: '2026-08-v1',
          autoStart: true,
          allowReplay: true,
        },
      ],
    },
  },
};

function createDependencies(): OnboardingTourServiceDependencies {
  return {
    getAppConfig: jest.fn(async () => enabledAppConfig),
    getOnboardingTourReceipts: jest.fn(async () => []),
    acknowledgeOnboardingTour: jest.fn(async ({ tourId, tourVersion, outcome }) => ({
      tourId,
      tourVersion,
      outcome,
      acknowledgedAt: new Date('2026-08-11T12:00:00.000Z'),
      ...(outcome === 'completed' ? { completedAt: new Date('2026-08-11T12:00:00.000Z') } : {}),
    })),
  };
}

function createApp(deps: OnboardingTourServiceDependencies, authenticated = true) {
  const handlers = createOnboardingTourHandlers(deps);
  const app = express();
  app.use(express.json());
  if (authenticated) {
    app.use((req, _res, next) => {
      (req as ServerRequest).user = {
        id: 'user-1',
        role: 'user',
        tenantId: 'tenant-a',
      } as ServerRequest['user'];
      next();
    });
  }
  app.get('/onboarding-tours', (req, res) => {
    void handlers.getState(req as ServerRequest, res);
  });
  app.put('/onboarding-tours/receipt', (req, res) => {
    void handlers.acknowledge(req as ServerRequest, res);
  });
  return app;
}

describe('onboarding tour handlers', () => {
  it('requires an authenticated principal', async () => {
    const response = await request(createApp(createDependencies(), false)).get('/onboarding-tours');

    expect(response.status).toBe(401);
    expect(response.body.error_code).toBe('ONBOARDING_TOUR_UNAUTHORIZED');
  });

  it('returns the configured tours in the plural state envelope', async () => {
    const response = await request(createApp(createDependencies())).get('/onboarding-tours');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      tours: [
        {
          config: {
            tourId: 'nova-primary',
            version: '2026-08-v1',
            autoStart: true,
            allowReplay: true,
          },
          receipt: null,
          shouldAutoStart: true,
        },
      ],
    });
  });

  it('rejects non-terminal or malformed acknowledgements', async () => {
    const deps = createDependencies();
    const response = await request(createApp(deps)).put('/onboarding-tours/receipt').send({
      tourId: 'nova-primary',
      version: '2026-08-v1',
      outcome: 'started',
    });

    expect(response.status).toBe(400);
    expect(response.body.error_code).toBe('ONBOARDING_TOUR_REQUEST_INVALID');
    expect(deps.acknowledgeOnboardingTour).not.toHaveBeenCalled();
  });

  it('returns a conflict when the displayed version is no longer active', async () => {
    const response = await request(createApp(createDependencies()))
      .put('/onboarding-tours/receipt')
      .send({
        tourId: 'nova-primary',
        version: '2026-09-v1',
        outcome: 'dismissed',
      });

    expect(response.status).toBe(409);
    expect(response.body.error_code).toBe('ONBOARDING_TOUR_VERSION_CONFLICT');
    expect(response.body.config).toEqual(enabledAppConfig.interfaceConfig?.onboardingTour);
  });

  it('returns the immutable acknowledgement receipt', async () => {
    const response = await request(createApp(createDependencies()))
      .put('/onboarding-tours/receipt')
      .send({
        tourId: 'nova-primary',
        version: '2026-08-v1',
        outcome: 'completed',
      });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      receipt: {
        tourId: 'nova-primary',
        version: '2026-08-v1',
        outcome: 'completed',
        acknowledgedAt: '2026-08-11T12:00:00.000Z',
        completedAt: '2026-08-11T12:00:00.000Z',
      },
    });
  });
});
