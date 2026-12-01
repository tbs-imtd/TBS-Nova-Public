import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createSecurityLogModel, createSecurityLogStore } from '@librechat/data-schemas';
import {
  createSecurityLogService,
  createSecurityLogTransport,
  securityLogMetrics,
} from './service';
import { ManagedIdentityCredential } from '@azure/identity';
import { LogsIngestionClient } from '@azure/monitor-ingestion';
import { readSecurityLogConfig } from './config';

jest.mock('@azure/identity', () => ({ ManagedIdentityCredential: jest.fn() }));
jest.mock('@azure/monitor-ingestion', () => ({ LogsIngestionClient: jest.fn() }));

describe('security log delivery', () => {
  let server: MongoMemoryServer;
  const model = createSecurityLogModel(mongoose);
  const store = createSecurityLogStore(model);
  const config = readSecurityLogConfig({
    SECURITY_LOGS_ENABLED: 'true',
    DCREndpoint: 'https://nova.canadacentral-1.ingest.monitor.azure.com',
    DCRRuleId: `dcr-${'a'.repeat(32)}`,
    DCRStreamName: 'Custom-AppLogs_CL',
  })!;
  beforeAll(async () => {
    server = await MongoMemoryServer.create();
    await mongoose.connect(server.getUri());
    await model.init();
  });
  afterAll(async () => {
    await mongoose.disconnect();
    await server?.stop();
  });
  beforeEach(async () => {
    await model.deleteMany({});
  });

  it('uses only managed identity, with an optional explicit client ID', () => {
    const credential = jest.mocked(ManagedIdentityCredential);
    credential.mockClear();
    createSecurityLogTransport(config);
    expect(credential).toHaveBeenLastCalledWith();
    const clientId = '12345678-1234-1234-1234-123456789012';
    createSecurityLogTransport({ ...config, clientId });
    expect(credential).toHaveBeenLastCalledWith({ clientId });
    expect(LogsIngestionClient).toHaveBeenCalledWith(config.endpoint, expect.anything(), {
      retryOptions: { maxRetries: 0 },
    });
  });

  it('delivers persisted events independently of developer telemetry', async () => {
    const upload = jest.fn().mockResolvedValue(undefined);
    const service = createSecurityLogService(config, store, { upload });
    await service.enqueue({ eventName: 'audit.auth.login_succeeded' });
    const before = await model.findOne().lean();
    const restarted = createSecurityLogService(config, store, { upload });
    await restarted.tick();
    expect(upload).toHaveBeenCalledWith([before!.record]);
    expect(await model.countDocuments()).toBe(0);
  });

  it('retains throttled events and honors Retry-After beyond the backoff cap', async () => {
    const upload = jest
      .fn()
      .mockRejectedValue({ statusCode: 429, response: { headers: { get: () => '600' } } });
    const service = createSecurityLogService(config, store, { upload });
    await service.enqueue({ eventName: 'audit.access.denied', outcome: 'rejected' });
    const now = Date.now();
    await service.tick();
    const event = await model.findOne().lean();
    expect(event?.state).toBe('pending');
    expect(+event!.availableAt).toBeGreaterThanOrEqual(now + 600_000);
    await service.tick();
    expect(upload).toHaveBeenCalledTimes(1);
  });

  it('isolates poison records without deleting valid records in the batch', async () => {
    const upload = jest
      .fn()
      .mockRejectedValueOnce({ statusCode: 400 })
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce({ statusCode: 400 });
    const service = createSecurityLogService(config, store, { upload });
    await service.enqueue({ eventName: 'audit.auth.login_succeeded' });
    await service.enqueue({ eventName: 'audit.auth.login_failed' });
    await service.tick();
    expect(await model.countDocuments()).toBe(2);
    await service.tick();
    await service.tick();
    expect(await model.countDocuments()).toBe(1);
    expect((await model.findOne().lean())?.state).toBe('dead');
  });

  it('keeps application operations available when persistence fails', async () => {
    const previous = securityLogMetrics.enqueueFailures;
    jest.spyOn(store, 'enqueue').mockRejectedValueOnce(new Error('secret-canary'));
    const service = createSecurityLogService(config, store, { upload: jest.fn() });
    await expect(
      service.enqueue({ eventName: 'audit.auth.login_failed' }),
    ).resolves.toBeUndefined();
    expect(securityLogMetrics.enqueueFailures).toBe(previous + 1);
  });
});
