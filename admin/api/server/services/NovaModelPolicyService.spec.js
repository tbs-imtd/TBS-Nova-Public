const catalogueFixture = require('../../../packages/data-provider/src/__fixtures__/model-policy-catalogue.response.json');
const { tenantStorage } = require('@librechat/data-schemas');

const mockCache = new Map();
const mockRequest = jest.fn();

jest.mock('axios', () => ({
  request: (...args) => mockRequest(...args),
}));

jest.mock('~/cache', () => ({
  getLogStores: jest.fn(() => ({
    get: async (key) => mockCache.get(key),
    set: async (key, value) => {
      mockCache.set(key, value);
    },
    delete: async (key) => mockCache.delete(key),
  })),
}));

const {
  getPublishedModelPolicy,
  invalidatePublishedModelPolicyCache,
  resolveAssignmentConfig,
  resolveAssignmentModel,
} = require('./NovaModelPolicyService');

const publishedPolicyResponse = {
  draft: null,
  published: {
    schemaVersion: 1,
    status: 'published',
    scope: { kind: 'global', key: 'global' },
    version: 3,
    catalogueVersion: catalogueFixture.catalogue.catalogueVersion,
    changeSummary: 'Initial policy',
    assignments: catalogueFixture.catalogue.fallbackAssignments,
    billing: [],
    createdBy: { id: 'admin-1' },
    createdAt: '2026-08-07T12:00:00.000Z',
    updatedBy: { id: 'admin-1' },
    updatedAt: '2026-08-07T12:00:00.000Z',
    publishedBy: { id: 'admin-1' },
    publishedAt: '2026-08-07T12:00:00.000Z',
  },
};

const respondWith = ({ stateStatus = 200, catalogueStatus = 200 } = {}) => {
  mockRequest.mockImplementation(async ({ url }) => {
    if (url.endsWith('/state')) {
      return { status: stateStatus, data: publishedPolicyResponse };
    }
    return { status: catalogueStatus, data: catalogueFixture };
  });
};

const req = { get: () => undefined };
const createTenantRequest = (tenantId) => ({
  get: (header) => (header === 'x-tenant-id' ? tenantId : undefined),
});
const runForTenant = (tenantId, callback) => tenantStorage.run({ tenantId }, callback);

describe('NovaModelPolicyService', () => {
  beforeEach(() => {
    mockCache.clear();
    mockRequest.mockReset();
  });

  test('maps assignment model ids to the catalogue endpoint and model', async () => {
    respondWith();

    const policy = await getPublishedModelPolicy({ req });

    expect(policy.resolved).toBe(true);
    expect(resolveAssignmentModel(policy, 'agent_builder_describe')).toEqual({
      provider: 'azureOpenAI',
      model: 'gpt-5.1',
    });
    expect(resolveAssignmentModel(policy, 'work_default')).toEqual({
      provider: 'azureOpenAI',
      model: 'gpt-5.1',
    });
    expect(resolveAssignmentConfig(policy, 'agent_builder_describe')).toMatchObject({
      provider: 'azureOpenAI',
      model: 'gpt-5.1',
      preset: { reasoningEffort: 'low' },
    });
  });

  test('returns an unresolved policy when Nova rejects the request', async () => {
    respondWith({ stateStatus: 403 });

    const policy = await getPublishedModelPolicy({ req });

    expect(policy.resolved).toBe(false);
    expect(resolveAssignmentModel(policy, 'agent_translation')).toEqual({
      provider: '',
      model: '',
    });
  });

  test('returns an unresolved policy when the Nova request throws', async () => {
    mockRequest.mockRejectedValue(new Error('ECONNREFUSED'));

    await expect(getPublishedModelPolicy({ req })).resolves.toMatchObject({ resolved: false });
  });

  test('serves repeated reads from cache until invalidated', async () => {
    respondWith();

    await getPublishedModelPolicy({ req });
    await getPublishedModelPolicy({ req });
    expect(mockRequest).toHaveBeenCalledTimes(2);

    await invalidatePublishedModelPolicyCache();
    await getPublishedModelPolicy({ req });
    expect(mockRequest).toHaveBeenCalledTimes(4);
  });

  test('isolates resolved policy cache entries by tenant', async () => {
    respondWith();

    await runForTenant('tenant-a', () =>
      getPublishedModelPolicy({ req: createTenantRequest('tenant-a') }),
    );
    await runForTenant('tenant-b', () =>
      getPublishedModelPolicy({ req: createTenantRequest('tenant-b') }),
    );
    await runForTenant('tenant-a', () =>
      getPublishedModelPolicy({ req: createTenantRequest('tenant-a') }),
    );

    expect(mockRequest).toHaveBeenCalledTimes(4);
    expect([...mockCache.keys()].sort()).toEqual([
      'nova:published-model-policy:tenant-a',
      'nova:published-model-policy:tenant-b',
    ]);
  });

  test('does not let one tenant unresolved result poison another tenant', async () => {
    mockRequest.mockImplementation(async ({ headers, url }) => {
      if (headers['x-tenant-id'] === 'tenant-a' && url.endsWith('/state')) {
        return { status: 403, data: {} };
      }
      if (url.endsWith('/state')) {
        return { status: 200, data: publishedPolicyResponse };
      }
      return { status: 200, data: catalogueFixture };
    });

    const tenantAPolicy = await runForTenant('tenant-a', () =>
      getPublishedModelPolicy({ req: createTenantRequest('tenant-a') }),
    );
    const tenantBPolicy = await runForTenant('tenant-b', () =>
      getPublishedModelPolicy({ req: createTenantRequest('tenant-b') }),
    );

    expect(tenantAPolicy.resolved).toBe(false);
    expect(tenantBPolicy.resolved).toBe(true);
  });

  test('invalidates only the active tenant policy cache entry', async () => {
    respondWith();
    await runForTenant('tenant-a', () =>
      getPublishedModelPolicy({ req: createTenantRequest('tenant-a') }),
    );
    await runForTenant('tenant-b', () =>
      getPublishedModelPolicy({ req: createTenantRequest('tenant-b') }),
    );

    await runForTenant('tenant-a', () => invalidatePublishedModelPolicyCache());

    expect(mockCache.has('nova:published-model-policy:tenant-a')).toBe(false);
    expect(mockCache.has('nova:published-model-policy:tenant-b')).toBe(true);
  });

  test('uses the existing base cache key without tenant context', async () => {
    respondWith();

    await getPublishedModelPolicy({ req });

    expect(mockCache.has('nova:published-model-policy')).toBe(true);
  });

  test('resolves nothing for an assignment key absent from the published policy', async () => {
    respondWith();
    const policy = await getPublishedModelPolicy({ req });

    expect(resolveAssignmentModel(policy, 'not_a_real_key')).toEqual({ provider: '', model: '' });
  });
});
