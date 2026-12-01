import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createSecurityLogModel, createSecurityLogStore } from './securityLog';
import type { SecurityLogRecord } from './securityLog';

describe('durable security outbox', () => {
  let server: MongoMemoryServer;
  const model = createSecurityLogModel(mongoose);
  const store = createSecurityLogStore(model);
  const record: SecurityLogRecord = {
    EventTime: new Date().toISOString(),
    LogLevel: 'INFO',
    EventID: '2001',
    ApplicationID: 'Nova',
    SourceIP: '',
    XForwardedforIP: '',
    CorrelationID: '',
    SourceUserID: '',
    TargetUserID: '',
    EventStatus: 'SUCCESS',
    EventAction: '',
    EventText: '{}',
  };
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

  it('atomically leases across replicas and refuses another destination', async () => {
    await store.enqueue('event-1', 'destination-a', record);
    expect(await store.claim('destination-b', 'wrong')).toBeNull();
    const results = await Promise.all([
      store.claim('destination-a', 'one'),
      store.claim('destination-a', 'two'),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
    await store.acknowledge('event-1', 'wrong');
    expect(await model.countDocuments()).toBe(1);
    await store.acknowledge('event-1', results.find(Boolean)!.leaseOwner);
    expect(await model.countDocuments()).toBe(0);
  });

  it('recovers expired leases with the original payload after a worker restart', async () => {
    await store.enqueue('event-1', 'a', record);
    const claimed = await store.claim('a', 'crashed');
    const restarted = createSecurityLogStore(model);
    const recovered = await restarted.claim('a', 'new', new Date(+claimed!.leaseUntil + 1));
    expect(recovered?.record).toEqual(record);
    expect(recovered?.attempts).toBe(2);
  });

  it('retains dead letters and replays only the selected destination', async () => {
    for (const destination of ['a', 'b']) {
      await store.enqueue(destination, destination, record);
      await store.claim(destination, 'worker');
      await store.release(destination, 'worker', new Date(), 'HTTP_400', true);
    }
    expect((await store.stats()).dead).toBe(2);
    await store.replay('a');
    expect(await store.claim('b', 'worker')).toBeNull();
    expect(await store.claim('a', 'worker')).not.toBeNull();
    expect(model.schema.indexes().some(([, options]) => options.expireAfterSeconds != null)).toBe(
      false,
    );
  });
});
