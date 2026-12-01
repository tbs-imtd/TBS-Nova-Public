jest.mock('ioredis', () => {
  const client = {
    on: jest.fn(),
    ping: jest.fn(async () => 'PONG'),
    status: 'ready',
  };
  const constructor = jest.fn(() => client);
  Object.assign(constructor, { Cluster: jest.fn() });

  return {
    __esModule: true,
    __mockClient: client,
    default: constructor,
  };
});

jest.mock('@keyv/redis', () => {
  const connect = jest.fn(async () => undefined);

  return {
    __mockConnect: connect,
    createClient: jest.fn(() => ({
      connect,
      on: jest.fn(),
      ping: jest.fn(async () => 'PONG'),
      scanIterator: jest.fn(),
      setMaxListeners: jest.fn(),
    })),
    createCluster: jest.fn(),
  };
});

jest.mock('@librechat/data-schemas', () => {
  const logger = {
    error: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
  };

  return {
    __mockLogger: logger,
    logger,
  };
});

jest.mock('../cacheConfig', () => ({
  cacheConfig: {
    GLOBAL_PREFIX_SEPARATOR: '::',
    REDIS_CA: undefined,
    REDIS_CONNECT_TIMEOUT: 1000,
    REDIS_ENABLE_OFFLINE_QUEUE: true,
    REDIS_KEY_PREFIX: 'test',
    REDIS_MAX_LISTENERS: 10,
    REDIS_PASSWORD: undefined,
    REDIS_PING_INTERVAL: 0,
    REDIS_RETRY_MAX_ATTEMPTS: 1,
    REDIS_RETRY_MAX_DELAY: 1000,
    REDIS_URI: 'redis://localhost:6379',
    REDIS_USERNAME: undefined,
    REDIS_USE_ALTERNATIVE_DNS_LOOKUP: false,
    USE_REDIS: true,
    USE_REDIS_CLUSTER: false,
  },
}));

import { awaitRedisReady } from '../redisClients';

interface MockIoredisClient {
  ping: jest.Mock<Promise<string>, []>;
}

interface MockLogger {
  error: jest.Mock;
  info: jest.Mock;
}

const { __mockClient: mockIoredisClient } = jest.requireMock('ioredis') as {
  __mockClient: MockIoredisClient;
};
const { __mockConnect: mockKeyvConnect } = jest.requireMock('@keyv/redis') as {
  __mockConnect: jest.Mock;
};
const { __mockLogger: mockLogger } = jest.requireMock('@librechat/data-schemas') as {
  __mockLogger: MockLogger;
};

describe('awaitRedisReady', () => {
  beforeEach(() => {
    mockIoredisClient.ping.mockReset();
    mockIoredisClient.ping.mockResolvedValue('PONG');
    mockLogger.error.mockClear();
    mockLogger.info.mockClear();
  });

  it('waits for both Redis clients before reporting readiness', async () => {
    await expect(awaitRedisReady()).resolves.toBeUndefined();

    expect(mockKeyvConnect).toHaveBeenCalledTimes(1);
    expect(mockIoredisClient.ping).toHaveBeenCalledTimes(1);
    expect(mockLogger.info).toHaveBeenCalledWith('Redis startup readiness check passed');
  });

  it('rejects startup when Redis cannot be reached', async () => {
    const error = new Error('Redis unavailable');
    mockIoredisClient.ping.mockRejectedValueOnce(error);

    await expect(awaitRedisReady()).rejects.toBe(error);
    expect(mockLogger.error).toHaveBeenCalledWith('Redis startup readiness check failed:', error);
  });
});
