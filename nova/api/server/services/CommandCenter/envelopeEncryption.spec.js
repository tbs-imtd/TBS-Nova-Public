const crypto = require('crypto');
const { createEnvelopeCrypto } = require('./envelopeEncryption');

function createProvider(keyId = 'test-key-v1') {
  const wrappingKey = crypto.randomBytes(32);
  return {
    keyId,
    async wrap(dataKey) {
      const wrapped = Buffer.alloc(dataKey.length);
      for (let index = 0; index < dataKey.length; index += 1) {
        wrapped[index] = dataKey[index] ^ wrappingKey[index];
      }
      return wrapped.toString('base64url');
    },
    async unwrap(value) {
      const wrapped = Buffer.from(value, 'base64url');
      const dataKey = Buffer.alloc(wrapped.length);
      for (let index = 0; index < wrapped.length; index += 1) {
        dataKey[index] = wrapped[index] ^ wrappingKey[index];
      }
      return dataKey;
    },
  };
}

describe('Command Center envelope encryption', () => {
  it('round-trips a credential without storing plaintext', async () => {
    const encryption = createEnvelopeCrypto(createProvider());
    const envelope = await encryption.encrypt('refresh-token-secret');

    expect(envelope.encryptedCredential).not.toContain('refresh-token-secret');
    await expect(encryption.decrypt(envelope)).resolves.toBe('refresh-token-secret');
  });

  it('rejects ciphertext tampering and a mismatched key version', async () => {
    const encryption = createEnvelopeCrypto(createProvider());
    const envelope = await encryption.encrypt('refresh-token-secret');
    const parts = envelope.encryptedCredential.split('.');
    parts[2] = `${parts[2][0] === 'A' ? 'B' : 'A'}${parts[2].slice(1)}`;

    await expect(
      encryption.decrypt({ ...envelope, encryptedCredential: parts.join('.') }),
    ).rejects.toThrow();
    await expect(encryption.decrypt({ ...envelope, keyId: 'test-key-v2' })).rejects.toThrow(
      'Unsupported',
    );
  });
});
