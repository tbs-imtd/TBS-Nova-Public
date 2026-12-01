import {
  acknowledgeOnboardingTourRequestSchema,
  normalizeOnboardingTourConfig,
  onboardingTourConfigSchema,
  onboardingTourReceiptSchema,
  onboardingToursStateResponseSchema,
} from './onboarding-tour';

const rollout = {
  tourId: 'nova-primary',
  version: '2026-08-v1',
  autoStart: true,
  allowReplay: true,
};

describe('onboarding tour contracts', () => {
  it('fails closed when the rollout configuration is omitted', () => {
    expect(onboardingTourConfigSchema.parse(undefined)).toEqual({ enabled: false });
  });

  it('accepts and normalizes the legacy singular enabled configuration', () => {
    const parsed = onboardingTourConfigSchema.parse({ enabled: true, ...rollout });

    expect(normalizeOnboardingTourConfig(parsed)).toEqual({
      enabled: true,
      tours: [rollout],
    });
  });

  it('accepts and preserves a canonical bounded tour list', () => {
    const config = {
      enabled: true as const,
      tours: [
        rollout,
        {
          tourId: 'skills-library',
          version: '2026-08-v1',
          autoStart: false,
          allowReplay: true,
        },
      ],
    };
    const parsed = onboardingTourConfigSchema.parse(config);

    expect(normalizeOnboardingTourConfig(parsed)).toEqual(config);
  });

  it('rejects duplicate tour IDs in the canonical list', () => {
    expect(
      onboardingTourConfigSchema.safeParse({
        enabled: true,
        tours: [rollout, { ...rollout, version: '2026-09-v1' }],
      }).success,
    ).toBe(false);
  });

  it('rejects a canonical list larger than the bounded rollout limit', () => {
    const tours = Array.from({ length: 33 }, (_, index) => ({
      ...rollout,
      tourId: `tour-${index}`,
    }));

    expect(onboardingTourConfigSchema.safeParse({ enabled: true, tours }).success).toBe(false);
  });

  it.each([
    { enabled: true, tourId: 'nova-primary', version: '2026-08-v1', autoStart: true },
    {
      enabled: true,
      tourId: '../nova-primary',
      version: '2026-08-v1',
      autoStart: true,
      allowReplay: true,
    },
    {
      enabled: true,
      tourId: 'nova-primary',
      version: 'Version With Spaces',
      autoStart: true,
      allowReplay: true,
    },
    {
      enabled: true,
      tours: [],
    },
    {
      enabled: true,
      tours: [rollout],
      unexpected: true,
    },
  ])('rejects incomplete or unsafe rollout configuration', (config) => {
    expect(onboardingTourConfigSchema.safeParse(config).success).toBe(false);
  });

  it('parses a plural state response with upgraded completion metadata', () => {
    const response = {
      tours: [
        {
          config: rollout,
          receipt: {
            tourId: rollout.tourId,
            version: rollout.version,
            outcome: 'completed',
            acknowledgedAt: '2026-08-11T12:00:00.000Z',
            completedAt: '2026-08-12T12:00:00.000Z',
          },
          shouldAutoStart: false,
        },
      ],
    };

    expect(onboardingToursStateResponseSchema.parse(response)).toEqual(response);
    expect(onboardingTourReceiptSchema.parse(response.tours[0].receipt)).toEqual(
      response.tours[0].receipt,
    );
  });

  it('allows only terminal acknowledgement outcomes', () => {
    expect(
      acknowledgeOnboardingTourRequestSchema.safeParse({
        tourId: 'nova-primary',
        version: '2026-08-v1',
        outcome: 'completed',
      }).success,
    ).toBe(true);
    expect(
      acknowledgeOnboardingTourRequestSchema.safeParse({
        tourId: 'nova-primary',
        version: '2026-08-v1',
        outcome: 'started',
      }).success,
    ).toBe(false);
  });
});
