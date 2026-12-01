const express = require('express');
const contract = require('../../../../packages/data-provider/src/__fixtures__/guardrail-reviewer-eligibility.contract.json');

jest.mock('~/cache', () => ({
  getLogStores: jest.fn(() => ({ get: jest.fn(), set: jest.fn(), delete: jest.fn() })),
}));
jest.mock('~/models/ProtectedBConfig', () => ({ findOne: jest.fn(), findOneAndUpdate: jest.fn() }));
jest.mock('~/server/controllers/ModelController', () => ({ getModelsConfig: jest.fn() }));
jest.mock('~/server/services/Config', () => ({
  getAppConfig: jest.fn(),
  getCachedTools: jest.fn(),
}));

const { NovaModelCatalogueError } = require('../NovaModelCatalogueService');
const {
  getGuardrailReviewerModelOptions,
  getIneligibleGuardrailReviewerClassifications,
} = require('../ProtectedBService');

const classifications = ['unclassified', 'protected_b'];

/**
 * Nova computes each case's `expected` options with its runtime reviewer check (Nova's
 * `GuardrailReviewerOptions.spec.js` runs the same fixture). Here the Admin Center must list
 * exactly those options and its PUT predicate must accept exactly those ids, rejecting every other
 * catalogue id: duplicates, wrong classification, revoked grants and unsupported models.
 */
describe('guardrail reviewer options from Nova', () => {
  const originalBaseUrl = process.env.NOVA_API_BASE_URL;
  let server;
  let status;
  let body;
  let receivedHeaders;
  const req = { get: (name) => (name === 'authorization' ? 'Bearer admin-token' : undefined) };

  beforeAll(async () => {
    const nova = express();
    nova.get('/api/admin/model-policy/guardrail-reviewer-options', (request, res) => {
      receivedHeaders = request.headers;
      res.status(status).json(body);
    });
    await new Promise((resolve) => {
      server = nova.listen(0, '127.0.0.1', resolve);
    });
    process.env.NOVA_API_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  });

  afterAll(async () => {
    process.env.NOVA_API_BASE_URL = originalBaseUrl;
    await new Promise((resolve) => server.close(resolve));
  });

  beforeEach(() => {
    status = 200;
    body = undefined;
    receivedHeaders = undefined;
  });

  it.each(contract.cases.map((testCase) => [testCase.name, testCase]))(
    '%s',
    async (_name, testCase) => {
      body = { options: testCase.expected };

      const options = await getGuardrailReviewerModelOptions(req);

      expect(options).toEqual(testCase.expected);
      expect(receivedHeaders.authorization).toBe('Bearer admin-token');
      for (const classification of classifications) {
        const listed = new Set(testCase.expected[classification].map(({ id }) => id));
        for (const { id } of testCase.catalogue) {
          const models = { unclassified: null, protected_b: null, [classification]: id };
          expect(getIneligibleGuardrailReviewerClassifications(models, options)).toEqual(
            listed.has(id) ? [] : [classification],
          );
        }
      }
    },
  );

  it.each([
    ['a Nova version without the endpoint', 404, { message: 'Not Found' }],
    ['Nova unable to decide', 503, { error_code: 'GUARDRAIL_REVIEWER_OPTIONS_UNAVAILABLE' }],
    [
      'an ambiguous listed id',
      200,
      {
        options: {
          unclassified: [
            { id: 'dup', label: 'One' },
            { id: 'dup', label: 'Two' },
          ],
          protected_b: [],
        },
      },
    ],
    ['a missing classification', 200, { options: { unclassified: [] } }],
  ])('treats %s as unknown eligibility', async (_name, responseStatus, responseBody) => {
    status = responseStatus;
    body = responseBody;

    await expect(getGuardrailReviewerModelOptions(req)).rejects.toBeInstanceOf(
      NovaModelCatalogueError,
    );
  });
});
