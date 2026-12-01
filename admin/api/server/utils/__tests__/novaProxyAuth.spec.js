const mockGenerateToken = jest.fn();

const {
  NOVA_PROXY_TOKEN_TTL_MS,
  buildNovaProxyHeaders,
  createNovaProxyAuthMiddleware,
} = require('../novaProxyAuth');

const createRequest = ({ authStrategy = 'jwt', authorization, tenantId, user } = {}) => ({
  authStrategy,
  user,
  get: (header) => {
    if (header === 'authorization') {
      return authorization;
    }
    if (header === 'x-tenant-id') {
      return tenantId;
    }
    return undefined;
  },
});

describe('novaProxyAuth', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('forwards an application JWT and tenant context unchanged', () => {
    const headers = buildNovaProxyHeaders(
      createRequest({
        authorization: 'Bearer application-token',
        tenantId: 'tenant-a',
      }),
    );

    expect(headers).toEqual({
      authorization: 'Bearer application-token',
      'x-tenant-id': 'tenant-a',
    });
    expect(mockGenerateToken).not.toHaveBeenCalled();
  });

  it('prepares a short-lived application JWT for OpenID-reuse requests', async () => {
    const user = { _id: 'admin-1', provider: 'openid' };
    const req = createRequest({
      authStrategy: 'openidJwt',
      authorization: 'Bearer identity-provider-token',
      tenantId: 'tenant-a',
      user,
    });
    const next = jest.fn();
    mockGenerateToken.mockResolvedValue('nova-proxy-token');

    await createNovaProxyAuthMiddleware(mockGenerateToken)(req, {}, next);

    expect(mockGenerateToken).toHaveBeenCalledWith(user, NOVA_PROXY_TOKEN_TTL_MS);
    expect(next).toHaveBeenCalledWith();
    expect(buildNovaProxyHeaders(req)).toEqual({
      authorization: 'Bearer nova-proxy-token',
      'x-tenant-id': 'tenant-a',
    });
  });

  it('skips token generation for application JWT requests', async () => {
    const next = jest.fn();

    await createNovaProxyAuthMiddleware(mockGenerateToken)(
      createRequest({
        authStrategy: 'jwt',
        authorization: 'Bearer application-token',
        user: { _id: 'admin-1' },
      }),
      {},
      next,
    );

    expect(mockGenerateToken).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith();
  });

  it('allows anonymous config requests without generating a proxy token', async () => {
    const next = jest.fn();

    await createNovaProxyAuthMiddleware(mockGenerateToken)(
      createRequest({ authStrategy: undefined }),
      {},
      next,
    );

    expect(mockGenerateToken).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith();
  });

  it('passes token generation errors to Express', async () => {
    const error = new Error('token generation failed');
    const next = jest.fn();
    mockGenerateToken.mockRejectedValue(error);

    await createNovaProxyAuthMiddleware(mockGenerateToken)(
      createRequest({ authStrategy: 'openidJwt', user: { _id: 'admin-1' } }),
      {},
      next,
    );

    expect(next).toHaveBeenCalledWith(error);
  });

  it('omits absent optional headers for application JWT requests', () => {
    expect(buildNovaProxyHeaders(createRequest())).toEqual({});
  });
});
