const NOVA_PROXY_TOKEN_TTL_MS = 60 * 1000;

const prepareNovaProxyAuth = async (req, generateToken) => {
  if (req.authStrategy !== 'openidJwt') {
    return;
  }

  const token = await generateToken(req.user, NOVA_PROXY_TOKEN_TTL_MS);
  req.novaProxyAuthorization = `Bearer ${token}`;
};

const createNovaProxyAuthMiddleware = (generateToken) => async (req, _res, next) => {
  try {
    await prepareNovaProxyAuth(req, generateToken);
    return next();
  } catch (error) {
    return next(error);
  }
};

const buildNovaProxyHeaders = (req) => {
  const authorization = req.novaProxyAuthorization ?? req.get('authorization');
  const tenantId = req.get('x-tenant-id');
  return {
    ...(authorization ? { authorization } : {}),
    ...(tenantId ? { 'x-tenant-id': tenantId } : {}),
  };
};

module.exports = {
  NOVA_PROXY_TOKEN_TTL_MS,
  buildNovaProxyHeaders,
  createNovaProxyAuthMiddleware,
  prepareNovaProxyAuth,
};
