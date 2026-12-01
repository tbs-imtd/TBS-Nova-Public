const passport = require('passport');
const { logger } = require('@librechat/data-schemas');
const { emitSecurityEvent } = require('@librechat/api');

const requireLocalAuth = (req, res, next) => {
  passport.authenticate('local', async (err, user, info) => {
    if (err) {
      logger.error('[requireLocalAuth] Error at passport.authenticate:', err);
      return next(err);
    }
    if (!user) {
      await emitSecurityEvent(
        {
          eventName: 'audit.auth.login_failed',
          outcome: 'rejected',
          reasonCode: 'INVALID_CREDENTIALS',
        },
        req,
      );
      logger.debug('[requireLocalAuth] Error: No user');
      return res.status(404).send(info);
    }
    if (info && info.message) {
      await emitSecurityEvent(
        { eventName: 'audit.auth.login_failed', outcome: 'rejected', reasonCode: 'LOGIN_REJECTED' },
        req,
      );
      logger.debug('[requireLocalAuth] Error: ' + info.message);
      return res.status(422).send({ message: info.message });
    }
    req.user = user;
    next();
  })(req, res, next);
};

module.exports = requireLocalAuth;
