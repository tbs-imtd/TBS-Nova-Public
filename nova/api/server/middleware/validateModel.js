const { handleError } = require('@librechat/api');
const { ViolationTypes } = require('librechat-data-provider');
const { getModelsConfig } = require('~/server/controllers/ModelController');
const { getEndpointsConfig } = require('~/server/services/Config');
const { isChatRoute, trackChatRejected } = require('~/server/services/AuditService');
const { logViolation } = require('~/cache');

const MODEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,255}$/;
/**
 * Validates the model of the request.
 *
 * @async
 * @param {ServerRequest} req - The Express request object.
 * @param {Express.Response} res - The Express response object.
 * @param {Function} next - The Express next function.
 */
const validateModel = async (req, res, next) => {
  const { model, endpoint } = req.body;
  if (typeof model !== 'string' || model.trim().length === 0) {
    if (isChatRoute(req)) {
      await trackChatRejected(req, {
        reason: 'validation_denied',
        errorCode: 'model_missing',
        httpStatus: 400,
      });
    }
    return handleError(res, { text: 'Model not provided' });
  }

  const normalizedModel = model.trim();
  if (!MODEL_PATTERN.test(normalizedModel)) {
    if (isChatRoute(req)) {
      await trackChatRejected(req, {
        reason: 'validation_denied',
        errorCode: 'invalid_model_identifier',
        httpStatus: 400,
      });
    }
    return handleError(res, { text: 'Invalid model identifier' });
  }
  req.body.model = normalizedModel;

  const endpointsConfig = await getEndpointsConfig();
  if (endpointsConfig?.[endpoint]?.userProvide === true) {
    return next();
  }

  const modelsConfig = await getModelsConfig(req);

  if (!modelsConfig) {
    if (isChatRoute(req)) {
      await trackChatRejected(req, {
        reason: 'validation_denied',
        errorCode: 'models_not_loaded',
        httpStatus: 400,
      });
    }
    return handleError(res, { text: 'Models not loaded' });
  }

  const availableModels = modelsConfig[endpoint];
  if (!availableModels) {
    if (isChatRoute(req)) {
      await trackChatRejected(req, {
        reason: 'validation_denied',
        errorCode: 'endpoint_models_not_loaded',
        httpStatus: 400,
      });
    }
    return handleError(res, { text: 'Endpoint models not loaded' });
  }

  const validModel = !!availableModels.find((availableModel) => availableModel === normalizedModel);

  if (validModel) {
    return next();
  }

  const { ILLEGAL_MODEL_REQ_SCORE: score = 1 } = process.env ?? {};

  const type = ViolationTypes.ILLEGAL_MODEL_REQUEST;
  const errorMessage = {
    type,
  };

  await logViolation(req, res, type, errorMessage, score);
  if (isChatRoute(req)) {
    await trackChatRejected(req, {
      reason: 'validation_denied',
      errorCode: type,
      httpStatus: 400,
    });
  }
  return handleError(res, { text: 'Illegal model request' });
};

module.exports = validateModel;
