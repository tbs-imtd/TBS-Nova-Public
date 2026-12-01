const rateLimit = require('express-rate-limit');
const { limiterCache } = require('@librechat/api');
const { getAllowedOrigins } = require('../utils/corsOptions');
const { validateOAuthPostState } = require('./oauthPostCsrf');

const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
const protocolCallbacks = new Set([
  '/oauth/saml/callback',
  '/oauth/apple/callback',
  '/api/admin/oauth/saml/callback',
  '/api/admin/oauth/apple/callback',
]);

function parseOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
  } catch {
    return null;
  }
}

const rejectCsrf = (res) =>
  res.status(403).json({
    error_code: 'CSRF_REJECTED',
    message: 'The request origin could not be verified. Reload the page and try again.',
    messageFr: 'L’origine de la requête n’a pas pu être vérifiée. Rechargez la page et réessayez.',
  });

/** CORS headers alone do not stop cross-origin forms from changing server state. */
function createCsrfProtection() {
  const allowedOrigins = new Set(getAllowedOrigins().filter((origin) => parseOrigin(origin)));
  const callbackLimit = rateLimit({
    windowMs: 60_000,
    limit: 1000,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    store: limiterCache('oauth_post_csrf_limiter'),
    handler: (_req, res) =>
      res.status(429).json({
        error_code: 'OAUTH_RATE_LIMITED',
        message: 'Too many sign-in attempts. Try again later.',
        messageFr: 'Trop de tentatives de connexion. Réessayez plus tard.',
      }),
  });
  return (req, res, next) => {
    if (safeMethods.has(req.method)) {
      return next();
    }
    // These POST callbacks retain their Passport assertion/token and OAuth-state checks.
    const callbackPath = req.path.toLowerCase().replace(/\/$/, '');
    if (req.method === 'POST' && protocolCallbacks.has(callbackPath)) {
      return callbackLimit(req, res, () => {
        const browserBound = validateOAuthPostState(req, res, callbackPath);
        return browserBound ? next() : rejectCsrf(res);
      });
    }
    const origin = req.get('origin');
    const referer = req.get('referer');
    const fetchSite = req.get('sec-fetch-site');
    if (origin || referer) {
      if (allowedOrigins.has(parseOrigin(origin || referer))) {
        return next();
      }
    } else if (fetchSite === 'same-origin') {
      return next();
    } else if (!fetchSite) {
      // Non-browser callers can prove explicit intent with a bearer header or a
      // cookie-free JSON request. HTML forms cannot set either without a preflight.
      if (/^Bearer\s+\S+$/i.test(req.get('authorization') || '')) {
        return next();
      }
      if (!req.get('cookie') && req.is('application/json')) {
        return next();
      }
    }
    return rejectCsrf(res);
  };
}

module.exports = { createCsrfProtection };
