import { createHash, createPrivateKey, createPublicKey, randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import jwt from 'jsonwebtoken';
import { DataClassification } from 'librechat-data-provider';
import type { KeyObject } from 'node:crypto';
import type { IUser } from '@librechat/data-schemas';
import type { RequestBody } from '~/types';

export const CLASSIFICATION_CONTEXT_HEADER = 'X-Nova-Classification-Context';
export const CLASSIFICATION_CONTEXT_AUDIENCE = 'api://nova-m365-mcp/classification-context';
export const CLASSIFICATION_CONTEXT_PRIVATE_KEY_PATH =
  '/run/secrets/nova-m365-classification-private.pem';
export const LOCAL_CLASSIFICATION_CONTEXT_PRIVATE_KEY_PATH = resolve(
  process.cwd(),
  'config/keys/nova-m365-classification-private.pem',
);
export const RESOLVED_CLASSIFICATION_SYMBOL = Symbol.for(
  'tbs-nova.resolved-classification-context',
);
export const CLASSIFICATION_CONTEXT_TTL_SECONDS = 60;

export const M365_CLASSIFICATION_OPERATIONS = [
  'mail.search',
  'mail.open',
  'mail.attachment.open',
  'calendar.view',
  'calendar.event.open',
  'file.search',
  'file.open',
  'file.versions.read',
  'file.link.read',
  'file.path.resolve',
  'mail.draft.create',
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
  'file.create',
  'sharepoint.list.read',
  'sharepoint.list.item.create',
  'sharepoint.list.item.update',
  'sharepoint.list.item.delete',
  'teams.team.read',
  'teams.channel.read',
  'teams.channel.message.read',
  'teams.channel.message.write',
  'teams.chat.read',
  'teams.chat.message.read',
  'teams.chat.message.write',
  'command-center.read',
] as const;

type M365ClassificationOperation = (typeof M365_CLASSIFICATION_OPERATIONS)[number];

export interface ClassificationContextClaims {
  tenantId: string;
  entraObjectId: string;
  novaUserId: string;
  conversationId: string;
  dataClassification: DataClassification;
  permittedOperations: M365ClassificationOperation[];
  correlationId: string;
  nonce: string;
}

type ResolvedRequestBody = RequestBody & {
  [RESOLVED_CLASSIFICATION_SYMBOL]?: boolean;
};

export function inheritResolvedClassificationContext(
  source: RequestBody | undefined,
  target: RequestBody | undefined,
): RequestBody | undefined {
  if (
    !source ||
    !target ||
    (source as ResolvedRequestBody)[RESOLVED_CLASSIFICATION_SYMBOL] !== true
  ) {
    return target ?? source;
  }

  const inherited: ResolvedRequestBody = {
    ...target,
    dataClassification: source.dataClassification,
  };
  Object.defineProperty(inherited, RESOLVED_CLASSIFICATION_SYMBOL, {
    value: true,
    enumerable: false,
    configurable: false,
    writable: false,
  });
  return inherited;
}

function assertP256PrivateKey(privateKey: KeyObject): KeyObject {
  if (
    privateKey.asymmetricKeyType !== 'ec' ||
    privateKey.asymmetricKeyDetails?.namedCurve !== 'prime256v1'
  ) {
    throw new Error('M365 classification context signing key must be an EC P-256 private key');
  }
  return privateKey;
}

export function resolveClassificationPrivateKeyPath(
  environment = process.env.NODE_ENV,
  fileExists: (path: string) => boolean = existsSync,
): string {
  if (environment === 'production' || fileExists(CLASSIFICATION_CONTEXT_PRIVATE_KEY_PATH)) {
    return CLASSIFICATION_CONTEXT_PRIVATE_KEY_PATH;
  }
  return LOCAL_CLASSIFICATION_CONTEXT_PRIVATE_KEY_PATH;
}

function readPrivateKey(): KeyObject {
  return assertP256PrivateKey(
    createPrivateKey(readFileSync(resolveClassificationPrivateKeyPath(), 'utf8')),
  );
}

export function deriveClassificationKeyId(privateKey: KeyObject): string {
  const spki = createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
  return createHash('sha256').update(spki).digest('base64url');
}

function getResolvedConversationId(requestBody: RequestBody): string {
  if (requestBody.conversationId && requestBody.conversationId !== 'new') {
    return requestBody.conversationId;
  }
  if (requestBody.messageId) {
    return requestBody.messageId;
  }
  throw new Error('A persisted conversation ID or server-issued message ID is required');
}

function assertResolvedClassification(requestBody: ResolvedRequestBody): DataClassification {
  if (requestBody[RESOLVED_CLASSIFICATION_SYMBOL] !== true) {
    throw new Error('Microsoft 365 classification context was not resolved by policy middleware');
  }
  if (
    requestBody.dataClassification !== DataClassification.unclassified &&
    requestBody.dataClassification !== DataClassification.protected_b
  ) {
    throw new Error('Microsoft 365 classification context has an invalid chat classification');
  }
  return requestBody.dataClassification;
}

export function createClassificationContextToken({
  user,
  requestBody,
  signingKey,
}: {
  user: IUser;
  requestBody: RequestBody;
  signingKey?: KeyObject;
}): { token: string; claims: ClassificationContextClaims } {
  const dataClassification = assertResolvedClassification(requestBody);
  const tenantId = user.entraTenantId?.trim();
  const entraObjectId = user.idOnTheSource?.trim();
  if (!tenantId || !entraObjectId) {
    throw new Error('Classified Microsoft 365 requires tenant-bound Entra user identity');
  }

  const correlationId = randomUUID();
  const claims: ClassificationContextClaims = {
    tenantId,
    entraObjectId,
    novaUserId: user.id,
    conversationId: getResolvedConversationId(requestBody),
    dataClassification,
    permittedOperations: [...M365_CLASSIFICATION_OPERATIONS],
    correlationId,
    nonce: randomUUID(),
  };
  const privateKey = signingKey ? assertP256PrivateKey(signingKey) : readPrivateKey();

  const token = jwt.sign(claims, privateKey, {
    algorithm: 'ES256',
    audience: CLASSIFICATION_CONTEXT_AUDIENCE,
    issuer: 'nova',
    subject: user.id,
    jwtid: randomUUID(),
    keyid: deriveClassificationKeyId(privateKey),
    expiresIn: CLASSIFICATION_CONTEXT_TTL_SECONDS,
  });

  return { token, claims };
}

export function createCommandCenterClassificationContextToken({
  user,
  localDate,
  signingKey,
}: {
  user: IUser;
  localDate: string;
  signingKey?: KeyObject;
}): { token: string; claims: ClassificationContextClaims } {
  const tenantId = user.entraTenantId?.trim();
  const entraObjectId = user.idOnTheSource?.trim();
  if (!tenantId || !entraObjectId) {
    throw new Error('Command Center requires tenant-bound Entra user identity');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(localDate)) {
    throw new Error('Command Center requires a valid local date');
  }
  const correlationId = randomUUID();
  const claims: ClassificationContextClaims = {
    tenantId,
    entraObjectId,
    novaUserId: user.id,
    conversationId: `command-center:${localDate}`,
    dataClassification: DataClassification.protected_b,
    permittedOperations: ['command-center.read'],
    correlationId,
    nonce: randomUUID(),
  };
  const privateKey = signingKey ? assertP256PrivateKey(signingKey) : readPrivateKey();
  const token = jwt.sign(claims, privateKey, {
    algorithm: 'ES256',
    audience: CLASSIFICATION_CONTEXT_AUDIENCE,
    issuer: 'nova',
    subject: user.id,
    jwtid: randomUUID(),
    keyid: deriveClassificationKeyId(privateKey),
    expiresIn: CLASSIFICATION_CONTEXT_TTL_SECONDS,
  });
  return { token, claims };
}
