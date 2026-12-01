import { normalizeOnboardingTourConfig, onboardingTourConfigSchema } from 'librechat-data-provider';

import type {
  TAcknowledgeOnboardingTourRequest,
  TNormalizedOnboardingTourConfig,
  TOnboardingTourOutcome,
  TOnboardingTourReceipt,
  TOnboardingToursStateResponse,
} from 'librechat-data-provider';
import type { AppConfig } from '@librechat/data-schemas';
import type { Types } from 'mongoose';

export interface OnboardingTourPrincipal {
  userId: string;
  role?: string;
  tenantId?: string;
}

export interface StoredOnboardingTourReceipt {
  tourId: string;
  tourVersion: string;
  outcome: TOnboardingTourOutcome;
  acknowledgedAt: Date;
  completedAt?: Date;
}

export interface OnboardingTourServiceDependencies {
  getAppConfig: (options: {
    role?: string;
    userId?: string;
    tenantId?: string;
  }) => Promise<AppConfig>;
  getOnboardingTourReceipts: (params: {
    userId: string | Types.ObjectId;
    rollouts: Array<{
      tourId: string;
      tourVersion: string;
    }>;
  }) => Promise<StoredOnboardingTourReceipt[]>;
  acknowledgeOnboardingTour: (params: {
    userId: string | Types.ObjectId;
    tourId: string;
    tourVersion: string;
    outcome: TOnboardingTourOutcome;
  }) => Promise<StoredOnboardingTourReceipt>;
}

export class OnboardingTourVersionConflictError extends Error {
  constructor(public readonly currentConfig: TNormalizedOnboardingTourConfig) {
    super('Onboarding tour rollout does not match the active configuration');
    this.name = 'OnboardingTourVersionConflictError';
  }
}

const disabledConfig: TNormalizedOnboardingTourConfig = { enabled: false };

const rolloutKey = (tourId: string, version: string): string => `${tourId}\u0000${version}`;

function resolveOnboardingTourConfig(appConfig: AppConfig): TNormalizedOnboardingTourConfig {
  const parsed = onboardingTourConfigSchema.safeParse(appConfig.interfaceConfig?.onboardingTour);
  return parsed.success ? normalizeOnboardingTourConfig(parsed.data) : disabledConfig;
}

function toPublicReceipt(receipt: StoredOnboardingTourReceipt): TOnboardingTourReceipt {
  return {
    tourId: receipt.tourId,
    version: receipt.tourVersion,
    outcome: receipt.completedAt ? 'completed' : receipt.outcome,
    acknowledgedAt: receipt.acknowledgedAt.toISOString(),
    ...(receipt.completedAt ? { completedAt: receipt.completedAt.toISOString() } : {}),
  };
}

export function createOnboardingTourService(deps: OnboardingTourServiceDependencies): {
  getState: (principal: OnboardingTourPrincipal) => Promise<TOnboardingToursStateResponse>;
  acknowledge: (
    principal: OnboardingTourPrincipal,
    payload: TAcknowledgeOnboardingTourRequest,
  ) => Promise<TOnboardingTourReceipt>;
} {
  async function getCurrentConfig(
    principal: OnboardingTourPrincipal,
  ): Promise<TNormalizedOnboardingTourConfig> {
    const appConfig = await deps.getAppConfig({
      role: principal.role,
      userId: principal.userId,
      tenantId: principal.tenantId,
    });
    return resolveOnboardingTourConfig(appConfig);
  }

  async function getState(
    principal: OnboardingTourPrincipal,
  ): Promise<TOnboardingToursStateResponse> {
    const config = await getCurrentConfig(principal);
    if (!config.enabled) {
      return { tours: [] };
    }

    const receipts = await deps.getOnboardingTourReceipts({
      userId: principal.userId,
      rollouts: config.tours.map(({ tourId, version }) => ({
        tourId,
        tourVersion: version,
      })),
    });
    const receiptsByRollout = new Map(
      receipts.map((receipt) => [
        rolloutKey(receipt.tourId, receipt.tourVersion),
        toPublicReceipt(receipt),
      ]),
    );

    return {
      tours: config.tours.map((tourConfig) => {
        const receipt = receiptsByRollout.get(rolloutKey(tourConfig.tourId, tourConfig.version));
        return {
          config: tourConfig,
          receipt: receipt ?? null,
          shouldAutoStart: tourConfig.autoStart && receipt == null,
        };
      }),
    };
  }

  async function acknowledge(
    principal: OnboardingTourPrincipal,
    payload: TAcknowledgeOnboardingTourRequest,
  ): Promise<TOnboardingTourReceipt> {
    const config = await getCurrentConfig(principal);
    const rollout = config.enabled
      ? config.tours.find(
          (tourConfig) =>
            tourConfig.tourId === payload.tourId && tourConfig.version === payload.version,
        )
      : undefined;

    if (!rollout) {
      throw new OnboardingTourVersionConflictError(config);
    }

    const receipt = await deps.acknowledgeOnboardingTour({
      userId: principal.userId,
      tourId: rollout.tourId,
      tourVersion: rollout.version,
      outcome: payload.outcome,
    });
    return toPublicReceipt(receipt);
  }

  return { getState, acknowledge };
}
