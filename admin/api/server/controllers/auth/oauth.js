const { CacheKeys } = require('librechat-data-provider');
const { logger, DEFAULT_SESSION_EXPIRY } = require('@librechat/data-schemas');
const { math, isEnabled, generateAdminExchangeCode } = require('@librechat/api');
const { syncUserEntraGroupMemberships } = require('~/server/services/PermissionService');
const { setAuthTokens, setOpenIDAuthTokens } = require('~/server/services/AuthService');
const { trackAuditEvent } = require('~/server/services/AuditService');
const getLogStores = require('~/cache/getLogStores');
const { checkBan } = require('~/server/middleware');
const { generateToken } = require('~/models');

const domains = {
  client: process.env.DOMAIN_CLIENT,
  server: process.env.DOMAIN_SERVER,
};

function createOAuthHandler(redirectUri = domains.client, { adminExchange = false } = {}) {
  /**
   * A handler to process OAuth authentication results.
   * @type {Function}
   * @param {ServerRequest} req - Express request object.
   * @param {ServerResponse} res - Express response object.
   * @param {NextFunction} next - Express next middleware function.
   */
  return async (req, res, next) => {
    try {
      if (res.headersSent) {
        return;
      }

      await checkBan(req, res);
      if (req.banned) {
        return;
      }

      if (adminExchange) {
        const cache = getLogStores(CacheKeys.ADMIN_OAUTH_EXCHANGE);
        const sessionExpiry = math(process.env.SESSION_EXPIRY, DEFAULT_SESSION_EXPIRY);
        const reuseRequested =
          req.user.provider === 'openid' && isEnabled(process.env.OPENID_REUSE_TOKENS);
        const openIDRefreshToken = reuseRequested
          ? req.user.tokenset?.refresh_token || req.user.federatedTokens?.refresh_token
          : undefined;
        const usesOpenIDRefresh = Boolean(openIDRefreshToken);

        if (reuseRequested && !usesOpenIDRefresh) {
          logger.warn(
            '[OAuth] OpenID token reuse enabled without a refresh token; using application refresh session',
          );
        }

        const token = usesOpenIDRefresh
          ? await generateToken(req.user, sessionExpiry)
          : await setAuthTokens(req.user._id, res, null, req);
        const expiresAt = Date.now() + sessionExpiry;

        const callbackUrl = new URL(redirectUri);
        const exchangeCode = await generateAdminExchangeCode(
          cache,
          req.user,
          token,
          openIDRefreshToken,
          callbackUrl.origin,
          req.pkceChallenge,
          expiresAt,
        );
        callbackUrl.searchParams.set('code', exchangeCode);
        logger.info('[OAuth] Admin panel redirect with exchange code');
        return res.redirect(callbackUrl.toString());
      }

      /** Standard OAuth flow - set cookies and redirect */
      if (
        req.user &&
        req.user.provider == 'openid' &&
        isEnabled(process.env.OPENID_REUSE_TOKENS) === true
      ) {
        await syncUserEntraGroupMemberships(req.user, req.user.tokenset.access_token);
        setOpenIDAuthTokens(req.user.tokenset, req, res, {
          userId: req.user._id.toString(),
          tenantId: req.user.tenantId,
        });
      } else {
        await setAuthTokens(req.user._id, res, null, req);
      }
      trackAuditEvent(req, {
        eventName: 'audit.auth.login_succeeded',
        category: 'auth',
        outcome: 'success',
        metadata: {
          loginMethod: req.user?.provider ?? 'oauth',
          redirectUri,
        },
      });
      res.redirect(redirectUri);
    } catch (err) {
      logger.error('Error in setting authentication tokens:', err);
      next(err);
    }
  };
}

module.exports = {
  createOAuthHandler,
};
