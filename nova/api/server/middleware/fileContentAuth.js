const { logger, runAsSystem } = require('@librechat/data-schemas');
const { tenantContextMiddleware } = require('@librechat/api');
const { resolveActiveAuthCookieUserId } = require('./authCookies');
const requireJwtAuth = require('./requireJwtAuth');
const { getUserById } = require('~/models');

/** Paths, relative to the `/api/files` mount, that browsers request directly. */
const CONTENT_PATH_PATTERN = /^\/[^/]+\/(?:presentation-preview\/)?content\/?$/;

const USER_PROJECTION = '-password -__v -totpSecret -backupCodes';

/**
 * File bytes are requested by the browser itself (`<img>`, `<iframe>`, the PDF viewer), which
 * cannot attach a bearer token, so these GETs authenticate with the httpOnly,
 * `SameSite=Strict` auth cookies instead. Requests that do send an `Authorization` header keep
 * the strict JWT path.
 */
const isDirectContentRequest = (req) =>
  req.method === 'GET' && !req.headers.authorization && CONTENT_PATH_PATTERN.test(req.path);

const authenticateFromCookies = async (req, res, next) => {
  const resolved = await resolveActiveAuthCookieUserId(req);
  if (!resolved.userId) {
    logger.debug(`[fileContentAuth] Cookie authentication failed: ${resolved.reason}`);
    return res.status(401).json({ message: 'Unauthorized' });
  }

  const user = await runAsSystem(() => getUserById(resolved.userId, USER_PROJECTION));
  if (!user) {
    logger.warn('[fileContentAuth] No user found for cookie-authenticated content request');
    return res.status(401).json({ message: 'Unauthorized' });
  }

  user.id = user._id.toString();
  req.user = user;
  req.authStrategy = 'authCookie';
  return tenantContextMiddleware(req, res, next);
};

/**
 * Authentication entry point for the files router. Identity may come from the auth cookies for
 * direct content GETs; authorization is unchanged, as `fileAccess` still enforces tenant scope
 * and owner/agent ACLs for the resolved user.
 */
const fileContentAuth = (req, res, next) => {
  if (!isDirectContentRequest(req)) {
    return requireJwtAuth(req, res, next);
  }

  return authenticateFromCookies(req, res, next).catch((error) => {
    logger.error('[fileContentAuth] Error authenticating content request:', error);
    if (!res.headersSent) {
      res.status(500).json({ message: 'Internal Server Error' });
    }
  });
};

module.exports = fileContentAuth;
