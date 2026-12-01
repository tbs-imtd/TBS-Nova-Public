const axios = require('axios');
const { finOpsLimitPressureResponseSchema } = require('librechat-data-provider');

jest.mock('axios', () => ({ request: jest.fn() }));

const {
  NOVA_LIMIT_PRESSURE_CONTRACT_INVALID,
  NOVA_LIMIT_PRESSURE_TIMEOUT_MS,
  NOVA_LIMIT_PRESSURE_UNAVAILABLE,
  NOVA_LIMIT_PRESSURE_UPSTREAM_ERROR,
  NovaFinOpsLimitPressureError,
  getNovaFinOpsLimitPressure,
  getNovaFinOpsLimitPressureRoster,
} = require('~/server/services/NovaFinOpsLimitPressureService');

describe('NovaFinOpsLimitPressureService', () => {
  const originalBaseUrl = process.env.NOVA_API_BASE_URL;
  const request = {
    get: jest.fn((header) => {
      if (header === 'authorization') {
        return 'Bearer operator-token';
      }
      if (header === 'x-tenant-id') {
        return 'tenant-a';
      }
      return undefined;
    }),
  };
  const upstreamPayload = {
    month: '2026-08',
    policy: {
      source: 'published',
      version: 3,
      enforcementMode: 'soft_request_boundary',
    },
    organization: {
      usageCredits: 950,
      budgetCredits: 1000,
      utilizationPercent: 95,
      unlimited: false,
    },
    bands: {
      under80: 2,
      from80To89: 1,
      from90To99: 1,
      atOrOver100: 0,
      unlimited: 1,
    },
    attention: [
      {
        userId: 'user-1',
        name: 'Limit User',
        email: 'limit.user@example.gc.ca',
        accountType: 'Plus',
        envelopeScope: 'plus',
        usageCredits: 95,
        budgetCredits: 100,
        utilizationPercent: 95,
        status: 'near_limit',
      },
    ],
    generatedAt: '2026-08-18T16:00:00.000Z',
  };
  const safeParseSpy = jest.spyOn(finOpsLimitPressureResponseSchema, 'safeParse');
  const rosterPayload = {
    month: '2026-08',
    policy: upstreamPayload.policy,
    organization: upstreamPayload.organization,
    bands: upstreamPayload.bands,
    tiers: [
      {
        accountType: 'Plus',
        users: 5,
        usageCredits: 950,
        finiteBudgetCredits: 1000,
        unlimitedUsers: 1,
        nearLimitUsers: 1,
        breachedUsers: 0,
      },
    ],
    users: [
      {
        ...upstreamPayload.attention[0],
        remainingCredits: 5,
      },
    ],
    pageInfo: { nextCursor: null, hasNextPage: false, total: 1 },
    generatedAt: upstreamPayload.generatedAt,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NOVA_API_BASE_URL = 'http://nova-api.internal:3080';
  });

  afterAll(() => {
    if (originalBaseUrl === undefined) {
      delete process.env.NOVA_API_BASE_URL;
      return;
    }
    process.env.NOVA_API_BASE_URL = originalBaseUrl;
  });

  it('uses the exact bounded authenticated Nova transport and returns the validated contract', async () => {
    axios.request.mockResolvedValue({ status: 200, data: upstreamPayload });

    await expect(getNovaFinOpsLimitPressure(request)).resolves.toEqual(upstreamPayload);

    expect(axios.request).toHaveBeenCalledWith({
      method: 'GET',
      url: 'http://nova-api.internal:3080/api/admin/finops-policy/limit-pressure',
      headers: {
        authorization: 'Bearer operator-token',
        'x-tenant-id': 'tenant-a',
      },
      signal: undefined,
      timeout: NOVA_LIMIT_PRESSURE_TIMEOUT_MS,
      validateStatus: expect.any(Function),
    });
    expect(NOVA_LIMIT_PRESSURE_TIMEOUT_MS).toBe(8000);
    expect(safeParseSpy).toHaveBeenCalledWith(upstreamPayload);
    const { validateStatus } = axios.request.mock.calls[0][0];
    expect(validateStatus(200)).toBe(true);
    expect(validateStatus(503)).toBe(true);
  });

  it('forwards the minted proxy authorization instead of the original OpenID bearer', async () => {
    axios.request.mockResolvedValue({ status: 200, data: upstreamPayload });

    await getNovaFinOpsLimitPressure({
      ...request,
      novaProxyAuthorization: 'Bearer minted-application-token',
    });

    expect(axios.request).toHaveBeenCalledWith(
      expect.objectContaining({
        headers: {
          authorization: 'Bearer minted-application-token',
          'x-tenant-id': 'tenant-a',
        },
      }),
    );
    expect(JSON.stringify(axios.request.mock.calls[0][0])).not.toContain('operator-token');
  });

  it('serializes and validates the bounded roster request', async () => {
    axios.request.mockResolvedValue({ status: 200, data: rosterPayload });

    await expect(
      getNovaFinOpsLimitPressureRoster(request, {
        limit: '25',
        status: 'from90To99',
        search: 'Limit User',
      }),
    ).resolves.toEqual(rosterPayload);

    expect(axios.request).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'http://nova-api.internal:3080/api/admin/finops-policy/limit-pressure/users?search=Limit+User&status=from90To99&limit=25',
      }),
    );
  });

  it('rejects an invalid successful response with the stable contract error', async () => {
    axios.request.mockResolvedValue({
      status: 200,
      data: { ...upstreamPayload, secret: 'must-not-cross' },
    });

    await expect(getNovaFinOpsLimitPressure(request)).rejects.toMatchObject({
      name: 'NovaFinOpsLimitPressureError',
      statusCode: 502,
      body: {
        error: 'Nova returned an invalid limit pressure contract',
        error_code: NOVA_LIMIT_PRESSURE_CONTRACT_INVALID,
      },
    });
  });

  it.each([401, 403, 404, 429, 500])(
    'preserves upstream status %i while stripping unapproved response fields',
    async (status) => {
      axios.request.mockResolvedValue({
        status,
        data: {
          error: 'Too many requests',
          error_code: 'RATE_LIMITED',
          message: 'Retry later',
          accessToken: 'must-not-cross',
          internalDetails: { host: 'private' },
        },
      });

      await expect(getNovaFinOpsLimitPressure(request)).rejects.toMatchObject({
        statusCode: status,
        body: {
          error: 'Too many requests',
          error_code: 'RATE_LIMITED',
          message: 'Retry later',
        },
      });
      expect(safeParseSpy).not.toHaveBeenCalled();
    },
  );

  it('uses a safe fallback body for an unusable upstream error payload', async () => {
    axios.request.mockResolvedValue({
      status: 503,
      data: { accessToken: 'must-not-cross', internalDetails: { host: 'private' } },
    });

    await expect(getNovaFinOpsLimitPressure(request)).rejects.toMatchObject({
      statusCode: 503,
      body: {
        error: 'Nova limit pressure request failed',
        error_code: NOVA_LIMIT_PRESSURE_UPSTREAM_ERROR,
      },
    });
  });

  it.each([
    new Error('connect ECONNREFUSED'),
    Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }),
  ])(
    'normalizes network and timeout failures to a stable 502 without exposing transport details',
    async (transportError) => {
      axios.request.mockRejectedValue(transportError);

      await expect(getNovaFinOpsLimitPressure(request)).rejects.toEqual(
        expect.objectContaining({
          statusCode: 502,
          body: {
            error: 'Nova limit pressure service is unavailable',
            error_code: NOVA_LIMIT_PRESSURE_UNAVAILABLE,
          },
        }),
      );
    },
  );

  it('exposes a typed proxy error for controller status handling', () => {
    const error = new NovaFinOpsLimitPressureError(418, { error: 'Teapot' });

    expect(error).toBeInstanceOf(Error);
    expect(error.statusCode).toBe(418);
    expect(error.body).toEqual({ error: 'Teapot' });
  });
});
