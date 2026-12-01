const cookies = require('cookie');
const jwt = require('jsonwebtoken');
const { logger, runAsSystem } = require('@librechat/data-schemas');
const { isEnabled } = require('@librechat/api');
const { findSession } = require('~/models');

const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;

const isValidObjectId = (id) => typeof id === 'string' && OBJECT_ID_PATTERN.test(id);

/**
 * @typedef {{ userId: string, error?: undefined }} ResolvedAuthCookieUser
 * @typedef {{ userId?: undefined, error: 'missing' | 'invalid', reason: string }} UnresolvedAuthCookieUser
 * @typedef {ResolvedAuthCookieUser | UnresolvedAuthCookieUser} AuthCookieResult
 */

/** @returns {UnresolvedAuthCookieUser} */
const unresolved = (error, reason) => ({ error, reason });

/**
 * Verifies a `JWT_REFRESH_SECRET`-signed cookie and extracts its user id.
 * @param {string} token
 * @returns {AuthCookieResult}
 */
const verifySignedUserId = (token) => {
  try {
    const payload = jwt.verify(token, process.env.JWT_REFRESH_SECRET);

    if (!isValidObjectId(payload.id)) {
      return unresolved('invalid', 'Invalid User ID');
    }

    const currentTimeInSeconds = Math.floor(Date.now() / 1000);
    if (payload.exp < currentTimeInSeconds) {
      return unresolved('invalid', 'Refresh token expired');
    }

    return { userId: payload.id };
  } catch (err) {
    logger.warn('[verifySignedUserId]', err);
    return unresolved('invalid', 'Invalid token');
  }
};

/**
 * Resolves the authenticated user id from the httpOnly, `SameSite=Strict` auth cookies.
 *
 * Used by browser-issued requests that cannot carry an `Authorization` header. This only
 * establishes identity; callers remain responsible for authorizing the requested resource.
 *
 * @param {string | undefined} cookieHeader - Raw `Cookie` request header.
 * @returns {AuthCookieResult}
 */
const resolveParsedAuthCookieUserId = (parsedCookies) => {
  /** OpenID users with token reuse authenticate against the signed `openid_user_id` cookie,
   * because their `refreshToken` cookie holds an opaque IdP token. */
  if (parsedCookies.token_provider === 'openid' && isEnabled(process.env.OPENID_REUSE_TOKENS)) {
    if (!parsedCookies.openid_user_id) {
      return unresolved('invalid', 'No OpenID user ID cookie found');
    }
    return verifySignedUserId(parsedCookies.openid_user_id);
  }

  if (!parsedCookies.refreshToken) {
    return unresolved('missing', 'Token not provided');
  }

  return verifySignedUserId(parsedCookies.refreshToken);
};

const resolveAuthCookieUserId = (cookieHeader) => {
  if (!cookieHeader) {
    return unresolved('missing', 'No cookies provided');
  }

  return resolveParsedAuthCookieUserId(cookies.parse(cookieHeader));
};

/**
 * Resolves a cookie identity only while its backing application session remains active.
 * @param {import('express').Request} req
 * @returns {Promise<AuthCookieResult>}
 */
const resolveActiveAuthCookieUserId = async (req) => {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) {
    return unresolved('missing', 'No cookies provided');
  }

  const parsedCookies = cookies.parse(cookieHeader);
  const resolved = resolveParsedAuthCookieUserId(parsedCookies);
  if (resolved.error) {
    return resolved;
  }

  if (parsedCookies.token_provider === 'openid' && isEnabled(process.env.OPENID_REUSE_TOKENS)) {
    const sessionRefreshToken = req.session?.openidTokens?.refreshToken;
    if (!parsedCookies.refreshToken || parsedCookies.refreshToken !== sessionRefreshToken) {
      return unresolved('invalid', 'No active OpenID session found');
    }
    return resolved;
  }

  const session = await runAsSystem(() =>
    findSession({ userId: resolved.userId, refreshToken: parsedCookies.refreshToken }),
  );
  if (!session) {
    return unresolved('invalid', 'No active session found');
  }

  return resolved;
};

module.exports = {
  resolveAuthCookieUserId,
  resolveActiveAuthCookieUserId,
};
