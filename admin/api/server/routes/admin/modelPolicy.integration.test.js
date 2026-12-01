const express = require('express');
const request = require('supertest');
const catalogueFixture = require('../../../../packages/data-provider/src/__fixtures__/model-policy-catalogue.response.json');

describe('admin model policy cross-service transport', () => {
  const originalNovaApiBaseUrl = process.env.NOVA_API_BASE_URL;
  let novaServer;
  let forwardedAuthorization;

  beforeAll(async () => {
    const novaApp = express();
    novaApp.get('/api/admin/model-policy/catalogue', (req, res) => {
      forwardedAuthorization = req.get('authorization');
      res.status(200).json(catalogueFixture);
    });

    await new Promise((resolve) => {
      novaServer = novaApp.listen(0, '127.0.0.1', resolve);
    });
    const address = novaServer.address();
    if (!address || typeof address === 'string') {
      throw new Error('Failed to bind the bounded Nova contract service');
    }
    process.env.NOVA_API_BASE_URL = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    if (originalNovaApiBaseUrl === undefined) {
      delete process.env.NOVA_API_BASE_URL;
    } else {
      process.env.NOVA_API_BASE_URL = originalNovaApiBaseUrl;
    }
    await new Promise((resolve, reject) => {
      novaServer.close((error) => (error ? reject(error) : resolve()));
    });
  });

  it('passes the signed-in operator identity through the real HTTP proxy boundary', async () => {
    const modelPolicyRouter = require('./modelPolicy');
    const adminApp = express();
    adminApp.use('/api/admin/model-policy', modelPolicyRouter);

    const response = await request(adminApp)
      .get('/api/admin/model-policy/catalogue')
      .set('authorization', 'Bearer bounded-smoke-token')
      .expect(200);

    expect(forwardedAuthorization).toBe('Bearer bounded-smoke-token');
    expect(response.body).toEqual(catalogueFixture);
  });
});
