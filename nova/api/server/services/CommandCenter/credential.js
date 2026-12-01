const openIdClient = require('openid-client');
const jwtDecode = require('jsonwebtoken/decode');
const { logger } = require('@librechat/data-schemas');
const { CommandCenterCredential } = require('~/db/models');
const { getOpenIdConfig } = require('~/strategies');
const { getEnvelopeCrypto } = require('./envelopeEncryption');
const { cancelUserJobs } = require('./queue');

const REQUIRED_SCOPES = (process.env.COMMAND_CENTER_DELEGATED_SCOPES || '')
  .split(/[ ,]+/)
  .map((scope) => scope.trim())
  .filter(Boolean);

function assertIdentity(claims, expected) {
  const tenantId = claims.tid;
  const userId = claims.oid || claims.sub;
  if (
    !tenantId ||
    !userId ||
    tenantId !== expected.entraTenantId ||
    userId !== expected.entraUserId
  ) {
    const error = new Error('Delegated token identity mismatch');
    error.code = 'M365_IDENTITY_MISMATCH';
    throw error;
  }
}

async function saveCredential({ user, tokenset }) {
  if (
    REQUIRED_SCOPES.length === 0 ||
    !tokenset?.refresh_token ||
    !process.env.COMMAND_CENTER_KEY_VAULT_KEY_ID
  ) {
    return false;
  }
  const claims = tokenset.claims();
  const entraTenantId = claims.tid || user.entraTenantId;
  const entraUserId = claims.oid || user.idOnTheSource || claims.sub;
  const tenantId = user.tenantId || entraTenantId;
  if (!entraTenantId || !entraUserId || !tenantId) {
    throw new Error('Verified Entra tenant and user identity is required');
  }
  const envelope = await getEnvelopeCrypto().encrypt(tokenset.refresh_token);
  await CommandCenterCredential.findOneAndUpdate(
    { tenantId, user: user._id },
    {
      $set: {
        ...envelope,
        entraTenantId,
        entraUserId,
        consentedScopes: REQUIRED_SCOPES,
        state: 'connected',
        lastValidatedAt: new Date(),
      },
      $unset: { revokedAt: 1 },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  return true;
}

async function acquireDelegatedAssertion(tenantId, userId) {
  const credential = await CommandCenterCredential.findOne({ tenantId, user: userId }).select(
    '+encryptedCredential +wrappedDataKey',
  );
  if (!credential || credential.state !== 'connected') {
    const error = new Error('Microsoft 365 reconnect required');
    error.code = 'M365_RECONNECT_REQUIRED';
    throw error;
  }
  try {
    const refreshToken = await getEnvelopeCrypto().decrypt(credential);
    const config = getOpenIdConfig();
    const scope = process.env.COMMAND_CENTER_USER_ASSERTION_SCOPE;
    if (!scope) {
      throw new Error('COMMAND_CENTER_USER_ASSERTION_SCOPE is not configured');
    }
    const tokenset = await openIdClient.refreshTokenGrant(config, refreshToken, { scope });
    const claims = jwtDecode(tokenset.access_token);
    assertIdentity(claims || {}, credential);
    if (tokenset.refresh_token) {
      await saveCredential({
        user: {
          _id: credential.user,
          tenantId: credential.tenantId,
          entraTenantId: credential.entraTenantId,
          idOnTheSource: credential.entraUserId,
        },
        tokenset: { ...tokenset, claims: () => claims },
      });
    } else {
      credential.lastValidatedAt = new Date();
      await credential.save();
    }
    return {
      accessToken: tokenset.access_token,
      entraTenantId: credential.entraTenantId,
      entraUserId: credential.entraUserId,
    };
  } catch (error) {
    const authErrorCode = error.code || error.error || 'M365_TOKEN_REFRESH_FAILED';
    error.code ??= authErrorCode;
    if (authErrorCode === 'invalid_grant') {
      await Promise.all([
        CommandCenterCredential.deleteOne({ _id: credential._id }),
        cancelUserJobs(credential.tenantId, credential.user),
      ]);
    } else if (['interaction_required', 'consent_required'].includes(authErrorCode)) {
      credential.state = 'reconnect_required';
      await credential.save();
    }
    logger.warn('[CommandCenter] Delegated credential refresh failed', { code: authErrorCode });
    throw error;
  }
}

module.exports = { REQUIRED_SCOPES, assertIdentity, saveCredential, acquireDelegatedAssertion };
