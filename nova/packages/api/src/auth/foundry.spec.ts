import OpenAI from 'openai';
import { Providers, getChatModelClass } from '@librechat/agents';
import { AzureCliCredential, ManagedIdentityCredential } from '@azure/identity';
import { getOpenAIConfig } from '~/endpoints/openai/config';
import {
  FoundryIdentityError,
  createFoundryIdentityAuth,
  validateFoundryIdentityURL,
} from './foundry';

const baseURL = 'https://example-dev.services.ai.azure.com/openai/v1';

describe('Foundry identity transport', () => {
  const originalEnv = process.env;
  let identityNumber = 0;

  beforeEach(() => {
    process.env = { ...originalEnv, NODE_ENV: 'test', AZURE_CLIENT_ID: `test-${++identityNumber}` };
  });

  afterEach(() => {
    process.env = originalEnv;
    jest.restoreAllMocks();
  });

  it.each([
    'http://example-dev.services.ai.azure.com/openai/v1',
    'https://example-dev.services.ai.azure.com.evil.example/openai/v1',
    'https://evil.example/openai/v1',
    'https://user:password@example-dev.services.ai.azure.com/openai/v1',
    `${baseURL}?api-key=secret`,
    'https://example-dev.services.ai.azure.com/api/projects/test/openai/v1',
    'https://example-dev.services.ai.azure.com:444/openai/v1',
  ])('rejects unsupported identity destination %s', (url) => {
    expect(() => validateFoundryIdentityURL(url)).toThrow('Invalid Foundry identity');
  });

  it('refreshes expired tokens through the real SDK and overrides mixed-case auth headers', async () => {
    const getToken = jest
      .spyOn(ManagedIdentityCredential.prototype, 'getToken')
      .mockResolvedValueOnce({ token: 'first-token', expiresOnTimestamp: Date.now() + 3600000 })
      .mockResolvedValue({ token: 'renewed-token', expiresOnTimestamp: Date.now() + 10800000 });
    const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(
      async () =>
        new Response(JSON.stringify({ id: 'response-test', output: [] }), {
          headers: { 'content-type': 'application/json' },
        }),
    );
    const auth = createFoundryIdentityAuth({ authType: 'managedIdentity', baseURL });
    const client = new OpenAI({
      baseURL,
      ...auth,
      maxRetries: 0,
      defaultHeaders: { 'API-KEY': 'stale-key', AUTHORIZATION: 'Bearer wrong' },
    });
    await client.responses.create({ model: 'test-deployment', input: 'synthetic input' });
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + 7200000);
    await client.responses.create({ model: 'test-deployment', input: 'synthetic input' });
    const first = new Headers(fetch.mock.calls[0][1]?.headers);
    const second = new Headers(fetch.mock.calls[1][1]?.headers);
    expect(first.get('authorization')).toBe('Bearer first-token');
    expect(second.get('authorization')).toBe('Bearer renewed-token');
    expect(first.has('api-key')).toBe(false);
    expect(second.has('api-key')).toBe(false);
    expect(fetch.mock.calls[1][1]?.redirect).toBe('error');
    expect(getToken).toHaveBeenCalledTimes(2);
    expect(getToken.mock.calls[0][0]).toEqual(['https://ai.azure.com/.default']);
  });

  it('rejects cross-resource and path overrides before acquiring or transmitting a token', async () => {
    const getToken = jest.spyOn(ManagedIdentityCredential.prototype, 'getToken');
    const fetch = jest.spyOn(globalThis, 'fetch');
    const auth = createFoundryIdentityAuth({ authType: 'managedIdentity', baseURL });
    for (const destination of [
      'https://other.openai.azure.com/openai/v1/responses',
      `${baseURL}/../../models`,
    ]) {
      await expect(auth.fetch(destination)).rejects.toThrow('Invalid Foundry identity');
      await expect(auth.fetch(destination)).rejects.toMatchObject({
        name: 'FoundryIdentityError',
        kind: 'configuration',
      });
    }
    expect(getToken).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('uses only Azure CLI in local mode and sanitizes credential failures without key fallback', async () => {
    process.env.AZURE_TENANT_ID = 'local-test-tenant';
    process.env.AZURE_API_KEY = 'must-not-be-used';
    const managed = jest.spyOn(ManagedIdentityCredential.prototype, 'getToken');
    const cli = jest
      .spyOn(AzureCliCredential.prototype, 'getToken')
      .mockRejectedValue(new Error('private account detail'));
    const fetch = jest.spyOn(globalThis, 'fetch');
    const auth = createFoundryIdentityAuth({ authType: 'azureCli', baseURL });
    const failure: unknown = await auth.fetch(`${baseURL}/responses`).then(
      () => undefined,
      (reason: unknown) => reason,
    );
    // The kind names the step for diagnostics; the credential's own text is never kept.
    expect(failure).toBeInstanceOf(FoundryIdentityError);
    expect(failure).toMatchObject({
      kind: 'authentication',
      message: 'Foundry authentication failed / Échec de l’authentification Foundry',
    });
    expect((failure as Error).cause).toBeUndefined();
    expect(cli).toHaveBeenCalledTimes(1);
    expect(managed).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects Azure CLI mode in production', () => {
    process.env.NODE_ENV = 'production';
    expect(() => createFoundryIdentityAuth({ authType: 'azureCli', baseURL })).toThrow(
      'Invalid Foundry identity',
    );
  });

  it('passes refreshed identity auth through the actual agent chat client', async () => {
    jest
      .spyOn(ManagedIdentityCredential.prototype, 'getToken')
      .mockResolvedValue({ token: 'chat-token', expiresOnTimestamp: Date.now() + 3600000 });
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'chat-test',
          object: 'chat.completion',
          model: 'test-deployment',
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: 'Test complete' },
              finish_reason: 'stop',
            },
          ],
          usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 },
        }),
        { headers: { 'content-type': 'application/json' } },
      ),
    );
    const config = getOpenAIConfig('', {
      azureAuthType: 'managedIdentity',
      reverseProxyUrl: baseURL,
      streaming: false,
      modelOptions: { model: 'test-deployment' },
    });
    const Chat = getChatModelClass(Providers.OPENAI);
    const client = new Chat({ ...config.llmConfig, configuration: config.configOptions });
    const result = await client.invoke('Synthetic test');
    expect(result.content).toBe('Test complete');
    expect(String(fetch.mock.calls[0][0])).toBe(`${baseURL}/chat/completions`);
    expect(new Headers(fetch.mock.calls[0][1]?.headers).get('authorization')).toBe(
      'Bearer chat-token',
    );
  });

  it('rejects user URLs and unsupported client modes before creating identity auth', () => {
    for (const option of [
      { baseURLIsUserProvided: true },
      { directEndpoint: true },
      { azure: {} },
    ]) {
      expect(() =>
        getOpenAIConfig('', {
          azureAuthType: 'managedIdentity',
          reverseProxyUrl: baseURL,
          ...option,
        }),
      ).toThrow('Invalid Foundry identity');
    }
  });

  it.each([401, 403])('does not fall back to keys after an HTTP %s', async (status) => {
    delete process.env.AZURE_CLIENT_ID;
    process.env.AZURE_API_KEY = 'unused-key';
    jest
      .spyOn(ManagedIdentityCredential.prototype, 'getToken')
      .mockResolvedValue({ token: 'denied-token', expiresOnTimestamp: Date.now() + 3600000 });
    const fetch = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status }));
    const auth = createFoundryIdentityAuth({ authType: 'managedIdentity', baseURL });
    const client = new OpenAI({ baseURL, ...auth, maxRetries: 0 });
    await expect(
      client.responses.create({ model: 'test', input: 'synthetic' }),
    ).rejects.toMatchObject({ status });
    expect(new Headers(fetch.mock.calls[0][1]?.headers).has('api-key')).toBe(false);
  });
});
