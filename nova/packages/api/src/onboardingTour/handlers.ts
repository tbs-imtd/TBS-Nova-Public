import { logger } from '@librechat/data-schemas';
import { acknowledgeOnboardingTourRequestSchema } from 'librechat-data-provider';
import type { Response } from 'express';
import type { ServerRequest } from '~/types/http';
import { createOnboardingTourService, OnboardingTourVersionConflictError } from './service';
import type { OnboardingTourPrincipal, OnboardingTourServiceDependencies } from './service';

function getPrincipal(req: ServerRequest): OnboardingTourPrincipal | null {
  if (!req.user?.id) {
    return null;
  }
  return {
    userId: req.user.id,
    role: req.user.role,
    tenantId: req.user.tenantId,
  };
}

const sendUnauthorized = (res: Response): Response =>
  res.status(401).json({
    error: 'Unauthorized',
    error_code: 'ONBOARDING_TOUR_UNAUTHORIZED',
  });

export function createOnboardingTourHandlers(deps: OnboardingTourServiceDependencies): {
  getState: (req: ServerRequest, res: Response) => Promise<Response>;
  acknowledge: (req: ServerRequest, res: Response) => Promise<Response>;
} {
  const service = createOnboardingTourService(deps);

  async function getState(req: ServerRequest, res: Response): Promise<Response> {
    const principal = getPrincipal(req);
    if (!principal) {
      return sendUnauthorized(res);
    }

    try {
      return res.status(200).json(await service.getState(principal));
    } catch (error) {
      logger.error('[onboardingTour] Failed to load onboarding tour state', error);
      return res.status(500).json({
        error: 'Failed to load onboarding tour state',
        error_code: 'ONBOARDING_TOUR_STATE_FAILED',
      });
    }
  }

  async function acknowledge(req: ServerRequest, res: Response): Promise<Response> {
    const principal = getPrincipal(req);
    if (!principal) {
      return sendUnauthorized(res);
    }

    const payload = acknowledgeOnboardingTourRequestSchema.safeParse(req.body);
    if (!payload.success) {
      return res.status(400).json({
        error: 'Invalid onboarding tour acknowledgement',
        error_code: 'ONBOARDING_TOUR_REQUEST_INVALID',
      });
    }

    try {
      const receipt = await service.acknowledge(principal, payload.data);
      return res.status(200).json({ receipt });
    } catch (error) {
      if (error instanceof OnboardingTourVersionConflictError) {
        return res.status(409).json({
          error: error.message,
          error_code: 'ONBOARDING_TOUR_VERSION_CONFLICT',
          config: error.currentConfig,
        });
      }

      logger.error('[onboardingTour] Failed to acknowledge onboarding tour', error);
      return res.status(500).json({
        error: 'Failed to acknowledge onboarding tour',
        error_code: 'ONBOARDING_TOUR_ACKNOWLEDGEMENT_FAILED',
      });
    }
  }

  return { getState, acknowledge };
}
