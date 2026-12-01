import { CacheKeys, Time } from 'librechat-data-provider';

const mockRedisSet = jest.fn();
const mockKeyvRedisClient = {
  connect: jest.fn(),
  isOpen: true,
  on: jest.fn(),
  options: {},
  scanIterator: jest.fn(),
  set: mockRedisSet,
};

jest.mock('../../redisClients', () => ({
  keyvRedisClient: mockKeyvRedisClient,
  ioredisClient: null,
}));

jest.mock('../../redisUtils', () => ({
  batchDeleteKeys: jest.fn(),
  scanKeys: jest.fn(),
}));

jest.mock('../../cacheConfig', () => ({
  cacheConfig: {
    FORCED_IN_MEMORY_CACHE_NAMESPACES: [],
    GLOBAL_PREFIX_SEPARATOR: '>>',
    REDIS_KEY_PREFIX: 'nova',
  },
}));

jest.mock('@librechat/data-schemas', () => ({
  logger: {
    error: jest.fn(),
    warn: jest.fn(),
    debug: jest.fn(),
  },
}));

describe('setCacheValueIfAbsent', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses an atomic Redis NX write and reports whether the fill won', async () => {
    mockRedisSet.mockResolvedValueOnce('OK').mockResolvedValueOnce(null);
    const { setCacheValueIfAbsent, standardCache } = await import('../../cacheFactory');
    const cache = standardCache(CacheKeys.MODEL_POLICY, Time.FIVE_MINUTES);

    await expect(
      setCacheValueIfAbsent(cache, 'published-global:tenant-a', { version: 3 }, Time.FIVE_MINUTES),
    ).resolves.toBe(true);
    await expect(
      setCacheValueIfAbsent(cache, 'published-global:tenant-a', { version: 2 }, Time.FIVE_MINUTES),
    ).resolves.toBe(false);

    expect(mockRedisSet).toHaveBeenNthCalledWith(
      1,
      `nova>>${CacheKeys.MODEL_POLICY}:published-global:tenant-a`,
      expect.stringContaining('"version":3'),
      { NX: true, PX: Time.FIVE_MINUTES },
    );
    expect(mockRedisSet).toHaveBeenNthCalledWith(
      2,
      `nova>>${CacheKeys.MODEL_POLICY}:published-global:tenant-a`,
      expect.stringContaining('"version":2'),
      { NX: true, PX: Time.FIVE_MINUTES },
    );
  });
});
