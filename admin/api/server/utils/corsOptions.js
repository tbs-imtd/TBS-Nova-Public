function normalizeOrigin(value) {
  if (!value) {
    return '';
  }
  try {
    return new URL(value).origin;
  } catch {
    return value.replace(/\/+$/, '');
  }
}

function getAllowedOrigins() {
  return [
    ...(process.env.CORS_ALLOWED_ORIGINS || '').split(','),
    process.env.DOMAIN_CLIENT,
    process.env.DOMAIN_SERVER,
  ]
    .filter((origin) => typeof origin === 'string')
    .map((origin) => normalizeOrigin(origin.trim()))
    .filter(Boolean);
}

function isCorsOriginAllowed(origin, allowedOrigins = new Set(getAllowedOrigins())) {
  if (!origin) {
    return true;
  }
  if (allowedOrigins.has(normalizeOrigin(origin))) {
    return true;
  }
  return allowedOrigins.size === 0 && process.env.NODE_ENV !== 'production';
}

function createCorsOptions() {
  const allowedOrigins = new Set(getAllowedOrigins());

  return {
    origin(origin, callback) {
      if (isCorsOriginAllowed(origin, allowedOrigins)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
  };
}

module.exports = {
  createCorsOptions,
  getAllowedOrigins,
  isCorsOriginAllowed,
  normalizeOrigin,
};
