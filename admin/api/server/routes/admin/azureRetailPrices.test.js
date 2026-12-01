const express = require('express');
const request = require('supertest');
const axios = require('axios');

jest.mock('axios', () => ({ get: jest.fn() }));
jest.mock('librechat-data-provider', () =>
  jest.requireActual('../../../../packages/data-provider/dist/index.js'),
);
jest.mock('@librechat/data-schemas', () => ({
  logger: { error: jest.fn() },
}));

const router = require('./azureRetailPrices');

/** The route caches per region in module scope, so each test uses a distinct region. */
const createApp = () => {
  const app = express();
  app.use('/api/admin/azure-retail-prices', router);
  return app;
};

const meter = (meterName, retailPrice) => ({ meterName, retailPrice, unitOfMeasure: '1K' });

describe('admin Azure retail prices route', () => {
  beforeEach(() => {
    axios.get.mockReset();
  });

  it('rejects a region that is not a plain Azure region name', async () => {
    const response = await request(createApp()).get(
      '/api/admin/azure-retail-prices?region=canada east',
    );

    expect(response.statusCode).toBe(400);
    expect(response.body.error_code).toBe('AZURE_RETAIL_REGION_INVALID');
  });

  it('returns per-million CAD suggestions and caches the region', async () => {
    axios.get.mockResolvedValue({
      status: 200,
      data: {
        Items: [
          meter('gpt 4.1 Inp glbl Tokens', 0.0028),
          meter('gpt 4.1 Outp glbl Tokens', 0.0112),
        ],
      },
    });

    const app = createApp();
    const response = await request(app).get('/api/admin/azure-retail-prices?region=canadaeast');

    expect(response.statusCode).toBe(200);
    expect(response.body.region).toBe('canadaeast');
    expect(response.body.currencyCode).toBe('CAD');
    expect(response.body.suggestions).toEqual([
      { modelKey: 'gpt4.1', inputCadPerMillion: 2.8, outputCadPerMillion: 11.2 },
    ]);

    await request(app).get('/api/admin/azure-retail-prices?region=canadaeast');
    expect(axios.get).toHaveBeenCalledTimes(1);
  });

  it('follows NextPageLink until Azure stops paginating', async () => {
    axios.get
      .mockResolvedValueOnce({
        status: 200,
        data: {
          Items: [meter('gpt 4.1 Inp glbl Tokens', 0.0028)],
          NextPageLink: 'https://prices.azure.com/api/retail/prices?$skip=100',
        },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: { Items: [meter('gpt 4.1 Outp glbl Tokens', 0.0112)] },
      });

    const response = await request(createApp()).get(
      '/api/admin/azure-retail-prices?region=canadacentral',
    );

    expect(axios.get).toHaveBeenCalledTimes(2);
    expect(response.body.suggestions).toEqual([
      { modelKey: 'gpt4.1', inputCadPerMillion: 2.8, outputCadPerMillion: 11.2 },
    ]);
  });

  it('returns 502 when Azure responds with a non-success status', async () => {
    axios.get.mockResolvedValue({ status: 503, data: {} });

    const response = await request(createApp()).get('/api/admin/azure-retail-prices?region=westus');

    expect(response.statusCode).toBe(502);
    expect(response.body.error_code).toBe('AZURE_RETAIL_PRICES_UNAVAILABLE');
  });

  it('serves suggestions over a real HTTP listener', async () => {
    axios.get.mockResolvedValue({
      status: 200,
      data: { Items: [meter('o3 mini 0131 input glbl Tokens', 0.001)] },
    });

    const server = createApp().listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));

    try {
      const response = await request(server).get('/api/admin/azure-retail-prices?region=eastus');

      expect(response.statusCode).toBe(200);
      expect(response.body.suggestions).toEqual([
        { modelKey: 'o3mini0131', inputCadPerMillion: 1 },
      ]);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
