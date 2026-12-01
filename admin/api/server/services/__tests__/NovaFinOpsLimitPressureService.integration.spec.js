const express = require('express');
const { getNovaFinOpsLimitPressure } = require('~/server/services/NovaFinOpsLimitPressureService');

describe('NovaFinOpsLimitPressureService HTTP boundary', () => {
  const originalBaseUrl = process.env.NOVA_API_BASE_URL;
  const pressure = {
    month: '2026-08',
    policy: {
      source: 'legacy',
      version: null,
      enforcementMode: 'legacy_estimated_ceiling',
    },
    organization: {
      usageCredits: 750,
      budgetCredits: null,
      utilizationPercent: null,
      unlimited: true,
    },
    bands: {
      under80: 2,
      from80To89: 1,
      from90To99: 0,
      atOrOver100: 0,
      unlimited: 1,
    },
    attention: [],
    generatedAt: '2026-08-18T16:00:00.000Z',
  };
  let novaServer;
  let receivedAuthorization;
  let receivedTenantId;

  beforeAll(async () => {
    const novaApp = express();
    novaApp.get('/api/admin/finops-policy/limit-pressure', (req, res) => {
      receivedAuthorization = req.get('authorization');
      receivedTenantId = req.get('x-tenant-id');
      res.status(200).json(pressure);
    });

    await new Promise((resolve) => {
      novaServer = novaApp.listen(0, '127.0.0.1', resolve);
    });
    const address = novaServer.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to bind the bounded Nova limit-pressure service');
    }
    process.env.NOVA_API_BASE_URL = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (originalBaseUrl === undefined) {
      delete process.env.NOVA_API_BASE_URL;
    } else {
      process.env.NOVA_API_BASE_URL = originalBaseUrl;
    }
    await new Promise((resolve, reject) => {
      novaServer.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it('crosses real HTTP with only the replacement authorization and tenant context', async () => {
    const result = await getNovaFinOpsLimitPressure({
      novaProxyAuthorization: 'Bearer minted-application-token',
      get: (header) => {
        if (header === 'authorization') {
          return 'Bearer original-identity-provider-token';
        }
        if (header === 'x-tenant-id') {
          return 'tenant-a';
        }
        return undefined;
      },
    });

    expect(result).toEqual(pressure);
    expect(receivedAuthorization).toBe('Bearer minted-application-token');
    expect(receivedTenantId).toBe('tenant-a');
  });
});
