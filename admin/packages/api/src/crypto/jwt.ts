import jwt from 'jsonwebtoken';

const DEFAULT_SHORT_LIVED_TOKEN_EXPIRY: jwt.SignOptions['expiresIn'] = '5m';

function getRagJwtIatSkewSeconds(): number {
  const rawValue = process.env.RAG_JWT_IAT_SKEW_SECONDS ?? process.env.JWT_IAT_SKEW_SECONDS;
  const parsedValue = Number(rawValue);

  if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
    return 0;
  }

  return Math.floor(parsedValue);
}

/**
 * Generate a short-lived JWT token
 * @param {String} userId - The ID of the user
 * @param {String} [expireIn='5m'] - The expiration time for the token (default is 5 minutes)
 * @returns {String} - The generated JWT token
 */
export const generateShortLivedToken = (
  userId: string,
  expireIn: jwt.SignOptions['expiresIn'] = DEFAULT_SHORT_LIVED_TOKEN_EXPIRY,
): string => {
  const iatSkewSeconds = getRagJwtIatSkewSeconds();
  const payload: jwt.JwtPayload = { id: userId };

  // Backdate iat when requested to tolerate clock skew between app and RAG API.
  if (iatSkewSeconds > 0) {
    payload.iat = Math.floor(Date.now() / 1000) - iatSkewSeconds;
  }

  return jwt.sign(payload, process.env.JWT_SECRET!, {
    expiresIn: expireIn,
    algorithm: 'HS256',
  });
};
