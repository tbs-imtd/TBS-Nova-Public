import { z } from 'zod';

const MAX_ONBOARDING_TOURS = 32;

const rolloutIdentifierSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/);

export const onboardingTourRolloutSchema = z
  .object({
    tourId: rolloutIdentifierSchema,
    version: rolloutIdentifierSchema,
    autoStart: z.boolean(),
    allowReplay: z.boolean(),
  })
  .strict();

const disabledOnboardingTourConfigSchema = z
  .object({
    enabled: z.literal(false),
  })
  .strict();

const legacyEnabledOnboardingTourConfigSchema = onboardingTourRolloutSchema.extend({
  enabled: z.literal(true),
});

const enabledOnboardingToursConfigSchema = z
  .object({
    enabled: z.literal(true),
    tours: z.array(onboardingTourRolloutSchema).min(1).max(MAX_ONBOARDING_TOURS),
  })
  .strict()
  .superRefine(({ tours }, context) => {
    const seenTourIds = new Set<string>();

    for (let index = 0; index < tours.length; index += 1) {
      const tour = tours[index];
      if (seenTourIds.has(tour.tourId)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Duplicate onboarding tour ID: ${tour.tourId}`,
          path: ['tours', index, 'tourId'],
        });
        continue;
      }

      seenTourIds.add(tour.tourId);
    }
  });

export const onboardingTourConfigSchema = z
  .union([
    disabledOnboardingTourConfigSchema,
    legacyEnabledOnboardingTourConfigSchema,
    enabledOnboardingToursConfigSchema,
  ])
  .default({ enabled: false });

export const normalizedOnboardingTourConfigSchema = z.union([
  disabledOnboardingTourConfigSchema,
  enabledOnboardingToursConfigSchema,
]);

export const ONBOARDING_TOUR_OUTCOMES = ['completed', 'dismissed'] as const;
export const onboardingTourOutcomeSchema = z.enum(ONBOARDING_TOUR_OUTCOMES);

export const onboardingTourReceiptSchema = z
  .object({
    tourId: rolloutIdentifierSchema,
    version: rolloutIdentifierSchema,
    outcome: onboardingTourOutcomeSchema,
    acknowledgedAt: z.string().datetime({ offset: true }),
    completedAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const onboardingTourStateSchema = z
  .object({
    config: onboardingTourRolloutSchema,
    receipt: onboardingTourReceiptSchema.nullable(),
    shouldAutoStart: z.boolean(),
  })
  .strict();

export const onboardingToursStateResponseSchema = z
  .object({
    tours: z.array(onboardingTourStateSchema),
  })
  .strict();

export const onboardingTourStateResponseSchema = onboardingToursStateResponseSchema;

export const acknowledgeOnboardingTourRequestSchema = z
  .object({
    tourId: rolloutIdentifierSchema,
    version: rolloutIdentifierSchema,
    outcome: onboardingTourOutcomeSchema,
  })
  .strict();

export const acknowledgeOnboardingTourResponseSchema = z
  .object({
    receipt: onboardingTourReceiptSchema,
  })
  .strict();

export type TOnboardingTourConfig = z.infer<typeof onboardingTourConfigSchema>;
export type TNormalizedOnboardingTourConfig = z.infer<typeof normalizedOnboardingTourConfigSchema>;
export type TOnboardingTourRollout = z.infer<typeof onboardingTourRolloutSchema>;
export type TOnboardingTourOutcome = z.infer<typeof onboardingTourOutcomeSchema>;
export type TOnboardingTourReceipt = z.infer<typeof onboardingTourReceiptSchema>;
export type TOnboardingTourState = z.infer<typeof onboardingTourStateSchema>;
export type TOnboardingToursStateResponse = z.infer<typeof onboardingToursStateResponseSchema>;
export type TOnboardingTourStateResponse = TOnboardingToursStateResponse;
export type TAcknowledgeOnboardingTourRequest = z.infer<
  typeof acknowledgeOnboardingTourRequestSchema
>;
export type TAcknowledgeOnboardingTourResponse = z.infer<
  typeof acknowledgeOnboardingTourResponseSchema
>;

export function normalizeOnboardingTourConfig(
  config: TOnboardingTourConfig,
): TNormalizedOnboardingTourConfig {
  if (!config.enabled || 'tours' in config) {
    return config;
  }

  const { enabled: _enabled, ...rollout } = config;
  return {
    enabled: true,
    tours: [rollout],
  };
}
