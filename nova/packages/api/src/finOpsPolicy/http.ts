import { logger } from '@librechat/data-schemas';
import {
  finOpsPolicyDiscardDraftRequestSchema,
  finOpsPolicyDraftSaveRequestSchema,
  finOpsPolicyPublishRequestSchema,
  finOpsPolicyRollbackRequestSchema,
  finOpsPolicyValidationRequestSchema,
} from 'librechat-data-provider';
import type { IFinOpsPolicy } from '@librechat/data-schemas';
import type { ModelPolicyAuthor } from 'librechat-data-provider';
import type { Response } from 'express';
import type { Model, Mongoose } from 'mongoose';
import type { ServerRequest } from '~/types/http';
import { FinOpsPolicyLifecycleError, createFinOpsPolicyLifecycleService } from './lifecycle';
import { validateFinOpsPolicySettings } from './validation';

const getPolicyAuthor = (req: ServerRequest): ModelPolicyAuthor | null => {
  if (!req.user?.id) {
    return null;
  }
  return {
    id: req.user.id,
    displayName: req.user.name?.trim() || req.user.username?.trim() || req.user.email,
  };
};

const sendLifecycleError = (res: Response, error: FinOpsPolicyLifecycleError) =>
  res.status(error.status).json({
    error: error.code,
    error_code: error.code,
    ...(error.details?.validation ? { validation: error.details.validation } : {}),
  });

export const validateFinOpsPolicyDraft = (req: ServerRequest, res: Response): Response => {
  const parsedRequest = finOpsPolicyValidationRequestSchema.safeParse(req.body);
  if (!parsedRequest.success) {
    return res.status(400).json({
      error: 'Invalid FinOps policy validation request',
      error_code: 'FINOPS_POLICY_VALIDATION_REQUEST_INVALID',
    });
  }

  return res.status(200).json({
    validation: validateFinOpsPolicySettings(parsedRequest.data.settings),
  });
};

interface FinOpsPolicyLifecycleHandlerDependencies {
  mongoose: Mongoose;
  FinOpsPolicy: Model<IFinOpsPolicy>;
  onPolicyChanged?: () => void;
}

export const createFinOpsPolicyLifecycleHandlers = (
  dependencies: FinOpsPolicyLifecycleHandlerDependencies,
) => {
  const service = createFinOpsPolicyLifecycleService(dependencies);

  const handleError = (res: Response, error: Error, operation: string) => {
    if (error instanceof FinOpsPolicyLifecycleError) {
      return sendLifecycleError(res, error);
    }

    logger.error(`[finOpsPolicy] Failed to ${operation}`, error);
    return res.status(500).json({
      error: `Failed to ${operation}`,
      error_code: 'FINOPS_POLICY_LIFECYCLE_FAILED',
    });
  };

  const getState = async (_req: ServerRequest, res: Response) => {
    try {
      return res.status(200).json(await service.getState());
    } catch (error) {
      return handleError(res, error as Error, 'load FinOps policy state');
    }
  };

  const saveDraft = async (req: ServerRequest, res: Response) => {
    const payload = finOpsPolicyDraftSaveRequestSchema.safeParse(req.body);
    if (!payload.success) {
      return res.status(400).json({
        error: 'Invalid FinOps policy draft request',
        error_code: 'FINOPS_POLICY_DRAFT_REQUEST_INVALID',
      });
    }
    const author = getPolicyAuthor(req);
    if (!author) {
      return res
        .status(401)
        .json({ error: 'Unauthorized', error_code: 'FINOPS_POLICY_UNAUTHORIZED' });
    }

    try {
      return res.status(200).json(await service.saveDraft(payload.data, author));
    } catch (error) {
      return handleError(res, error as Error, 'save FinOps policy draft');
    }
  };

  const publish = async (req: ServerRequest, res: Response) => {
    const payload = finOpsPolicyPublishRequestSchema.safeParse(req.body);
    if (!payload.success) {
      return res.status(400).json({
        error: 'Invalid FinOps policy publish request',
        error_code: 'FINOPS_POLICY_PUBLISH_REQUEST_INVALID',
      });
    }
    const author = getPolicyAuthor(req);
    if (!author) {
      return res
        .status(401)
        .json({ error: 'Unauthorized', error_code: 'FINOPS_POLICY_UNAUTHORIZED' });
    }

    try {
      return res.status(200).json(await service.publish(payload.data, author));
    } catch (error) {
      return handleError(res, error as Error, 'publish FinOps policy');
    }
  };

  const discardDraft = async (req: ServerRequest, res: Response) => {
    const payload = finOpsPolicyDiscardDraftRequestSchema.safeParse(req.body);
    if (!payload.success) {
      return res.status(400).json({
        error: 'Invalid FinOps policy discard request',
        error_code: 'FINOPS_POLICY_DISCARD_REQUEST_INVALID',
      });
    }
    if (!getPolicyAuthor(req)) {
      return res
        .status(401)
        .json({ error: 'Unauthorized', error_code: 'FINOPS_POLICY_UNAUTHORIZED' });
    }

    try {
      return res.status(200).json(await service.discardDraft(payload.data));
    } catch (error) {
      return handleError(res, error as Error, 'discard FinOps policy draft');
    }
  };

  const getHistory = async (_req: ServerRequest, res: Response) => {
    try {
      return res.status(200).json(await service.getHistory());
    } catch (error) {
      return handleError(res, error as Error, 'load FinOps policy history');
    }
  };

  const rollback = async (req: ServerRequest, res: Response) => {
    const payload = finOpsPolicyRollbackRequestSchema.safeParse(req.body);
    if (!payload.success) {
      return res.status(400).json({
        error: 'Invalid FinOps policy rollback request',
        error_code: 'FINOPS_POLICY_ROLLBACK_REQUEST_INVALID',
      });
    }
    const author = getPolicyAuthor(req);
    if (!author) {
      return res
        .status(401)
        .json({ error: 'Unauthorized', error_code: 'FINOPS_POLICY_UNAUTHORIZED' });
    }

    try {
      return res.status(200).json(await service.rollback(payload.data, author));
    } catch (error) {
      return handleError(res, error as Error, 'roll back FinOps policy');
    }
  };

  return { getState, saveDraft, discardDraft, publish, getHistory, rollback };
};
