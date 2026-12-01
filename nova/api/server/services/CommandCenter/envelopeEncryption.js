const crypto = require('crypto');
const axios = require('axios');
const { DefaultAzureCredential } = require('@azure/identity');

const KEY_VAULT_SCOPE = 'https://vault.azure.net/.default';
const KEY_VAULT_API_VERSION = '7.4';

function toBase64Url(value) {
  return Buffer.from(value).toString('base64url');
}

function fromBase64Url(value) {
  return Buffer.from(value, 'base64url');
}

function createEnvelopeCrypto(keyProvider) {
  return {
    async encrypt(plaintext) {
      const dataKey = crypto.randomBytes(32);
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', dataKey, iv);
      const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
      const wrappedDataKey = await keyProvider.wrap(dataKey);
      return {
        encryptedCredential: [
          toBase64Url(iv),
          toBase64Url(cipher.getAuthTag()),
          toBase64Url(encrypted),
        ].join('.'),
        wrappedDataKey,
        keyId: keyProvider.keyId,
        algorithm: 'A256GCM',
      };
    },

    async decrypt(envelope) {
      if (envelope.algorithm !== 'A256GCM' || envelope.keyId !== keyProvider.keyId) {
        throw new Error('Unsupported Command Center credential envelope');
      }
      const parts = envelope.encryptedCredential.split('.');
      if (parts.length !== 3) {
        throw new Error('Invalid Command Center credential envelope');
      }
      const dataKey = await keyProvider.unwrap(envelope.wrappedDataKey);
      const decipher = crypto.createDecipheriv('aes-256-gcm', dataKey, fromBase64Url(parts[0]));
      decipher.setAuthTag(fromBase64Url(parts[1]));
      return Buffer.concat([decipher.update(fromBase64Url(parts[2])), decipher.final()]).toString(
        'utf8',
      );
    },
  };
}

function createKeyVaultProvider() {
  const keyId = process.env.COMMAND_CENTER_KEY_VAULT_KEY_ID;
  if (!keyId?.startsWith('https://')) {
    throw new Error('COMMAND_CENTER_KEY_VAULT_KEY_ID must be an HTTPS Key Vault key identifier');
  }
  const credential = new DefaultAzureCredential();

  async function invoke(operation, value) {
    const token = await credential.getToken(KEY_VAULT_SCOPE);
    const response = await axios.post(
      `${keyId}/${operation}?api-version=${KEY_VAULT_API_VERSION}`,
      { alg: 'RSA-OAEP-256', value: Buffer.isBuffer(value) ? toBase64Url(value) : value },
      {
        headers: { Authorization: `Bearer ${token.token}` },
        timeout: 10000,
      },
    );
    if (typeof response.data?.value !== 'string') {
      throw new Error(`Key Vault ${operation} returned an invalid response`);
    }
    return response.data.value;
  }

  return {
    keyId,
    wrap: async (dataKey) => invoke('wrapkey', dataKey),
    unwrap: async (wrappedDataKey) => fromBase64Url(await invoke('unwrapkey', wrappedDataKey)),
  };
}

let defaultCrypto;
function getEnvelopeCrypto() {
  defaultCrypto ??= createEnvelopeCrypto(createKeyVaultProvider());
  return defaultCrypto;
}

module.exports = { createEnvelopeCrypto, createKeyVaultProvider, getEnvelopeCrypto };
