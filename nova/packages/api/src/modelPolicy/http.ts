import { logger } from '@librechat/data-schemas';
import {
  modelPolicyDraftSaveRequestSchema,
  modelPolicyDiscardDraftRequestSchema,
  modelPolicyPublishRequestSchema,
  modelPolicyRollbackRequestSchema,
  modelPolicyValidationRequestSchema,
} from 'librechat-data-provider';
import type { IModelPolicy } from '@librechat/data-schemas';
import type { ModelPolicyAuthor, ModelPolicyPublished } from 'librechat-data-provider';
import type { Response } from 'express';
import type { Model, Mongoose } from 'mongoose';
import type { ServerRequest } from '~/types/http';
import { createModelPolicyLifecycleService, ModelPolicyLifecycleError } from './lifecycle';
import { validateModelPolicyDraft } from './resolve';
import {
  buildDeploymentModelCatalogue,
  InvalidDeploymentModelPolicyConfigError,
} from './catalogue';

const sendConfigUnavailable = (res: Response, error: InvalidDeploymentModelPolicyConfigError) =>
  res.status(503).json({
    error: 'Deployment model policy configuration is unavailable',
    error_code:
      error.reason === 'missing' ? 'MODEL_POLICY_CONFIG_MISSING' : 'MODEL_POLICY_CONFIG_INVALID',
  });

const getPolicyAuthor = (req: ServerRequest): ModelPolicyAuthor | null => {
  if (!req.user?.id) {
    return null;
  }
  return {
    id: req.user.id,
    displayName: req.user.name?.trim() || req.user.username?.trim() || req.user.email,
  };
};

const sendLifecycleError = (res: Response, error: ModelPolicyLifecycleError) =>
  res.status(error.status).json({
    error: error.code,
    error_code: error.code,
    ...(error.details?.validation ? { validation: error.details.validation } : {}),
  });

export const getDeploymentModelCatalogue = (req: ServerRequest, res: Response): Response => {
  if (!req.config) {
    return sendConfigUnavailable(res, new InvalidDeploymentModelPolicyConfigError('missing'));
  }

  try {
    return res.status(200).json(buildDeploymentModelCatalogue(req.config));
  } catch (error) {
    if (error instanceof InvalidDeploymentModelPolicyConfigError) {
      return sendConfigUnavailable(res, error);
    }

    logger.error('[modelPolicy] Failed to build deployment model catalogue', error);
    return res.status(500).json({
      error: 'Failed to build deployment model catalogue',
      error_code: 'MODEL_CATALOGUE_BUILD_FAILED',
    });
  }
};

export const validateDeploymentModelPolicyDraft = (req: ServerRequest, res: Response): Response => {
  const parsedRequest = modelPolicyValidationRequestSchema.safeParse(req.body);
  if (!parsedRequest.success) {
    return res.status(400).json({
      error: 'Invalid model policy validation request',
      error_code: 'MODEL_POLICY_VALIDATION_REQUEST_INVALID',
    });
  }

  if (!req.config) {
    return sendConfigUnavailable(res, new InvalidDeploymentModelPolicyConfigError('missing'));
  }

  try {
    const { catalogue } = buildDeploymentModelCatalogue(req.config);
    return res.status(200).json({
      validation: validateModelPolicyDraft(catalogue, parsedRequest.data),
    });
  } catch (error) {
    if (error instanceof InvalidDeploymentModelPolicyConfigError) {
      return sendConfigUnavailable(res, error);
    }

    logger.error('[modelPolicy] Failed to validate deployment model policy draft', error);
    return res.status(500).json({
      error: 'Failed to validate model policy draft',
      error_code: 'MODEL_POLICY_VALIDATION_FAILED',
    });
  }
};

interface ModelPolicyLifecycleHandlerDependencies {
  mongoose: Mongoose;
  ModelPolicy: Model<IModelPolicy>;
  onPublishedPolicyChanged?: (policy: ModelPolicyPublished) => Promise<void>;
}

export const createModelPolicyLifecycleHandlers = (
  dependencies: ModelPolicyLifecycleHandlerDependencies,
) => {
  const service = createModelPolicyLifecycleService(dependencies);

  const notifyPublishedPolicyChanged = async (policy: ModelPolicyPublished): Promise<void> => {
    if (!dependencies.onPublishedPolicyChanged) {
      return;
    }

    try {
      await dependencies.onPublishedPolicyChanged(policy);
    } catch (error) {
      logger.error('[modelPolicy] Failed to refresh the published policy cache', {
        error,
        policyVersion: policy.version,
      });
    }
  };

  const handleError = (res: Response, error: Error, operation: string) => {
    if (error instanceof ModelPolicyLifecycleError) {
      return sendLifecycleError(res, error);
    }
    if (error instanceof InvalidDeploymentModelPolicyConfigError) {
      return sendConfigUnavailable(res, error);
    }

    logger.error(`[modelPolicy] Failed to ${operation}`, error);
    return res.status(500).json({
      error: `Failed to ${operation}`,
      error_code: 'MODEL_POLICY_LIFECYCLE_FAILED',
    });
  };

  const getState = async (_req: ServerRequest, res: Response) => {
    try {
      return res.status(200).json(await service.getState());
    } catch (error) {
      return handleError(res, error as Error, 'load model policy state');
    }
  };

  const saveDraft = async (req: ServerRequest, res: Response) => {
    const payload = modelPolicyDraftSaveRequestSchema.safeParse(req.body);
    if (!payload.success) {
      return res.status(400).json({
        error: 'Invalid model policy draft request',
        error_code: 'MODEL_POLICY_DRAFT_REQUEST_INVALID',
      });
    }
    const author = getPolicyAuthor(req);
    if (!author) {
      return res
        .status(401)
        .json({ error: 'Unauthorized', error_code: 'MODEL_POLICY_UNAUTHORIZED' });
    }

    try {
      return res.status(200).json(await service.saveDraft(payload.data, author));
    } catch (error) {
      return handleError(res, error as Error, 'save model policy draft');
    }
  };

  const publish = async (req: ServerRequest, res: Response) => {
    const payload = modelPolicyPublishRequestSchema.safeParse(req.body);
    if (!payload.success) {
      return res.status(400).json({
        error: 'Invalid model policy publish request',
        error_code: 'MODEL_POLICY_PUBLISH_REQUEST_INVALID',
      });
    }
    const author = getPolicyAuthor(req);
    if (!author) {
      return res
        .status(401)
        .json({ error: 'Unauthorized', error_code: 'MODEL_POLICY_UNAUTHORIZED' });
    }
    if (!req.config) {
      return sendConfigUnavailable(res, new InvalidDeploymentModelPolicyConfigError('missing'));
    }

    try {
      const result = await service.publish(payload.data, req.config, author);
      await notifyPublishedPolicyChanged(result.policy);
      return res.status(200).json(result);
    } catch (error) {
      return handleError(res, error as Error, 'publish model policy');
    }
  };

  const discardDraft = async (req: ServerRequest, res: Response) => {
    const payload = modelPolicyDiscardDraftRequestSchema.safeParse(req.body);
    if (!payload.success) {
      return res.status(400).json({
        error: 'Invalid model policy discard request',
        error_code: 'MODEL_POLICY_DISCARD_REQUEST_INVALID',
      });
    }
    if (!getPolicyAuthor(req)) {
      return res
        .status(401)
        .json({ error: 'Unauthorized', error_code: 'MODEL_POLICY_UNAUTHORIZED' });
    }

    try {
      return res.status(200).json(await service.discardDraft(payload.data));
    } catch (error) {
      return handleError(res, error as Error, 'discard model policy draft');
    }
  };

  const getHistory = async (_req: ServerRequest, res: Response) => {
    try {
      return res.status(200).json(await service.getHistory());
    } catch (error) {
      return handleError(res, error as Error, 'load model policy history');
    }
  };

  const rollback = async (req: ServerRequest, res: Response) => {
    const payload = modelPolicyRollbackRequestSchema.safeParse(req.body);
    if (!payload.success) {
      return res.status(400).json({
        error: 'Invalid model policy rollback request',
        error_code: 'MODEL_POLICY_ROLLBACK_REQUEST_INVALID',
      });
    }
    const author = getPolicyAuthor(req);
    if (!author) {
      return res
        .status(401)
        .json({ error: 'Unauthorized', error_code: 'MODEL_POLICY_UNAUTHORIZED' });
    }
    if (!req.config) {
      return sendConfigUnavailable(res, new InvalidDeploymentModelPolicyConfigError('missing'));
    }

    try {
      const result = await service.rollback(payload.data, req.config, author);
      await notifyPublishedPolicyChanged(result.policy);
      return res.status(200).json(result);
    } catch (error) {
      return handleError(res, error as Error, 'roll back model policy');
    }
  };

  return { getState, saveDraft, discardDraft, publish, getHistory, rollback };
};
