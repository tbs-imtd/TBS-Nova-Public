jest.mock('openid-client', () => ({ refreshTokenGrant: jest.fn() }));
jest.mock('jsonwebtoken/decode', () => jest.fn());
jest.mock('~/db/models', () => ({
  CommandCenterCredential: {
    findOne: jest.fn(),
    findOneAndUpdate: jest.fn(),
    deleteOne: jest.fn(),
  },
}));
jest.mock('~/strategies', () => ({ getOpenIdConfig: jest.fn(() => ({ issuer: 'entra' })) }));
jest.mock('./envelopeEncryption', () => ({ getEnvelopeCrypto: jest.fn() }));
jest.mock('./queue', () => ({ cancelUserJobs: jest.fn() }));

process.env.COMMAND_CENTER_DELEGATED_SCOPES = 'api://m365/access_as_user';
process.env.COMMAND_CENTER_USER_ASSERTION_SCOPE = 'api://m365/access_as_user';
process.env.COMMAND_CENTER_KEY_VAULT_KEY_ID = 'https://vault/keys/command-center/version';

const openIdClient = require('openid-client');
const jwtDecode = require('jsonwebtoken/decode');
const { CommandCenterCredential } = require('~/db/models');
const { getEnvelopeCrypto } = require('./envelopeEncryption');
const { cancelUserJobs } = require('./queue');
const { acquireDelegatedAssertion, assertIdentity, saveCredential } = require('./credential');

describe('Command Center delegated identity binding', () => {
  const expected = {
    entraTenantId: '11111111-1111-4111-8111-111111111111',
    entraUserId: '22222222-2222-4222-8222-222222222222',
  };

  beforeEach(() => jest.clearAllMocks());

  it('accepts only the requested Entra tenant and object', () => {
    expect(() =>
      assertIdentity({ tid: expected.entraTenantId, oid: expected.entraUserId }, expected),
    ).not.toThrow();
    expect(() =>
      assertIdentity({ tid: expected.entraTenantId, oid: 'different-user' }, expected),
    ).toThrow('identity mismatch');
    expect(() =>
      assertIdentity({ tid: 'different-tenant', oid: expected.entraUserId }, expected),
    ).toThrow('identity mismatch');
  });

  it('partitions credentials by verified Entra tenant during Nova tenant migration', async () => {
    getEnvelopeCrypto.mockReturnValue({
      encrypt: jest.fn().mockResolvedValue({
        encryptedCredential: 'encrypted',
        wrappedDataKey: 'wrapped',
        keyId: process.env.COMMAND_CENTER_KEY_VAULT_KEY_ID,
        algorithm: 'A256GCM',
      }),
    });
    const tokenset = {
      refresh_token: 'refresh-token',
      claims: () => ({ tid: expected.entraTenantId, oid: expected.entraUserId }),
    };

    await expect(saveCredential({ user: { _id: 'nova-user' }, tokenset })).resolves.toBe(true);
    expect(CommandCenterCredential.findOneAndUpdate).toHaveBeenCalledWith(
      { tenantId: expected.entraTenantId, user: 'nova-user' },
      expect.any(Object),
      expect.objectContaining({ upsert: true }),
    );
  });

  it('silently refreshes the delegated assertion and persists refresh-token rotation', async () => {
    const credential = {
      _id: 'credential-id',
      tenantId: 'nova-tenant',
      user: 'nova-user',
      state: 'connected',
      ...expected,
      save: jest.fn(),
    };
    CommandCenterCredential.findOne.mockReturnValue({
      select: jest.fn().mockResolvedValue(credential),
    });
    getEnvelopeCrypto.mockReturnValue({
      decrypt: jest.fn().mockResolvedValue('old-refresh-token'),
      encrypt: jest.fn().mockResolvedValue({
        encryptedCredential: 'encrypted',
        wrappedDataKey: 'wrapped',
        keyId: process.env.COMMAND_CENTER_KEY_VAULT_KEY_ID,
        algorithm: 'A256GCM',
      }),
    });
    openIdClient.refreshTokenGrant.mockResolvedValue({
      access_token: 'delegated-assertion',
      refresh_token: 'rotated-refresh-token',
    });
    jwtDecode.mockReturnValue({ tid: expected.entraTenantId, oid: expected.entraUserId });

    await expect(acquireDelegatedAssertion('nova-tenant', 'nova-user')).resolves.toMatchObject({
      accessToken: 'delegated-assertion',
      ...expected,
    });
    expect(openIdClient.refreshTokenGrant).toHaveBeenCalledWith(
      { issuer: 'entra' },
      'old-refresh-token',
      { scope: process.env.COMMAND_CENTER_USER_ASSERTION_SCOPE },
    );
    expect(CommandCenterCredential.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });

  it('deletes revoked credentials and cancels queued work', async () => {
    const credential = {
      _id: 'credential-id',
      tenantId: 'nova-tenant',
      user: 'nova-user',
      state: 'connected',
      ...expected,
    };
    CommandCenterCredential.findOne.mockReturnValue({
      select: jest.fn().mockResolvedValue(credential),
    });
    getEnvelopeCrypto.mockReturnValue({ decrypt: jest.fn().mockResolvedValue('refresh-token') });
    openIdClient.refreshTokenGrant.mockRejectedValue(
      Object.assign(new Error('revoked'), { error: 'invalid_grant' }),
    );

    await expect(acquireDelegatedAssertion('nova-tenant', 'nova-user')).rejects.toMatchObject({
      error: 'invalid_grant',
    });
    expect(CommandCenterCredential.deleteOne).toHaveBeenCalledWith({ _id: credential._id });
    expect(cancelUserJobs).toHaveBeenCalledWith(credential.tenantId, credential.user);
  });

  it('marks consent failures for reconnect without using another identity', async () => {
    const credential = {
      _id: 'credential-id',
      tenantId: 'nova-tenant',
      user: 'nova-user',
      state: 'connected',
      ...expected,
      save: jest.fn(),
    };
    CommandCenterCredential.findOne.mockReturnValue({
      select: jest.fn().mockResolvedValue(credential),
    });
    getEnvelopeCrypto.mockReturnValue({ decrypt: jest.fn().mockResolvedValue('refresh-token') });
    openIdClient.refreshTokenGrant.mockRejectedValue(
      Object.assign(new Error('consent'), { code: 'consent_required' }),
    );

    await expect(acquireDelegatedAssertion('nova-tenant', 'nova-user')).rejects.toMatchObject({
      code: 'consent_required',
    });
    expect(credential.state).toBe('reconnect_required');
    expect(credential.save).toHaveBeenCalledTimes(1);
    expect(CommandCenterCredential.deleteOne).not.toHaveBeenCalled();
  });

  it('fails closed without a user credential and never attempts token acquisition', async () => {
    CommandCenterCredential.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(null) });

    await expect(acquireDelegatedAssertion('nova-tenant', 'nova-user')).rejects.toMatchObject({
      code: 'M365_RECONNECT_REQUIRED',
    });
    expect(openIdClient.refreshTokenGrant).not.toHaveBeenCalled();
  });
});
