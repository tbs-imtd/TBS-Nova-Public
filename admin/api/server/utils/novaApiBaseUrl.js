const DEFAULT_NOVA_API_BASE_URL = 'http://localhost:3080';
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '::1']);

const isProductionNodeEnv = (env = process.env) =>
  typeof env.NODE_ENV === 'string' && env.NODE_ENV.trim().toLowerCase() === 'production';

const normalizeHostname = (hostname) => {
  const normalized = hostname.toLowerCase();
  if (!normalized.startsWith('[') || !normalized.endsWith(']')) {
    return normalized;
  }

  return normalized.slice(1, -1);
};

const parseNovaApiBaseUrl = (value) => {
  const configured = typeof value === 'string' ? value.trim() : '';
  if (!configured) {
    return null;
  }

  let url;
  try {
    url = new URL(configured);
  } catch {
    throw new Error('NOVA_API_BASE_URL must be a valid absolute HTTP(S) URL');
  }

  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new Error('NOVA_API_BASE_URL must be an HTTP(S) URL without embedded credentials');
  }

  return url.toString().replace(/\/$/, '');
};

const isLocalNovaApiBaseUrl = (value) => {
  const normalized = parseNovaApiBaseUrl(value);
  if (!normalized) {
    return false;
  }

  return LOCAL_HOSTNAMES.has(normalizeHostname(new URL(normalized).hostname));
};

/**
 * Resolves the Nova API base URL used by Admin proxy routes.
 * Local development may fall back to localhost; production must set NOVA_API_BASE_URL.
 */
const getNovaApiBaseUrl = (env = process.env) => {
  const configured = env.NOVA_API_BASE_URL?.trim();
  const resolved = parseNovaApiBaseUrl(configured || DEFAULT_NOVA_API_BASE_URL);
  if (!resolved) {
    throw new Error('NOVA_API_BASE_URL must be a valid absolute HTTP(S) URL');
  }
  return resolved;
};

/**
 * Fails fast in production when NOVA_API_BASE_URL is missing or points at localhost.
 * Inside a deployed container, localhost is the Admin container itself — not Nova.
 */
const assertNovaApiBaseUrlForDeployment = (env = process.env) => {
  if (!isProductionNodeEnv(env)) {
    return;
  }

  const configured = typeof env.NOVA_API_BASE_URL === 'string' ? env.NOVA_API_BASE_URL.trim() : '';
  if (!configured) {
    throw new Error(
      'NOVA_API_BASE_URL is required when NODE_ENV=production. ' +
        'Set it to the internal Docker Nova address (http://api:3080), not localhost or the public URL.',
    );
  }

  const normalized = parseNovaApiBaseUrl(configured);
  if (isLocalNovaApiBaseUrl(normalized)) {
    throw new Error(
      `NOVA_API_BASE_URL must not point to localhost in production (received: ${configured}). ` +
        'Use the internal Docker Nova address http://api:3080. ' +
        'Do not use the public hostname — that can proxy-loop /api/admin/* back to Admin.',
    );
  }
};

module.exports = {
  DEFAULT_NOVA_API_BASE_URL,
  assertNovaApiBaseUrlForDeployment,
  getNovaApiBaseUrl,
  isLocalNovaApiBaseUrl,
  parseNovaApiBaseUrl,
};
