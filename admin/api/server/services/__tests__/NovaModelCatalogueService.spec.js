const express = require('express');
const request = require('supertest');
const axios = require('axios');
const fixture = require('../../../../packages/data-provider/src/__fixtures__/model-policy-catalogue.response.json');
const {
  getConfiguredNovaModels,
  getNovaEndpointsConfig,
  NovaModelCatalogueError,
  NovaModelClassificationError,
} = require('../NovaModelCatalogueService');
const {
  createNovaProxyAuthMiddleware,
  NOVA_PROXY_TOKEN_TTL_MS,
} = require('../../utils/novaProxyAuth');

describe('configured Nova models across the HTTP boundary', () => {
  const originalBaseUrl = process.env.NOVA_API_BASE_URL;
  let server;
  let responseBody;
  let endpointsBody;
  let status;
  let receivedHeaders;
  let generateToken;
  let app;

  beforeAll(async () => {
    const nova = express();
    nova.get('/api/endpoints', (req, res) => {
      receivedHeaders = req.headers;
      res.status(status).json(endpointsBody);
    });
    nova.get('/api/admin/model-policy/catalogue', (req, res) => {
      receivedHeaders = req.headers;
      res.status(status).json(responseBody);
    });
    await new Promise((resolve) => {
      server = nova.listen(0, '127.0.0.1', resolve);
    });
    process.env.NOVA_API_BASE_URL = 'http://127.0.0.1:' + server.address().port;
  });
  afterAll(async () => {
    if (originalBaseUrl === undefined) delete process.env.NOVA_API_BASE_URL;
    else process.env.NOVA_API_BASE_URL = originalBaseUrl;
    await new Promise((resolve) => server.close(resolve));
  });
  beforeEach(() => {
    responseBody = structuredClone(fixture);
    endpointsBody = { azureOpenAI: {}, agents: { allowedProviders: ['azureOpenAI'] } };
    status = 200;
    receivedHeaders = null;
    generateToken = jest.fn().mockResolvedValue('short-lived-token');
    app = express();
    app.use(express.json());
    app.use((req, res, next) => {
      req.authStrategy = req.get('test-strategy') ?? 'jwt';
      req.user = { id: 'verified-admin' };
      next();
    });
    app.use(createNovaProxyAuthMiddleware(generateToken));
    app.get('/endpoints', async (req, res, next) => {
      try {
        res.json(await getNovaEndpointsConfig(req));
      } catch (error) {
        next(error);
      }
    });
    app.all('/models', async (req, res, next) => {
      try {
        res.json(await getConfiguredNovaModels(req, req.body));
      } catch (error) {
        next(error);
      }
    });
    app.use((error, req, res, _next) => {
      let status = 500;
      if (error instanceof NovaModelCatalogueError) status = error.status;
      else if (error instanceof NovaModelClassificationError) status = 400;
      res.status(status).json({ failed: true });
    });
  });
  afterEach(() => jest.restoreAllMocks());

  it('returns only catalogue models, including unavailable deployments, deduplicated and sorted', async () => {
    const base = responseBody.catalogue.models[0];
    responseBody.catalogue.models.push(
      ...['gpt-6-sol', 'gpt-6-astra', 'gpt-6-luna', 'gpt-5.6-sol'].map((model) => ({
        ...base,
        id: 'azureOpenAI:' + model,
        model,
        availability: 'unavailable',
        availabilityReasonCode: 'model_not_deployed',
      })),
      { ...base, id: 'duplicate', model: 'gpt-6-sol' },
      ...['agents', 'assistants', 'azureAssistants'].map((endpoint) => ({
        ...base,
        id: endpoint,
        endpoint,
      })),
    );
    const result = await request(app)
      .get('/models')
      .set('authorization', 'Bearer app-token')
      .set('x-tenant-id', 'tenant-fixture')
      .expect(200);
    expect(result.body).toEqual({
      azureOpenAI: ['gpt-5.1', 'gpt-5.6-sol', 'gpt-6-astra', 'gpt-6-luna', 'gpt-6-sol'],
    });
    expect(receivedHeaders.authorization).toBe('Bearer app-token');
    expect(receivedHeaders['x-tenant-id']).toBe('tenant-fixture');
    expect(generateToken).not.toHaveBeenCalled();
  });

  it('exchanges OpenID identity for a short-lived application token', async () => {
    await request(app)
      .get('/models')
      .set('test-strategy', 'openidJwt')
      .set('authorization', 'Bearer identity-provider-token')
      .expect(200);
    expect(receivedHeaders.authorization).toBe('Bearer short-lived-token');
    expect(generateToken).toHaveBeenCalledWith({ id: 'verified-admin' }, NOVA_PROXY_TOKEN_TTL_MS);
  });

  it('does not contact Nova when token generation fails', async () => {
    generateToken.mockRejectedValueOnce(new Error('fixture failure'));
    await request(app).get('/models').set('test-strategy', 'openidJwt').expect(500);
    expect(receivedHeaders).toBeNull();
  });

  it.each([300, 304, 401, 403, 503])('preserves upstream status %s', async (upstreamStatus) => {
    status = upstreamStatus;
    const response = await request(app).get('/models').expect(upstreamStatus);
    if (upstreamStatus !== 304) expect(response.body).toEqual({ failed: true });
  });

  it('rejects malformed successful responses', async () => {
    responseBody = { models: ['untrusted'] };
    const response = await request(app).get('/models').expect(502);
    expect(response.body).toEqual({ failed: true });
  });

  it('fails closed on timeouts with a bounded request', async () => {
    const spy = jest.spyOn(axios, 'request').mockRejectedValueOnce(new Error('timeout'));
    await request(app).get('/models').expect(502);
    expect(spy).toHaveBeenCalledWith(expect.objectContaining({ timeout: 10000 }));
  });
  it('rejects Unclassified-only deployments granted to Protected B', async () => {
    const model = responseBody.catalogue.models[0];
    model.capabilities.classifications = ['unclassified'];
    const result = await request(app)
      .post('/models')
      .send({
        policies: {
          protected_b: { allowedModels: { [model.endpoint]: [model.model] } },
        },
      })
      .expect(400);
    expect(result.body).toEqual({ failed: true });
  });

  it('allows a model in its declared classification', async () => {
    const model = responseBody.catalogue.models[0];
    model.capabilities.classifications = ['unclassified'];
    const result = await request(app)
      .post('/models')
      .send({
        policies: {
          unclassified: { allowedModels: { [model.endpoint]: [model.model] } },
        },
      })
      .expect(200);
    expect(result.body[model.endpoint]).toContain(model.model);
  });

  it('preserves absent existing grants but rejects new unknown grants', async () => {
    const policies = { protected_b: { allowedModels: { azureOpenAI: ['legacy-hidden'] } } };
    await request(app).post('/models').send({ policies, existingPolicies: policies }).expect(200);
    const result = await request(app).post('/models').send({ policies }).expect(400);
    expect(result.body).toEqual({ failed: true });
  });
  it('loads Nova endpoint restrictions with translated OpenID identity', async () => {
    const result = await request(app)
      .get('/endpoints')
      .set('test-strategy', 'openidJwt')
      .expect(200);
    expect(result.body).toEqual(endpointsBody);
    expect(receivedHeaders.authorization).toBe('Bearer short-lived-token');
  });

  it('rejects malformed Nova endpoint restrictions', async () => {
    endpointsBody.agents.allowedProviders = 'azureOpenAI';
    const result = await request(app).get('/endpoints').expect(502);
    expect(result.body).toEqual({ failed: true });
  });

  it('excludes unavailable and misconfigured destinations for agent migration', async () => {
    for (const entry of responseBody.catalogue.models) entry.availability = 'unavailable';
    const result = await request(app).post('/models').send({ availableOnly: true }).expect(200);
    expect(result.body).toEqual({});
  });
});
