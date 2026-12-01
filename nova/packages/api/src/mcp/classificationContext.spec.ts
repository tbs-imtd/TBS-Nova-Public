import { generateKeyPairSync } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { DataClassification } from 'librechat-data-provider';
import type { IUser } from '@librechat/data-schemas';
import {
  CLASSIFICATION_CONTEXT_AUDIENCE,
  CLASSIFICATION_CONTEXT_PRIVATE_KEY_PATH,
  CLASSIFICATION_CONTEXT_TTL_SECONDS,
  LOCAL_CLASSIFICATION_CONTEXT_PRIVATE_KEY_PATH,
  M365_CLASSIFICATION_OPERATIONS,
  RESOLVED_CLASSIFICATION_SYMBOL,
  createClassificationContextToken,
  deriveClassificationKeyId,
  inheritResolvedClassificationContext,
  resolveClassificationPrivateKeyPath,
} from './classificationContext';

const { privateKey, publicKey } = generateKeyPairSync('ec', {
  namedCurve: 'prime256v1',
});

const user = {
  id: 'nova-user-1',
  entraTenantId: '11111111-1111-4111-8111-111111111111',
  idOnTheSource: '22222222-2222-4222-8222-222222222222',
} as IUser;

describe('resolveClassificationPrivateKeyPath', () => {
  it('uses the fixed secret path in production', () => {
    expect(resolveClassificationPrivateKeyPath('production', () => false)).toBe(
      CLASSIFICATION_CONTEXT_PRIVATE_KEY_PATH,
    );
  });

  it('uses the local conventional path only outside production', () => {
    expect(resolveClassificationPrivateKeyPath('development', () => false)).toBe(
      LOCAL_CLASSIFICATION_CONTEXT_PRIVATE_KEY_PATH,
    );
    expect(resolveClassificationPrivateKeyPath('development', () => true)).toBe(
      CLASSIFICATION_CONTEXT_PRIVATE_KEY_PATH,
    );
  });
});

function resolvedRequestBody(dataClassification: DataClassification) {
  return {
    conversationId: 'conversation-1',
    dataClassification,
    [RESOLVED_CLASSIFICATION_SYMBOL]: true,
  };
}

describe('inheritResolvedClassificationContext', () => {
  it('preserves server-issued runtime IDs and inherits only middleware-resolved classification', () => {
    const inherited = inheritResolvedClassificationContext(
      resolvedRequestBody(DataClassification.protected_b),
      {
        conversationId: 'conversation-2',
        messageId: 'message-2',
        dataClassification: DataClassification.unclassified,
      },
    );

    expect(inherited).toMatchObject({
      conversationId: 'conversation-2',
      messageId: 'message-2',
      dataClassification: DataClassification.protected_b,
    });
    expect(
      Object.getOwnPropertyDescriptor(inherited!, RESOLVED_CLASSIFICATION_SYMBOL),
    ).toMatchObject({
      value: true,
      enumerable: false,
      writable: false,
    });
  });

  it('does not trust a target classification when the source was not resolved by middleware', () => {
    const target = {
      conversationId: 'conversation-2',
      dataClassification: DataClassification.protected_b,
    };
    const inherited = inheritResolvedClassificationContext(
      { conversationId: 'conversation-1' },
      target,
    );

    expect(inherited).toBe(target);
    expect(
      Object.getOwnPropertyDescriptor(inherited!, RESOLVED_CLASSIFICATION_SYMBOL),
    ).toBeUndefined();
  });
});

describe('createClassificationContextToken', () => {
  it('includes the reviewed classified document workflow operations', () => {
    expect(M365_CLASSIFICATION_OPERATIONS).toEqual(
      expect.arrayContaining([
        'file.versions.read',
        'file.path.resolve',
        'folder.create',
        'file.upload.start',
        'file.upload.chunk',
        'file.upload.status',
        'file.upload.complete',
        'file.upload.cancel',
        'file.checkout.discard',
        'file.replace',
        'file.rename',
        'file.move',
        'file.copy',
        'excel.edit',
      ]),
    );
  });

  it('signs a short-lived tenant, user, conversation, and operation-bound context', () => {
    const { token, claims } = createClassificationContextToken({
      user,
      requestBody: resolvedRequestBody(DataClassification.unclassified),
      signingKey: privateKey,
    });
    const verified = jwt.verify(token, publicKey, {
      algorithms: ['ES256'],
      audience: CLASSIFICATION_CONTEXT_AUDIENCE,
      issuer: 'nova',
    });

    expect(verified).toEqual(
      expect.objectContaining({
        tenantId: user.entraTenantId,
        entraObjectId: user.idOnTheSource,
        novaUserId: user.id,
        conversationId: 'conversation-1',
        dataClassification: DataClassification.unclassified,
        permittedOperations: M365_CLASSIFICATION_OPERATIONS,
        sub: user.id,
      }),
    );
    const header = jwt.decode(token, { complete: true });
    expect(header && typeof header !== 'string' ? header.header.kid : undefined).toBe(
      deriveClassificationKeyId(privateKey),
    );
    expect(claims.correlationId).toEqual(expect.any(String));
    expect(claims.nonce).toEqual(expect.any(String));
    if (typeof verified === 'string') {
      throw new Error('Expected JWT claims');
    }
    expect(verified.exp! - verified.iat!).toBe(CLASSIFICATION_CONTEXT_TTL_SECONDS);
  });

  it('uses the server-issued message ID to bind a new conversation request', () => {
    const requestBody = {
      conversationId: 'new',
      messageId: 'message-1',
      dataClassification: DataClassification.protected_b,
      [RESOLVED_CLASSIFICATION_SYMBOL]: true,
    };

    expect(
      createClassificationContextToken({ user, requestBody, signingKey: privateKey }).claims,
    ).toMatchObject({
      conversationId: 'message-1',
      dataClassification: DataClassification.protected_b,
      permittedOperations: M365_CLASSIFICATION_OPERATIONS,
    });
  });

  it('rejects raw client classification and identities that are not tenant-bound', () => {
    expect(() =>
      createClassificationContextToken({
        user,
        requestBody: {
          conversationId: 'conversation-1',
          dataClassification: DataClassification.protected_b,
        },
        signingKey: privateKey,
      }),
    ).toThrow(/not resolved by policy middleware/);

    expect(() =>
      createClassificationContextToken({
        user: { ...user, idOnTheSource: undefined } as IUser,
        requestBody: resolvedRequestBody(DataClassification.unclassified),
        signingKey: privateKey,
      }),
    ).toThrow(/tenant-bound Entra user identity/);

    expect(() =>
      createClassificationContextToken({
        user: { ...user, entraTenantId: undefined, tenantId: 'internal-tenant' } as IUser,
        requestBody: resolvedRequestBody(DataClassification.unclassified),
        signingKey: privateKey,
      }),
    ).toThrow(/tenant-bound Entra user identity/);
  });
});
