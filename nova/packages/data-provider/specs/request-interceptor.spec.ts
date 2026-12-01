/**
 * @jest-environment @happy-dom/jest-environment
 */
import axios from 'axios';
import type { InternalAxiosRequestConfig } from 'axios';
import type Request from '../src/request';
import { setTokenHeader } from '../src/headers-helpers';

/**
 * The response interceptor in request.ts registers at import time when
 * `typeof window !== 'undefined'` (happy-dom provides window).
 *
 * We use axios's built-in request adapter mock to avoid real HTTP calls,
 * and verify the interceptor's behavior by observing whether a 401 triggers
 * a refresh POST or is immediately rejected.
 *
 * happy-dom is used instead of jsdom because it allows overriding
 * window.location via Object.defineProperty, which jsdom 26+ blocks.
 */

const mockAdapter = jest.fn();
let originalAdapter: typeof axios.defaults.adapter;
let savedLocation: Location;
let request: typeof Request;

type RetryableAdapterConfig = InternalAxiosRequestConfig & { _retry?: boolean };

function createAdapterResponse(config: InternalAxiosRequestConfig, data: unknown = {}) {
  return Promise.resolve({
    data,
    status: 200,
    headers: {},
    config,
  });
}

function create401Error(config: InternalAxiosRequestConfig) {
  return Promise.reject({
    response: { status: 401 },
    config,
  });
}

function createHttpError(config: InternalAxiosRequestConfig, status: number) {
  return new axios.AxiosError('Request failed', undefined, config, undefined, {
    status,
    statusText: 'Request failed',
    data: {},
    headers: {},
    config,
  });
}

function getCallsForUrl(urlPart: string) {
  return mockAdapter.mock.calls.filter(([config]) => config.url?.includes(urlPart) === true);
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function waitForAdapterCall(urlPart: string) {
  for (let i = 0; i < 10; i++) {
    if (getCallsForUrl(urlPart).length > 0) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  throw new Error(`Adapter was not called for ${urlPart}`);
}

function createJwt(expiresAtMs: number) {
  const payload = Buffer.from(JSON.stringify({ exp: Math.floor(expiresAtMs / 1000) })).toString(
    'base64url',
  );
  return `header.${payload}.signature`;
}

beforeAll(async () => {
  originalAdapter = axios.defaults.adapter;
  axios.defaults.adapter = mockAdapter;

  request = (await import('../src/request')).default;
});

beforeEach(() => {
  mockAdapter.mockReset();
  savedLocation = window.location;
});

afterAll(() => {
  axios.defaults.adapter = originalAdapter;
});

afterEach(() => {
  delete axios.defaults.headers.common['Authorization'];
  window.localStorage.clear();
  delete (window as Window & { __librechatAuthRecovery?: unknown }).__librechatAuthRecovery;
  Object.defineProperty(window, 'location', {
    value: savedLocation,
    writable: true,
    configurable: true,
  });
});

function setWindowLocation(overrides: Partial<Location>) {
  Object.defineProperty(window, 'location', {
    value: { ...window.location, ...overrides },
    writable: true,
    configurable: true,
  });
}

function setTrackedWindowLocation(overrides: Partial<Location>) {
  let href = overrides.href ?? window.location.href;
  const hrefWrites: string[] = [];
  Object.defineProperty(window, 'location', {
    value: {
      ...window.location,
      ...overrides,
      get href() {
        return href;
      },
      set href(value: string) {
        hrefWrites.push(value);
        href = value;
      },
    },
    writable: true,
    configurable: true,
  });
  return hrefWrites;
}

describe('axios 401 interceptor — Authorization header guard', () => {
  it('skips refresh and rejects when Authorization header is cleared', async () => {
    expect.assertions(1);
    setTokenHeader(undefined);

    mockAdapter.mockRejectedValueOnce({
      response: { status: 401 },
      config: { url: '/api/messages', headers: {} },
    });

    try {
      await axios.get('/api/messages');
    } catch {
      // expected rejection
    }

    expect(mockAdapter).toHaveBeenCalledTimes(1);
  });

  it('attempts refresh on shared link page even without Authorization header', async () => {
    expect.assertions(2);
    setTokenHeader(undefined);

    setWindowLocation({
      href: 'http://localhost/share/abc123',
      pathname: '/share/abc123',
      search: '',
      hash: '',
    } as Partial<Location>);

    mockAdapter.mockRejectedValueOnce({
      response: { status: 401 },
      config: { url: '/api/share/abc123', method: 'get', headers: {} },
    });

    mockAdapter.mockResolvedValueOnce({
      data: { token: 'new-token' },
      status: 200,
      headers: {},
      config: {},
    });

    mockAdapter.mockResolvedValueOnce({
      data: { sharedLink: {} },
      status: 200,
      headers: {},
      config: {},
    });

    try {
      await axios.get('/api/share/abc123');
    } catch {
      // may reject depending on exact flow
    }

    expect(mockAdapter.mock.calls.length).toBe(3);

    const refreshCall = mockAdapter.mock.calls[1];
    expect(refreshCall[0].url).toContain('api/auth/refresh');
  });

  it('does not refresh or redirect for unrelated 401s on public shared link pages', async () => {
    expect.assertions(2);
    setTokenHeader(undefined);

    setWindowLocation({
      href: 'http://localhost/share/abc123',
      pathname: '/share/abc123',
      search: '',
      hash: '',
    } as Partial<Location>);

    mockAdapter.mockRejectedValueOnce({
      response: { status: 401 },
      config: { url: '/api/mcp/servers', headers: {} },
    });

    try {
      await axios.get('/api/mcp/servers');
    } catch {
      // expected rejection
    }

    expect(mockAdapter).toHaveBeenCalledTimes(1);
    expect(window.location.href).toBe('http://localhost/share/abc123');
  });

  it('does not treat nested share routes as public shared link pages', async () => {
    expect.assertions(1);
    setTokenHeader(undefined);

    setWindowLocation({
      href: 'http://localhost/foo/share/abc123',
      pathname: '/foo/share/abc123',
      search: '',
      hash: '',
    } as Partial<Location>);

    mockAdapter.mockRejectedValueOnce({
      response: { status: 401 },
      config: { url: '/api/share/abc123', method: 'get', headers: {} },
    });

    try {
      await axios.get('/api/share/abc123');
    } catch {
      // expected rejection
    }

    expect(mockAdapter).toHaveBeenCalledTimes(1);
  });

  it('does not treat nested API share paths as shared message requests', async () => {
    expect.assertions(1);
    setTokenHeader(undefined);

    setWindowLocation({
      href: 'http://localhost/share/abc123',
      pathname: '/share/abc123',
      search: '',
      hash: '',
    } as Partial<Location>);

    mockAdapter.mockRejectedValueOnce({
      response: { status: 401 },
      config: { url: '/foo/api/share/abc123', method: 'get', headers: {} },
    });

    try {
      await axios.get('/foo/api/share/abc123');
    } catch {
      // expected rejection
    }

    expect(mockAdapter).toHaveBeenCalledTimes(1);
  });

  it('does not bypass guard when share/ appears only in query params', async () => {
    expect.assertions(1);
    setTokenHeader(undefined);

    setWindowLocation({
      href: 'http://localhost/c/chat?ref=share/token',
      pathname: '/c/chat',
      search: '?ref=share/token',
      hash: '',
    } as Partial<Location>);

    mockAdapter.mockRejectedValueOnce({
      response: { status: 401 },
      config: { url: '/api/messages', headers: {} },
    });

    try {
      await axios.get('/api/messages');
    } catch {
      // expected rejection
    }

    expect(mockAdapter).toHaveBeenCalledTimes(1);
  });

  it('redirects to login with redirect_to when unauthenticated on share page and refresh fails', async () => {
    expect.assertions(1);
    setTokenHeader(undefined);

    setWindowLocation({
      href: 'http://localhost/share/abc123',
      pathname: '/share/abc123',
      search: '',
      hash: '',
    } as Partial<Location>);

    mockAdapter.mockRejectedValueOnce({
      response: { status: 401 },
      config: { url: '/api/share/abc123', method: 'get', headers: {} },
    });

    mockAdapter.mockResolvedValueOnce({
      data: { token: '' },
      status: 200,
      headers: {},
      config: {},
    });

    try {
      await axios.get('/api/share/abc123');
    } catch {
      // expected rejection
    }

    expect(window.location.href).toBe('/login?redirect_to=%2Fshare%2Fabc123');
  });

  it('redirects to login with redirect_to when authenticated and refresh returns no token on share page', async () => {
    expect.assertions(1);
    setTokenHeader('some-token');

    setWindowLocation({
      href: 'http://localhost/share/abc123',
      pathname: '/share/abc123',
      search: '',
      hash: '',
    } as Partial<Location>);

    mockAdapter.mockRejectedValueOnce({
      response: { status: 401 },
      config: { url: '/api/share/abc123', method: 'get', headers: {} },
    });

    mockAdapter.mockResolvedValueOnce({
      data: { token: '' },
      status: 200,
      headers: {},
      config: {},
    });

    try {
      await axios.get('/api/share/abc123');
    } catch {
      // expected rejection
    }

    expect(window.location.href).toBe('/login?redirect_to=%2Fshare%2Fabc123');
  });

  it('redirects to login with redirect_to when refresh returns no token on regular page', async () => {
    expect.assertions(1);
    setTokenHeader('some-token');

    setWindowLocation({
      href: 'http://localhost/c/some-conversation',
      pathname: '/c/some-conversation',
      search: '',
      hash: '',
    } as Partial<Location>);

    mockAdapter.mockRejectedValueOnce({
      response: { status: 401 },
      config: { url: '/api/messages', headers: {} },
    });

    mockAdapter.mockResolvedValueOnce({
      data: { token: '' },
      status: 200,
      headers: {},
      config: {},
    });

    try {
      await axios.get('/api/messages');
    } catch {
      // expected rejection
    }

    expect(window.location.href).toBe('/login?redirect_to=%2Fc%2Fsome-conversation');
  });

  it('redirects to plain /login without redirect_to when already on a login path', async () => {
    expect.assertions(1);
    setTokenHeader('some-token');

    setWindowLocation({
      href: 'http://localhost/login/2fa',
      pathname: '/login/2fa',
      search: '',
      hash: '',
    } as Partial<Location>);

    mockAdapter.mockRejectedValueOnce({
      response: { status: 401 },
      config: { url: '/api/messages', headers: {} },
    });

    mockAdapter.mockResolvedValueOnce({
      data: { token: '' },
      status: 200,
      headers: {},
      config: {},
    });

    try {
      await axios.get('/api/messages');
    } catch {
      // expected rejection
    }

    expect(window.location.href).toBe('/login');
  });

  it('attempts refresh when Authorization header is present', async () => {
    expect.assertions(2);
    setTokenHeader('valid-token');

    mockAdapter.mockRejectedValueOnce({
      response: { status: 401 },
      config: { url: '/api/messages', headers: {}, _retry: false },
    });

    mockAdapter.mockResolvedValueOnce({
      data: { token: 'new-token' },
      status: 200,
      headers: {},
      config: {},
    });

    mockAdapter.mockResolvedValueOnce({
      data: { messages: [] },
      status: 200,
      headers: {},
      config: {},
    });

    try {
      await axios.get('/api/messages');
    } catch {
      // may reject depending on exact flow
    }

    expect(mockAdapter.mock.calls.length).toBe(3);

    const refreshCall = mockAdapter.mock.calls[1];
    expect(refreshCall[0].url).toContain('api/auth/refresh');
  });

  it('coalesces concurrent 401 responses into one refresh and retries with the new token', async () => {
    expect.assertions(3);
    setTokenHeader('expired-token');

    mockAdapter.mockImplementation((config: RetryableAdapterConfig) => {
      if (config.url?.includes('/api/auth/refresh') === true) {
        return createAdapterResponse(config, { token: 'new-token' });
      }
      if (config._retry === true) {
        return createAdapterResponse(config, { ok: true });
      }
      return create401Error(config);
    });

    const responses = await Promise.all([
      axios.get('/api/messages'),
      axios.get('/api/convos'),
      axios.get('/api/files'),
    ]);

    expect(responses.map((response) => response.data)).toEqual([
      { ok: true },
      { ok: true },
      { ok: true },
    ]);

    expect(getCallsForUrl('/api/auth/refresh')).toHaveLength(1);
    expect(
      mockAdapter.mock.calls
        .filter(([config]) => (config as RetryableAdapterConfig)._retry === true)
        .every(([config]) => config.headers?.Authorization === 'Bearer new-token'),
    ).toBe(true);
  });

  it('holds new requests behind an in-flight auth recovery', async () => {
    expect.assertions(4);
    setTokenHeader('expired-token');
    const refresh = createDeferred<string>();

    mockAdapter.mockImplementation((config: RetryableAdapterConfig) => {
      if (config.url?.includes('/api/auth/refresh') === true) {
        return refresh.promise.then((token) => createAdapterResponse(config, { token }));
      }
      if (config.url === '/api/messages' && config._retry !== true) {
        return create401Error(config);
      }
      return createAdapterResponse(config, { ok: true });
    });

    const firstRequest = axios.get('/api/messages');
    await waitForAdapterCall('/api/auth/refresh');

    const secondRequest = axios.get('/api/projects');
    await Promise.resolve();

    expect(getCallsForUrl('/api/projects')).toHaveLength(0);

    refresh.resolve('new-token');
    const responses = await Promise.all([firstRequest, secondRequest]);
    expect(responses.map((response) => response.data)).toEqual([{ ok: true }, { ok: true }]);

    expect(getCallsForUrl('/api/auth/refresh')).toHaveLength(1);
    expect(getCallsForUrl('/api/projects')[0][0].headers?.Authorization).toBe('Bearer new-token');
  });

  it('redirects once when a burst of 401s cannot refresh a token', async () => {
    expect.assertions(3);
    setTokenHeader('expired-token');
    const hrefWrites = setTrackedWindowLocation({
      href: 'http://localhost/c/race',
      pathname: '/c/race',
      search: '',
      hash: '',
    } as Partial<Location>);

    mockAdapter.mockImplementation((config: InternalAxiosRequestConfig) => {
      if (config.url?.includes('/api/auth/refresh') === true) {
        return createAdapterResponse(config, { token: '' });
      }
      return create401Error(config);
    });

    await Promise.allSettled([
      axios.get('/api/messages'),
      axios.get('/api/convos'),
      axios.get('/api/files'),
    ]);

    expect(getCallsForUrl('/api/auth/refresh')).toHaveLength(1);
    expect(hrefWrites).toHaveLength(1);
    expect(hrefWrites[0]).toBe('/login?redirect_to=%2Fc%2Frace');
  });

  it('keeps redirect deduping when the storage timestamp is corrupted', async () => {
    expect.assertions(2);
    setTokenHeader('expired-token');
    const hrefWrites = setTrackedWindowLocation({
      href: 'http://localhost/c/race',
      pathname: '/c/race',
      search: '',
      hash: '',
    } as Partial<Location>);

    mockAdapter.mockImplementation((config: InternalAxiosRequestConfig) => {
      if (config.url?.includes('/api/auth/refresh') === true) {
        return createAdapterResponse(config, { token: '' });
      }
      return create401Error(config);
    });

    await axios.get('/api/messages').catch(() => undefined);
    window.localStorage.setItem('librechat.auth.redirect.startedAt', 'not-a-number');
    await axios.get('/api/convos').catch(() => undefined);

    expect(getCallsForUrl('/api/auth/refresh')).toHaveLength(1);
    expect(hrefWrites).toEqual(['/login?redirect_to=%2Fc%2Frace']);
  });

  it.each([60_000, 0, -60_000])(
    'refreshes a bearer token with %s ms remaining before sending a request',
    async (remainingMs) => {
      const now = Math.floor(Date.now() / 1000) * 1000;
      jest.spyOn(Date, 'now').mockReturnValue(now);
      expect.assertions(4);
      setTokenHeader(createJwt(now + remainingMs));

      mockAdapter.mockImplementation((config: InternalAxiosRequestConfig) => {
        if (config.url?.includes('/api/auth/refresh') === true) {
          return createAdapterResponse(config, { token: 'fresh-token' });
        }
        return createAdapterResponse(config, { ok: true });
      });

      const response = await axios.get('/api/messages');

      expect(response.data).toEqual({ ok: true });

      expect(mockAdapter.mock.calls[0][0].url).toContain('/api/auth/refresh');
      expect(mockAdapter.mock.calls[1][0].url).toBe('/api/messages');
      expect(mockAdapter.mock.calls[1][0].headers?.Authorization).toBe('Bearer fresh-token');
    },
  );

  it('holds an expired-token request burst behind one refresh, including writes', async () => {
    setTokenHeader(createJwt(Date.now() - 60_000));
    const freshToken = createJwt(Date.now() + 60 * 60 * 1000);
    const refresh = createDeferred<string>();
    mockAdapter.mockImplementation((config: InternalAxiosRequestConfig) => {
      if (config.url?.includes('/api/auth/refresh')) {
        return refresh.promise.then((token) => createAdapterResponse(config, { token }));
      }
      return createAdapterResponse(config, { ok: true });
    });

    const requests = Promise.all([
      axios.get('/api/convos'),
      axios.get('/api/notifications'),
      axios.post('/api/agents', { name: 'Test agent' }),
    ]);
    await waitForAdapterCall('/api/auth/refresh');
    expect(mockAdapter).toHaveBeenCalledTimes(1);

    refresh.resolve(freshToken);
    const responses = await requests;

    expect(responses.map((response) => response.data)).toEqual([
      { ok: true },
      { ok: true },
      { ok: true },
    ]);
    expect(getCallsForUrl('/api/auth/refresh')).toHaveLength(1);
    expect(mockAdapter).toHaveBeenCalledTimes(4);
    for (const url of ['/api/convos', '/api/notifications', '/api/agents']) {
      const calls = getCallsForUrl(url);
      expect(calls).toHaveLength(1);
      expect(calls[0][0].headers.Authorization).toBe(`Bearer ${freshToken}`);
    }
  });

  it.each([401, 403])('stops queued requests when proactive refresh returns %s', async (status) => {
    setTokenHeader(createJwt(Date.now() - 60_000));
    const hrefWrites = setTrackedWindowLocation({ pathname: '/c/recovery', search: '', hash: '' });
    const refresh = createDeferred<string>();

    mockAdapter.mockImplementation((config: InternalAxiosRequestConfig) => {
      if (config.url?.includes('/api/auth/refresh') === true) {
        return refresh.promise.then(() => Promise.reject(createHttpError(config, status)));
      }
      return createAdapterResponse(config, { ok: true });
    });

    const firstRequest = axios.get('/api/messages');
    await waitForAdapterCall('/api/auth/refresh');
    const requests = Promise.allSettled([firstRequest, axios.get('/api/projects')]);
    refresh.resolve('');
    const results = await requests;

    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
    expect(getCallsForUrl('/api/auth/refresh')).toHaveLength(1);
    expect(getCallsForUrl('/api/messages')).toHaveLength(0);
    expect(getCallsForUrl('/api/projects')).toHaveLength(0);
    expect(hrefWrites).toEqual(['/login?redirect_to=%2Fc%2Frecovery']);
  });

  it.each([401, 403])('redirects once when reactive refresh returns %s', async (status) => {
    setTokenHeader('expired-token');
    const hrefWrites = setTrackedWindowLocation({ pathname: '/c/recovery', search: '', hash: '' });
    mockAdapter.mockImplementation((config: InternalAxiosRequestConfig) =>
      config.url?.includes('/api/auth/refresh')
        ? Promise.reject(createHttpError(config, status))
        : create401Error(config),
    );

    const results = await Promise.allSettled([
      axios.get('/api/messages'),
      axios.get('/api/projects'),
    ]);

    expect(results.map((result) => result.status)).toEqual(['rejected', 'rejected']);
    expect(getCallsForUrl('/api/auth/refresh')).toHaveLength(1);
    expect(hrefWrites).toEqual(['/login?redirect_to=%2Fc%2Frecovery']);
    expect(getCallsForUrl('/api/messages')).toHaveLength(1);
    expect(getCallsForUrl('/api/projects')).toHaveLength(1);
  });

  it.each([undefined, 500, 503])(
    'preserves the session when refresh fails transiently (%s)',
    async (status) => {
      setTokenHeader(createJwt(Date.now() + 60_000));
      const hrefWrites = setTrackedWindowLocation({
        pathname: '/c/recovery',
        search: '',
        hash: '',
      });
      mockAdapter.mockImplementation((config: InternalAxiosRequestConfig) => {
        if (config.url?.includes('/api/auth/refresh')) {
          return Promise.reject(
            status ? createHttpError(config, status) : new axios.AxiosError('Network Error'),
          );
        }
        return createAdapterResponse(config, { ok: true });
      });

      await expect(axios.get('/api/messages')).resolves.toMatchObject({ data: { ok: true } });
      expect(hrefWrites).toEqual([]);
    },
  );

  it.each([401, 403])('redirects once when direct stream refresh returns %s', async (status) => {
    setTokenHeader('expired-token');
    const hrefWrites = setTrackedWindowLocation({ pathname: '/c/stream', search: '', hash: '' });
    mockAdapter.mockImplementation((config: InternalAxiosRequestConfig) =>
      Promise.reject(createHttpError(config, status)),
    );

    await expect(request.refreshToken()).rejects.toMatchObject({ response: { status } });

    expect(hrefWrites).toEqual(['/login?redirect_to=%2Fc%2Fstream']);
    expect(getCallsForUrl('/api/auth/refresh')).toHaveLength(status === 401 ? 2 : 1);
  });

  it.each([true, false])(
    'handles tokenless direct refresh with an authenticated bearer: %s',
    async (authenticated) => {
      setTokenHeader(authenticated ? 'expired-token' : undefined);
      const hrefWrites = setTrackedWindowLocation({ pathname: '/c/stream', search: '', hash: '' });
      mockAdapter.mockImplementation((config: InternalAxiosRequestConfig) =>
        createAdapterResponse(config, 'Refresh token not provided'),
      );

      await request.refreshToken();

      expect(hrefWrites).toEqual(authenticated ? ['/login?redirect_to=%2Fc%2Fstream'] : []);
      expect(getCallsForUrl('/api/auth/refresh')).toHaveLength(1);
    },
  );

  it('does not redirect when direct stream refresh returns 503', async () => {
    setTokenHeader('expired-token');
    const hrefWrites = setTrackedWindowLocation({ pathname: '/c/stream', search: '', hash: '' });
    mockAdapter.mockImplementation((config: InternalAxiosRequestConfig) =>
      Promise.reject(createHttpError(config, 503)),
    );

    await expect(request.refreshToken()).rejects.toMatchObject({ response: { status: 503 } });

    expect(hrefWrites).toEqual([]);
    expect(getCallsForUrl('/api/auth/refresh')).toHaveLength(1);
  });

  it('does not redirect a direct refresh rejection after logout clears the bearer token', async () => {
    setTokenHeader(undefined);
    const hrefWrites = setTrackedWindowLocation({ pathname: '/login', search: '', hash: '' });
    mockAdapter.mockImplementation((config: InternalAxiosRequestConfig) =>
      Promise.reject(createHttpError(config, 403)),
    );

    await expect(request.refreshToken()).rejects.toMatchObject({ response: { status: 403 } });

    expect(hrefWrites).toEqual([]);
  });

  it('does not redirect when a retried resource returns 403 after successful refresh', async () => {
    setTokenHeader('expired-token');
    const hrefWrites = setTrackedWindowLocation({ pathname: '/c/recovery', search: '', hash: '' });
    mockAdapter.mockImplementation((config: RetryableAdapterConfig) => {
      if (config.url?.includes('/api/auth/refresh')) {
        return createAdapterResponse(config, { token: 'fresh-token' });
      }
      return config._retry ? Promise.reject(createHttpError(config, 403)) : create401Error(config);
    });

    await expect(axios.get('/api/messages')).rejects.toMatchObject({ response: { status: 403 } });
    expect(hrefWrites).toEqual([]);
    expect(getCallsForUrl('/api/auth/refresh')).toHaveLength(1);
  });
});
