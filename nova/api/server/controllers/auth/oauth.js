const { getCommandCenterSettings } = require('~/server/services/CommandCenter/settings');
const { logger } = require('@librechat/data-schemas');
const { isEnabled } = require('@librechat/api');
const { syncUserEntraGroupMemberships } = require('~/server/services/PermissionService');
const { setAuthTokens, setOpenIDAuthTokens } = require('~/server/services/AuthService');
const { trackAuditEvent } = require('~/server/services/AuditService');
const { checkBan } = require('~/server/middleware');
const { saveCredential } = require('~/server/services/CommandCenter/credential');
const { consumeCommandCenterReturn } = require('~/server/services/CommandCenter/oauthReturn');

const domains = {
  client: process.env.DOMAIN_CLIENT,
  server: process.env.DOMAIN_SERVER,
};

function createOAuthHandler(redirectUri = domains.client) {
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

      const returnToCommandCenter = consumeCommandCenterReturn(req, res);
      let commandCenterConnectionOutcome = 'not_requested';
      if (req.user?.provider == 'openid') {
        const reuseTokens = isEnabled(process.env.OPENID_REUSE_TOKENS) === true;
        if (reuseTokens && !returnToCommandCenter) {
          await syncUserEntraGroupMemberships(req.user, req.user.tokenset.access_token);
        }
        if (returnToCommandCenter) {
          try {
            const { enabled } = await getCommandCenterSettings();
            if (enabled) {
              const saved = await saveCredential({ user: req.user, tokenset: req.user.tokenset });
              commandCenterConnectionOutcome = saved ? 'connected' : 'configuration_required';
            } else {
              commandCenterConnectionOutcome = 'disabled';
            }
          } catch (error) {
            commandCenterConnectionOutcome = 'connection_failed';
            logger.error('[CommandCenter] Unable to establish delegated background access', {
              code: error.code,
            });
          }
        }
        if (!returnToCommandCenter) {
          if (reuseTokens) {
            await setOpenIDAuthTokens(req.user.tokenset, req, res, {
              userId: req.user._id.toString(),
              tenantId: req.user.tenantId,
            });
          } else {
            await setAuthTokens(req.user._id, res, null, req);
          }
        }
      } else {
        await setAuthTokens(req.user._id, res, null, req);
      }
      await trackAuditEvent(req, {
        eventName: 'audit.auth.login_succeeded',
        category: 'auth',
        outcome: 'success',
        metadata: {
          loginMethod: req.user?.provider ?? 'oauth',
          redirectUri,
        },
      });
      const commandCenterRedirect = `${domains.client}/command-center?m365=${commandCenterConnectionOutcome}`;
      res.redirect(returnToCommandCenter ? commandCenterRedirect : redirectUri);
    } catch (err) {
      logger.error('Error in setting authentication tokens:', err);
      next(err);
    }
  };
}

module.exports = {
  createOAuthHandler,
};
