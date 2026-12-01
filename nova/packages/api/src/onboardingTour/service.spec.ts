import { FileSources } from 'librechat-data-provider';

import type { TOnboardingTourConfig, TOnboardingTourRollout } from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';
import { createOnboardingTourService, OnboardingTourVersionConflictError } from './service';
import type { OnboardingTourServiceDependencies, StoredOnboardingTourReceipt } from './service';

const primaryRollout: TOnboardingTourRollout = {
  tourId: 'nova-primary',
  version: '2026-08-v1',
  autoStart: true,
  allowReplay: true,
};

const skillsRollout: TOnboardingTourRollout = {
  tourId: 'skills-library',
  version: '2026-08-v1',
  autoStart: true,
  allowReplay: true,
};

const enabledConfig: TOnboardingTourConfig = {
  enabled: true,
  tours: [primaryRollout, skillsRollout],
};

const createAppConfig = (onboardingTour: TOnboardingTourConfig): AppConfig => ({
  config: {},
  fileStrategy: FileSources.local,
  imageOutputType: 'png',
  interfaceConfig: { onboardingTour },
});

const createStoredReceipt = (
  overrides: Partial<StoredOnboardingTourReceipt> = {},
): StoredOnboardingTourReceipt => ({
  tourId: 'nova-primary',
  tourVersion: '2026-08-v1',
  outcome: 'completed',
  acknowledgedAt: new Date('2026-08-11T12:00:00.000Z'),
  completedAt: new Date('2026-08-11T12:00:00.000Z'),
  ...overrides,
});

const principal = {
  userId: 'user-1',
  role: 'user',
  tenantId: 'tenant-a',
};

function createDependencies(
  overrides: Partial<OnboardingTourServiceDependencies> = {},
): OnboardingTourServiceDependencies {
  return {
    getAppConfig: jest.fn(async () => createAppConfig(enabledConfig)),
    getOnboardingTourReceipts: jest.fn(async () => []),
    acknowledgeOnboardingTour: jest.fn(async () => createStoredReceipt()),
    ...overrides,
  };
}

describe('onboarding tour service', () => {
  it('fails closed without an enabled rollout', async () => {
    const deps = createDependencies({
      getAppConfig: jest.fn(async () => createAppConfig({ enabled: false })),
    });
    const service = createOnboardingTourService(deps);

    await expect(service.getState(principal)).resolves.toEqual({ tours: [] });
    expect(deps.getOnboardingTourReceipts).not.toHaveBeenCalled();
  });

  it('normalizes the legacy singular configuration into the plural response', async () => {
    const legacyConfig: TOnboardingTourConfig = { enabled: true, ...primaryRollout };
    const deps = createDependencies({
      getAppConfig: jest.fn(async () => createAppConfig(legacyConfig)),
    });
    const service = createOnboardingTourService(deps);

    await expect(service.getState(principal)).resolves.toEqual({
      tours: [{ config: primaryRollout, receipt: null, shouldAutoStart: true }],
    });
  });

  it('loads all current receipts in one batch and suppresses only acknowledged tours', async () => {
    const primaryReceipt = createStoredReceipt();
    const deps = createDependencies({
      getOnboardingTourReceipts: jest.fn(async () => [primaryReceipt]),
    });
    const service = createOnboardingTourService(deps);

    await expect(service.getState(principal)).resolves.toEqual({
      tours: [
        {
          config: primaryRollout,
          receipt: {
            tourId: 'nova-primary',
            version: '2026-08-v1',
            outcome: 'completed',
            acknowledgedAt: '2026-08-11T12:00:00.000Z',
            completedAt: '2026-08-11T12:00:00.000Z',
          },
          shouldAutoStart: false,
        },
        { config: skillsRollout, receipt: null, shouldAutoStart: true },
      ],
    });
    expect(deps.getAppConfig).toHaveBeenCalledWith({
      role: 'user',
      userId: 'user-1',
      tenantId: 'tenant-a',
    });
    expect(deps.getOnboardingTourReceipts).toHaveBeenCalledTimes(1);
    expect(deps.getOnboardingTourReceipts).toHaveBeenCalledWith({
      userId: 'user-1',
      rollouts: [
        { tourId: 'nova-primary', tourVersion: '2026-08-v1' },
        { tourId: 'skills-library', tourVersion: '2026-08-v1' },
      ],
    });
  });

  it('reports a later completion while preserving the first dismissal timestamp', async () => {
    const deps = createDependencies({
      getOnboardingTourReceipts: jest.fn(async () => [
        createStoredReceipt({
          outcome: 'dismissed',
          acknowledgedAt: new Date('2026-08-11T12:00:00.000Z'),
          completedAt: new Date('2026-08-12T13:30:00.000Z'),
        }),
      ]),
    });
    const service = createOnboardingTourService(deps);

    const state = await service.getState(principal);

    expect(state.tours[0].receipt).toEqual({
      tourId: 'nova-primary',
      version: '2026-08-v1',
      outcome: 'completed',
      acknowledgedAt: '2026-08-11T12:00:00.000Z',
      completedAt: '2026-08-12T13:30:00.000Z',
    });
  });

  it('rejects acknowledgement for a stale or fabricated rollout identity', async () => {
    const deps = createDependencies();
    const service = createOnboardingTourService(deps);

    await expect(
      service.acknowledge(principal, {
        tourId: 'nova-primary',
        version: '2026-09-v1',
        outcome: 'completed',
      }),
    ).rejects.toBeInstanceOf(OnboardingTourVersionConflictError);
    expect(deps.acknowledgeOnboardingTour).not.toHaveBeenCalled();
  });

  it('persists only the authenticated user and exact active rollout identity', async () => {
    const deps = createDependencies({
      acknowledgeOnboardingTour: jest.fn(async () =>
        createStoredReceipt({
          tourId: 'skills-library',
          outcome: 'dismissed',
          completedAt: undefined,
        }),
      ),
    });
    const service = createOnboardingTourService(deps);

    await expect(
      service.acknowledge(principal, {
        tourId: 'skills-library',
        version: '2026-08-v1',
        outcome: 'dismissed',
      }),
    ).resolves.toEqual({
      tourId: 'skills-library',
      version: '2026-08-v1',
      outcome: 'dismissed',
      acknowledgedAt: '2026-08-11T12:00:00.000Z',
    });
    expect(deps.acknowledgeOnboardingTour).toHaveBeenCalledWith({
      userId: 'user-1',
      tourId: 'skills-library',
      tourVersion: '2026-08-v1',
      outcome: 'dismissed',
    });
  });
});
