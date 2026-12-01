const { randomBytes, timingSafeEqual } = require('node:crypto');
const {
  OAUTH_CSRF_MAX_AGE,
  generateOAuthCsrfToken,
  shouldUseSecureCookie,
} = require('@librechat/api');

function hasSecureCallbackOrigin() {
  try {
    return new URL(process.env.DOMAIN_SERVER).protocol === 'https:' && shouldUseSecureCookie();
  } catch {
    return false;
  }
}

function callbackCookie(callbackPath) {
  const provider = callbackPath.includes('/saml/') ? 'saml' : 'apple';
  return {
    name: `__Host-nova_oauth_${provider}${callbackPath.startsWith('/api/admin/') ? '_admin' : ''}`,
    path: '/',
    secure: true,
  };
}

/** Bind form-post providers to the browser that initiated their redirect. */
const bindOAuthPostState = (callbackPath) => (req, res, next) => {
  if (!hasSecureCallbackOrigin()) {
    return res.status(503).json({
      error_code: 'OAUTH_HTTPS_REQUIRED',
      message: 'This sign-in method requires HTTPS and secure cookies. Contact an administrator.',
      messageFr:
        'Cette méthode de connexion nécessite HTTPS et des témoins sécurisés. Contactez un administrateur.',
    });
  }
  const state = randomBytes(32).toString('hex');
  const cookie = callbackCookie(callbackPath);
  req.oauthState = state;
  res.cookie(cookie.name, generateOAuthCsrfToken(`${callbackPath}:${state}`), {
    httpOnly: true,
    secure: cookie.secure,
    // The host prefix prevents a sibling domain from planting a signed flow cookie.
    sameSite: 'none',
    maxAge: OAUTH_CSRF_MAX_AGE,
    path: cookie.path,
  });
  next();
};

function validateOAuthPostState(req, res, callbackPath) {
  if (!hasSecureCallbackOrigin()) {
    return false;
  }
  const cookie = callbackCookie(callbackPath);
  const signature = req.cookies?.[cookie.name];
  res.clearCookie(cookie.name, { path: cookie.path, secure: cookie.secure });
  const state = callbackPath.includes('/saml/') ? req.body?.RelayState : req.body?.state;
  if (
    typeof state !== 'string' ||
    !/^[a-f0-9]{64}$/.test(state) ||
    typeof signature !== 'string' ||
    !/^[a-f0-9]{32}$/.test(signature)
  ) {
    return false;
  }
  try {
    const expected = generateOAuthCsrfToken(`${callbackPath}:${state}`);
    return timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex'));
  } catch {
    // Unavailable signing configuration never admits a callback.
    return false;
  }
}

module.exports = { bindOAuthPostState, validateOAuthPostState };
