const mockCacheStore = {
  get: jest.fn(),
  set: jest.fn(),
};
const mockTransactionAggregate = jest.fn();
const mockServiceUsageAggregate = jest.fn();
const mockUserAggregate = jest.fn();
const mockCountDocuments = jest.fn();

process.env.ADMIN_OVERVIEW_CACHE_ENABLED = 'true';

jest.mock('@librechat/data-schemas', () => ({
  logger: {
    info: jest.fn(),
    warn: jest.fn(),
  },
  scopedCacheKey: (key) => `tenant-a:${key}`,
}));
jest.mock('~/cache', () => ({
  getLogStores: () => mockCacheStore,
}));
jest.mock('~/db/models', () => ({
  Transaction: {
    aggregate: (...args) => mockTransactionAggregate(...args),
  },
  ServiceUsageEvent: {
    aggregate: (...args) => mockServiceUsageAggregate(...args),
  },
  User: {
    aggregate: (...args) => mockUserAggregate(...args),
    countDocuments: (...args) => mockCountDocuments(...args),
  },
  Agent: {
    find: jest.fn(),
  },
}));

const {
  getAdminOverview,
  inFlightOverviewRequests,
} = require('~/server/services/AdminOverviewService');

const createDeferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((promiseResolve, promiseReject) => {
    resolve = promiseResolve;
    reject = promiseReject;
  });
  return { promise, reject, resolve };
};

const createBlockingCursor = (deferred, error) => ({
  close: jest.fn().mockResolvedValue(undefined),
  [Symbol.asyncIterator]() {
    return {
      next: async () => {
        await deferred.promise;
        if (error) {
          throw error;
        }
        return { done: true };
      },
    };
  },
});

const prepareLiveQuery = (cursor) => {
  mockTransactionAggregate
    .mockReturnValueOnce({
      cursor: jest.fn(() => cursor),
    })
    .mockResolvedValueOnce([]);
  mockCountDocuments.mockReturnValue({
    setOptions: jest.fn().mockResolvedValue(0),
  });
  mockServiceUsageAggregate.mockResolvedValue([]);
  mockUserAggregate.mockResolvedValue([]);
};

describe('AdminOverviewService cache and request coalescing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    inFlightOverviewRequests.clear();
    mockCacheStore.get.mockResolvedValue(null);
    mockCacheStore.set.mockResolvedValue(true);
  });

  afterAll(() => {
    delete process.env.ADMIN_OVERVIEW_CACHE_ENABLED;
  });

  it('coalesces identical live requests and caches only the completed response', async () => {
    const deferred = createDeferred();
    prepareLiveQuery(createBlockingCursor(deferred));

    const first = getAdminOverview(
      { startDate: '2026-08-20', endDate: '2026-08-26' },
      new Date('2026-08-26T16:00:00.000Z'),
    );
    const second = getAdminOverview(
      { startDate: '2026-08-20', endDate: '2026-08-26' },
      new Date('2026-08-26T16:00:00.000Z'),
    );
    await Promise.resolve();
    await Promise.resolve();

    expect(mockTransactionAggregate).toHaveBeenCalledTimes(1);

    deferred.resolve();
    const [firstResult, secondResult] = await Promise.all([first, second]);

    expect(firstResult).toEqual(secondResult);
    expect(mockTransactionAggregate).toHaveBeenCalledTimes(2);
    expect(mockCacheStore.set).toHaveBeenCalledTimes(1);
    expect(inFlightOverviewRequests).toHaveProperty('size', 0);
  });

  it('returns a tenant-scoped cache hit without querying MongoDB', async () => {
    const cached = { summary: { totalInteractions: 42 } };
    mockCacheStore.get.mockResolvedValue(cached);

    await expect(
      getAdminOverview(
        { startDate: '2026-08-20', endDate: '2026-08-26' },
        new Date('2026-08-26T16:00:00.000Z'),
      ),
    ).resolves.toBe(cached);

    expect(mockCacheStore.get.mock.calls[0][0]).toContain(
      'tenant-a:admin_overview:v1:2026-08-20:2026-08-26',
    );
    expect(mockTransactionAggregate).not.toHaveBeenCalled();
  });

  it('isolates caller aborts while another subscriber still needs the result', async () => {
    const deferred = createDeferred();
    prepareLiveQuery(createBlockingCursor(deferred));
    const firstController = new AbortController();
    const secondController = new AbortController();

    const first = getAdminOverview(
      { startDate: '2026-08-20', endDate: '2026-08-26' },
      new Date('2026-08-26T16:00:00.000Z'),
      firstController.signal,
    );
    const second = getAdminOverview(
      { startDate: '2026-08-20', endDate: '2026-08-26' },
      new Date('2026-08-26T16:00:00.000Z'),
      secondController.signal,
    );
    await Promise.resolve();
    await Promise.resolve();
    firstController.abort();

    await expect(first).rejects.toMatchObject({ name: 'AbortError', code: 'ABORT_ERR' });
    deferred.resolve();
    await expect(second).resolves.toEqual(expect.objectContaining({ summary: expect.any(Object) }));
    expect(mockCacheStore.set).toHaveBeenCalledTimes(1);
  });

  it('does not cache failed analytics computations', async () => {
    const deferred = createDeferred();
    const failure = new Error('aggregate failed');
    prepareLiveQuery(createBlockingCursor(deferred, failure));

    const pending = getAdminOverview(
      { startDate: '2026-08-20', endDate: '2026-08-26' },
      new Date('2026-08-26T16:00:00.000Z'),
    );
    deferred.resolve();

    await expect(pending).rejects.toBe(failure);
    expect(mockCacheStore.set).not.toHaveBeenCalled();
    expect(inFlightOverviewRequests).toHaveProperty('size', 0);
  });
});
