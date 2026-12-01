const express = require('express');
const axios = require('axios');
const { logger } = require('@librechat/data-schemas');
const {
  usageLimitAdjustmentConfigSchema,
  usageLimitAdjustmentConfigUpdateSchema,
  usageLimitAdjustmentDetailResponseSchema,
  usageLimitAdjustmentIdSchema,
  usageLimitAdjustmentListQuerySchema,
  usageLimitAdjustmentListResponseSchema,
} = require('librechat-data-provider');
const { buildNovaProxyHeaders } = require('~/server/utils/novaProxyAuth');
const { getNovaApiBaseUrl } = require('~/server/utils/novaApiBaseUrl');

const router = express.Router();
const NOVA_USAGE_LIMIT_ADJUSTMENTS_PATH = '/api/admin/usage-limit-adjustments';
const NOVA_USAGE_LIMIT_ADJUSTMENTS_TIMEOUT_MS = 10000;

const forwardRequest = async (req, res, { method = 'GET', path, responseSchema, params, data }) => {
  try {
    const response = await axios.request({
      method,
      url: `${getNovaApiBaseUrl()}${NOVA_USAGE_LIMIT_ADJUSTMENTS_PATH}${path}`,
      headers: buildNovaProxyHeaders(req),
      params,
      data,
      signal: req.adminRequestSignal,
      timeout: NOVA_USAGE_LIMIT_ADJUSTMENTS_TIMEOUT_MS,
      validateStatus: () => true,
    });
    if (response.status < 200 || response.status >= 300) {
      return res.status(response.status).json(response.data);
    }

    const parsedResponse = responseSchema.safeParse(response.data);
    if (!parsedResponse.success) {
      logger.error('[admin/usageLimitAdjustments] Nova returned an invalid contract', { path });
      return res.status(502).json({
        error: 'Nova returned an invalid usage limit adjustment contract',
        error_code: 'NOVA_USAGE_LIMIT_ADJUSTMENT_CONTRACT_INVALID',
      });
    }

    return res.status(response.status).json(parsedResponse.data);
  } catch (error) {
    logger.error('[admin/usageLimitAdjustments] Nova API request failed', {
      message: error instanceof Error ? error.message : 'Unknown request failure',
      path,
    });
    return res.status(502).json({
      error: 'Nova usage limit adjustment service is unavailable',
      error_code: 'NOVA_USAGE_LIMIT_ADJUSTMENT_UNAVAILABLE',
    });
  }
};

router.get('/', (req, res) => {
  const parsed = usageLimitAdjustmentListQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return res.status(400).json({ code: 'invalid_usage_limit_adjustment_query' });
  }
  return forwardRequest(req, res, {
    path: '',
    responseSchema: usageLimitAdjustmentListResponseSchema,
    params: parsed.data,
  });
});

router.get('/config', (req, res) =>
  forwardRequest(req, res, {
    path: '/config',
    responseSchema: usageLimitAdjustmentConfigSchema,
  }),
);

router.put('/config', (req, res) => {
  const parsed = usageLimitAdjustmentConfigUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ code: 'invalid_usage_limit_adjustment_config' });
  }

  return forwardRequest(req, res, {
    method: 'PUT',
    path: '/config',
    responseSchema: usageLimitAdjustmentConfigSchema,
    data: parsed.data,
  });
});

router.get('/:requestId', (req, res) => {
  const parsedId = usageLimitAdjustmentIdSchema.safeParse(req.params.requestId);
  if (!parsedId.success) {
    return res.status(400).json({ code: 'invalid_usage_limit_adjustment_id' });
  }
  return forwardRequest(req, res, {
    path: `/${encodeURIComponent(parsedId.data)}`,
    responseSchema: usageLimitAdjustmentDetailResponseSchema,
  });
});

module.exports = router;
