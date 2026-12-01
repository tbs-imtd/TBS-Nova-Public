const axios = require('axios');
const {
  finOpsLimitPressureResponseSchema,
  finOpsLimitPressureRosterRequestSchema,
  finOpsLimitPressureRosterResponseSchema,
} = require('librechat-data-provider');
const { buildNovaProxyHeaders } = require('~/server/utils/novaProxyAuth');
const { getNovaApiBaseUrl } = require('~/server/utils/novaApiBaseUrl');

const NOVA_LIMIT_PRESSURE_PATH = '/api/admin/finops-policy/limit-pressure';
const NOVA_LIMIT_PRESSURE_ROSTER_PATH = `${NOVA_LIMIT_PRESSURE_PATH}/users`;
const NOVA_LIMIT_PRESSURE_TIMEOUT_MS = 8000;

const NOVA_LIMIT_PRESSURE_UNAVAILABLE = 'NOVA_LIMIT_PRESSURE_UNAVAILABLE';
const NOVA_LIMIT_PRESSURE_CONTRACT_INVALID = 'NOVA_LIMIT_PRESSURE_CONTRACT_INVALID';
const NOVA_LIMIT_PRESSURE_UPSTREAM_ERROR = 'NOVA_LIMIT_PRESSURE_UPSTREAM_ERROR';

const SAFE_UPSTREAM_ERROR_FIELDS = ['error', 'error_code', 'message'];

const sanitizeUpstreamErrorBody = (body) => {
  if (typeof body === 'string' && body.trim() !== '') {
    return { error: body };
  }

  if (body == null || typeof body !== 'object' || Array.isArray(body)) {
    return {
      error: 'Nova limit pressure request failed',
      error_code: NOVA_LIMIT_PRESSURE_UPSTREAM_ERROR,
    };
  }

  const sanitizedBody = {};
  for (const field of SAFE_UPSTREAM_ERROR_FIELDS) {
    if (typeof body[field] === 'string' && body[field].trim() !== '') {
      sanitizedBody[field] = body[field];
    }
  }

  if (Object.keys(sanitizedBody).length > 0) {
    return sanitizedBody;
  }

  return {
    error: 'Nova limit pressure request failed',
    error_code: NOVA_LIMIT_PRESSURE_UPSTREAM_ERROR,
  };
};

class NovaFinOpsLimitPressureError extends Error {
  constructor(statusCode, body) {
    super('Nova limit pressure request failed');
    this.name = 'NovaFinOpsLimitPressureError';
    this.statusCode = statusCode;
    this.body = body;
  }
}

const createStableProxyError = (code, message) =>
  new NovaFinOpsLimitPressureError(502, { error: message, error_code: code });

const requestNovaLimitPressure = async (req, path, responseSchema) => {
  let response;
  try {
    response = await axios.request({
      method: 'GET',
      url: `${getNovaApiBaseUrl()}${path}`,
      headers: buildNovaProxyHeaders(req),
      signal: req.adminRequestSignal,
      timeout: NOVA_LIMIT_PRESSURE_TIMEOUT_MS,
      validateStatus: () => true,
    });
  } catch {
    throw createStableProxyError(
      NOVA_LIMIT_PRESSURE_UNAVAILABLE,
      'Nova limit pressure service is unavailable',
    );
  }

  if (response.status < 200 || response.status >= 300) {
    throw new NovaFinOpsLimitPressureError(
      response.status,
      sanitizeUpstreamErrorBody(response.data),
    );
  }

  const parsedResponse = responseSchema.safeParse(response.data);
  if (!parsedResponse.success) {
    throw createStableProxyError(
      NOVA_LIMIT_PRESSURE_CONTRACT_INVALID,
      'Nova returned an invalid limit pressure contract',
    );
  }

  return parsedResponse.data;
};

const getNovaFinOpsLimitPressure = (req) =>
  requestNovaLimitPressure(req, NOVA_LIMIT_PRESSURE_PATH, finOpsLimitPressureResponseSchema);

const getNovaFinOpsLimitPressureRoster = (req, query) => {
  const parsedQuery = finOpsLimitPressureRosterRequestSchema.parse(query);
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(parsedQuery)) {
    if (value != null && value !== '') {
      params.set(key, String(value));
    }
  }
  const queryString = params.toString();
  const path = queryString
    ? `${NOVA_LIMIT_PRESSURE_ROSTER_PATH}?${queryString}`
    : NOVA_LIMIT_PRESSURE_ROSTER_PATH;
  return requestNovaLimitPressure(req, path, finOpsLimitPressureRosterResponseSchema);
};

module.exports = {
  NOVA_LIMIT_PRESSURE_CONTRACT_INVALID,
  NOVA_LIMIT_PRESSURE_PATH,
  NOVA_LIMIT_PRESSURE_ROSTER_PATH,
  NOVA_LIMIT_PRESSURE_TIMEOUT_MS,
  NOVA_LIMIT_PRESSURE_UNAVAILABLE,
  NOVA_LIMIT_PRESSURE_UPSTREAM_ERROR,
  NovaFinOpsLimitPressureError,
  getNovaFinOpsLimitPressure,
  getNovaFinOpsLimitPressureRoster,
  sanitizeUpstreamErrorBody,
};
