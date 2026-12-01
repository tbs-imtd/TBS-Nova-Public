const express = require('express');
const axios = require('axios');
const { logger } = require('@librechat/data-schemas');
const {
  finOpsPolicyDiscardDraftResponseSchema,
  finOpsPolicyDraftResponseSchema,
  finOpsPolicyHistoryResponseSchema,
  finOpsPolicyPublishResponseSchema,
  finOpsPolicyRollbackResponseSchema,
  finOpsPolicyStateResponseSchema,
  finOpsPolicyValidationResponseSchema,
} = require('librechat-data-provider');
const { buildNovaProxyHeaders } = require('~/server/utils/novaProxyAuth');
const { getNovaApiBaseUrl } = require('~/server/utils/novaApiBaseUrl');

const router = express.Router();
const NOVA_FINOPS_POLICY_PATH = '/api/admin/finops-policy';
const NOVA_FINOPS_POLICY_TIMEOUT_MS = 10000;

const forwardFinOpsPolicyRequest = async (req, res, method, path, responseSchema, data) => {
  try {
    const response = await axios.request({
      method,
      url: `${getNovaApiBaseUrl()}${NOVA_FINOPS_POLICY_PATH}${path}`,
      headers: buildNovaProxyHeaders(req),
      timeout: NOVA_FINOPS_POLICY_TIMEOUT_MS,
      validateStatus: () => true,
      ...(data === undefined ? {} : { data }),
    });
    if (response.status < 200 || response.status >= 300) {
      return res.status(response.status).json(response.data);
    }

    const parsedResponse = responseSchema.safeParse(response.data);
    if (!parsedResponse.success) {
      logger.error('[admin/finOpsPolicy] Nova returned an invalid FinOps policy contract', {
        method,
        path,
      });
      return res.status(502).json({
        error: 'Nova returned an invalid FinOps policy contract',
        error_code: 'NOVA_FINOPS_POLICY_CONTRACT_INVALID',
      });
    }
    return res.status(response.status).json(parsedResponse.data);
  } catch (error) {
    logger.error('[admin/finOpsPolicy] Nova FinOps policy API request failed', {
      message: error instanceof Error ? error.message : 'Unknown request failure',
      method,
      path,
    });
    return res.status(502).json({
      error: 'Nova FinOps policy service is unavailable',
      error_code: 'NOVA_FINOPS_POLICY_UNAVAILABLE',
    });
  }
};

router.post('/validate', (req, res) =>
  forwardFinOpsPolicyRequest(
    req,
    res,
    'POST',
    '/validate',
    finOpsPolicyValidationResponseSchema,
    req.body,
  ),
);
router.get('/state', (req, res) =>
  forwardFinOpsPolicyRequest(req, res, 'GET', '/state', finOpsPolicyStateResponseSchema),
);
router.put('/draft', (req, res) =>
  forwardFinOpsPolicyRequest(req, res, 'PUT', '/draft', finOpsPolicyDraftResponseSchema, req.body),
);
router.delete('/draft', (req, res) =>
  forwardFinOpsPolicyRequest(
    req,
    res,
    'DELETE',
    '/draft',
    finOpsPolicyDiscardDraftResponseSchema,
    req.body,
  ),
);
router.post('/publish', (req, res) =>
  forwardFinOpsPolicyRequest(
    req,
    res,
    'POST',
    '/publish',
    finOpsPolicyPublishResponseSchema,
    req.body,
  ),
);
router.get('/history', (req, res) =>
  forwardFinOpsPolicyRequest(req, res, 'GET', '/history', finOpsPolicyHistoryResponseSchema),
);
router.post('/rollback', (req, res) =>
  forwardFinOpsPolicyRequest(
    req,
    res,
    'POST',
    '/rollback',
    finOpsPolicyRollbackResponseSchema,
    req.body,
  ),
);

module.exports = router;
