const express = require('express');
const axios = require('axios');
const { logger } = require('@librechat/data-schemas');
const {
  deploymentModelCatalogueResponseSchema,
  modelPolicyDraftResponseSchema,
  modelPolicyDiscardDraftResponseSchema,
  modelPolicyHistoryResponseSchema,
  modelPolicyPublishResponseSchema,
  modelPolicyRollbackResponseSchema,
  modelPolicyStateResponseSchema,
  modelPolicyValidationResponseSchema,
} = require('librechat-data-provider');
const { invalidatePublishedModelPolicyCache } = require('~/server/services/NovaModelPolicyService');
const { buildNovaProxyHeaders } = require('~/server/utils/novaProxyAuth');
const { getNovaApiBaseUrl } = require('~/server/utils/novaApiBaseUrl');

const router = express.Router();
const NOVA_MODEL_POLICY_PATH = '/api/admin/model-policy';
const NOVA_MODEL_POLICY_TIMEOUT_MS = 10000;

const invalidatePublishedCache = async (method, path) => {
  try {
    await invalidatePublishedModelPolicyCache();
  } catch (error) {
    logger.error('[admin/modelPolicy] Failed to invalidate the published policy cache', {
      message: error instanceof Error ? error.message : 'Unknown cache invalidation failure',
      method,
      path,
    });
  }
};

const forwardModelPolicyRequest = async (
  req,
  res,
  method,
  path,
  responseSchema,
  data,
  shouldInvalidatePublishedCache = false,
) => {
  try {
    const response = await axios.request({
      method,
      url: `${getNovaApiBaseUrl()}${NOVA_MODEL_POLICY_PATH}${path}`,
      headers: buildNovaProxyHeaders(req),
      timeout: NOVA_MODEL_POLICY_TIMEOUT_MS,
      validateStatus: () => true,
      ...(data === undefined ? {} : { data }),
    });
    if (response.status < 200 || response.status >= 300) {
      return res.status(response.status).json(response.data);
    }

    const parsedResponse = responseSchema.safeParse(response.data);
    if (!parsedResponse.success) {
      logger.error('[admin/modelPolicy] Nova returned an invalid model policy contract', {
        method,
        path,
      });
      return res.status(502).json({
        error: 'Nova returned an invalid model policy contract',
        error_code: 'NOVA_MODEL_POLICY_CONTRACT_INVALID',
      });
    }

    if (shouldInvalidatePublishedCache) {
      await invalidatePublishedCache(method, path);
    }
    return res.status(response.status).json(parsedResponse.data);
  } catch (error) {
    logger.error('[admin/modelPolicy] Nova model policy API request failed', {
      message: error instanceof Error ? error.message : 'Unknown request failure',
      method,
      path,
    });
    return res.status(502).json({
      error: 'Nova model policy service is unavailable',
      error_code: 'NOVA_MODEL_POLICY_UNAVAILABLE',
    });
  }
};

router.get('/catalogue', (req, res) =>
  forwardModelPolicyRequest(req, res, 'GET', '/catalogue', deploymentModelCatalogueResponseSchema),
);
router.post('/validate', (req, res) =>
  forwardModelPolicyRequest(
    req,
    res,
    'POST',
    '/validate',
    modelPolicyValidationResponseSchema,
    req.body,
  ),
);
router.get('/state', (req, res) =>
  forwardModelPolicyRequest(req, res, 'GET', '/state', modelPolicyStateResponseSchema),
);
router.put('/draft', (req, res) =>
  forwardModelPolicyRequest(req, res, 'PUT', '/draft', modelPolicyDraftResponseSchema, req.body),
);
router.delete('/draft', (req, res) =>
  forwardModelPolicyRequest(
    req,
    res,
    'DELETE',
    '/draft',
    modelPolicyDiscardDraftResponseSchema,
    req.body,
  ),
);
router.post('/publish', (req, res) =>
  forwardModelPolicyRequest(
    req,
    res,
    'POST',
    '/publish',
    modelPolicyPublishResponseSchema,
    req.body,
    true,
  ),
);
router.get('/history', (req, res) =>
  forwardModelPolicyRequest(req, res, 'GET', '/history', modelPolicyHistoryResponseSchema),
);
router.post('/rollback', (req, res) =>
  forwardModelPolicyRequest(
    req,
    res,
    'POST',
    '/rollback',
    modelPolicyRollbackResponseSchema,
    req.body,
    true,
  ),
);

module.exports = router;
