import {
  AzureCliCredential,
  ManagedIdentityCredential,
  getBearerTokenProvider,
} from '@azure/identity';
import type { AzureAuthType } from 'librechat-data-provider';

type FoundryIdentityMode = Exclude<AzureAuthType, 'apiKey'>;
type TokenProvider = () => Promise<string>;
type FoundryFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

const providers = new Map<string, TokenProvider>();
const scope = 'https://ai.azure.com/.default';

/**
 * A failure of Nova's own identity step, before any request reaches the model. The kind lets
 * diagnostics name the step; the message stays fixed and carries no credential, tenant or
 * endpoint detail.
 */
export class FoundryIdentityError extends Error {
  constructor(
    public readonly kind: 'authentication' | 'configuration',
    message: string,
  ) {
    super(message);
    this.name = 'FoundryIdentityError';
  }
}

const configurationError = () =>
  new FoundryIdentityError(
    'configuration',
    'Invalid Foundry identity configuration / Configuration d’identité Foundry non valide',
  );

/** Only resource-level Azure v1 endpoints may receive Nova's Entra credentials. */
export function validateFoundryIdentityURL(baseURL: string): URL {
  let url: URL;
  try {
    url = new URL(baseURL);
  } catch {
    throw configurationError();
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    url.search ||
    url.hash ||
    !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.(?:services\.ai|openai)\.azure\.com$/.test(url.hostname) ||
    !/^\/openai\/v1\/?$/.test(url.pathname)
  ) {
    throw configurationError();
  }
  return url;
}

function getTokenProvider(authType: FoundryIdentityMode): TokenProvider {
  // CLI auth is deliberately separate from managed identity: no credential-chain fallback.
  if (authType === 'azureCli' && process.env.NODE_ENV === 'production') {
    throw configurationError();
  }
  const clientId = authType === 'managedIdentity' ? process.env.AZURE_CLIENT_ID : undefined;
  const tenantId = authType === 'azureCli' ? process.env.AZURE_TENANT_ID : undefined;
  const cacheKey = JSON.stringify([authType, clientId, tenantId]);
  const existing = providers.get(cacheKey);
  if (existing) {
    return existing;
  }
  let credential: ManagedIdentityCredential | AzureCliCredential;
  if (authType === 'managedIdentity') {
    credential = clientId
      ? new ManagedIdentityCredential(clientId)
      : new ManagedIdentityCredential();
  } else {
    credential = new AzureCliCredential({ tenantId });
  }
  const bearerTokenProvider = getBearerTokenProvider(credential, scope);
  const provider = async () => {
    try {
      return await bearerTokenProvider();
    } catch {
      // Credential errors can contain CLI output and tenant/account details.
      throw new FoundryIdentityError(
        'authentication',
        'Foundry authentication failed / Échec de l’authentification Foundry',
      );
    }
  };
  providers.set(cacheKey, provider);
  return provider;
}

/** Refreshes auth for each HTTP attempt and pins credentials to the configured resource. */
export function createFoundryIdentityAuth({
  authType,
  baseURL,
}: {
  authType: FoundryIdentityMode;
  baseURL: string;
}): { apiKey: TokenProvider; fetch: FoundryFetch } {
  if (authType !== 'managedIdentity' && authType !== 'azureCli') {
    throw configurationError();
  }
  const base = validateFoundryIdentityURL(baseURL);
  const apiKey = getTokenProvider(authType);
  const fetch: FoundryFetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input : input.url);
    if (
      url.origin !== base.origin ||
      !url.pathname.startsWith('/openai/v1/') ||
      url.username ||
      url.password
    ) {
      throw configurationError();
    }
    const headers = new Headers(input instanceof Request ? input.headers : undefined);
    new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
    headers.delete('api-key');
    headers.set('Authorization', `Bearer ${await apiKey()}`);
    return globalThis.fetch(input, { ...init, headers, redirect: 'error' });
  };
  return { apiKey, fetch };
}
