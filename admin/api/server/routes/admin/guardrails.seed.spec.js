const { MongoClient, ObjectId } = require('mongodb');
const { MongoMemoryServer } = require('mongodb-memory-server');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  seedGuardrailMonitoring,
  runSeedCommand,
} = require('../../../../config/seed-guardrail-monitoring');

let server;
let client;
let uri;
let db;
const tenantId = 'fixture-tenant';
const now = new Date('2026-11-13T16:00:00.000Z');
beforeAll(async () => {
  server = await MongoMemoryServer.create();
  uri = server.getUri();
  client = await MongoClient.connect(uri);
  db = client.db();
});
afterAll(async () => {
  await client?.close();
  await server?.stop();
});
beforeEach(async () => {
  await db.dropDatabase();
});

it('seeds repeatable content-free history, preserves real data and removes only its fixtures', async () => {
  const administrator = { _id: new ObjectId(), name: 'Existing administrator', role: 'ADMIN' };
  const realEvent = {
    tenantId,
    userId: administrator._id.toHexString(),
    eventId: 'existing-event',
  };
  await db.collection('users').insertOne(administrator);
  await db.collection('guardrail_blocks').insertOne(realEvent);
  const first = await seedGuardrailMonitoring({ uri, tenantId, now });
  expect(first.users).toBe(32);
  expect(first.historyDays).toBe(90);
  expect(first.events).toBeGreaterThan(1000);
  const second = await seedGuardrailMonitoring({ uri, tenantId, now });
  expect(second).toEqual(first);
  expect(await db.collection('users').countDocuments()).toBe(33);
  expect(await db.collection('guardrail_blocks').countDocuments()).toBe(first.events + 1);
  const sampleUsers = await db.collection('users').find({ tenantId }).toArray();
  expect(sampleUsers.every((user) => !user.password && user.role === 'USER')).toBe(true);
  const sample = await db
    .collection('guardrail_blocks')
    .findOne({ eventId: { $ne: 'existing-event' } });
  expect(Object.keys(sample).sort()).toEqual([
    '_id',
    'eventId',
    'occurredAt',
    'rules',
    'tenantId',
    'userId',
  ]);
  expect(sample.occurredAt.getTime()).toBeLessThanOrEqual(now.getTime());
  await seedGuardrailMonitoring({ uri, tenantId, remove: true });
  expect(await db.collection('users').find({}).toArray()).toEqual([administrator]);
  expect(await db.collection('guardrail_blocks').countDocuments()).toBe(1);
  expect(
    await db.collection('guardrail_blocks').findOne({ eventId: 'existing-event' }),
  ).toMatchObject(realEvent);
});

it('fails closed for remote databases, missing scope and conflicting identities before deletion', async () => {
  await expect(
    seedGuardrailMonitoring({ uri: 'mongodb://remote.example.invalid/preview', tenantId }),
  ).rejects.toThrow('loopback');
  await expect(seedGuardrailMonitoring({ uri })).rejects.toThrow('GUARDRAILS_TENANT_ID');
  await seedGuardrailMonitoring({ uri, tenantId, now });
  const sample = await db.collection('users').findOne({ tenantId });
  await db
    .collection('users')
    .updateOne({ _id: sample._id }, { $set: { password: 'synthetic-test-hash' } });
  await expect(seedGuardrailMonitoring({ uri, tenantId, remove: true })).rejects.toThrow(
    'conflicts',
  );
  await db.collection('users').updateOne({ _id: sample._id }, { $unset: { password: '' } });
  await db
    .collection('users')
    .updateOne({ _id: sample._id }, { $set: { email: 'existing@example.invalid' } });
  const count = await db.collection('guardrail_blocks').countDocuments();
  await expect(seedGuardrailMonitoring({ uri, tenantId, remove: true })).rejects.toThrow(
    'conflicts',
  );
  expect(await db.collection('guardrail_blocks').countDocuments()).toBe(count);
});

it('reports seed, removal and configuration failures in both languages without credentials', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'guardrails-seed-test-'));
  const envFile = path.join(directory, '.env');
  const log = jest.fn();
  const error = jest.fn();
  try {
    fs.writeFileSync(envFile, `MONGO_URI=${uri}\nGUARDRAILS_TENANT_ID=${tenantId}\n`);
    expect(await runSeedCommand({ envFile, log, error })).toBe(0);
    expect(log.mock.calls[0][0]).toContain('Seeded');
    expect(log.mock.calls[0][0]).toContain('Création');
    expect(await runSeedCommand({ envFile, remove: true, log, error })).toBe(0);
    expect(log.mock.calls[1][0]).toContain('Removed');
    expect(log.mock.calls[1][0]).toContain('supprimés');
    fs.writeFileSync(envFile, 'MONGO_URI=mongodb://private:credential@remote.invalid/fixture\n');
    expect(await runSeedCommand({ envFile, log, error })).toBe(1);
    expect(error.mock.calls[0][0]).toContain('setup failed');
    expect(error.mock.calls[0][0]).toContain('a échoué');
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/private|credential@/);
    fs.unlinkSync(envFile);
    expect(await runSeedCommand({ envFile, log, error })).toBe(1);
    expect(error).toHaveBeenCalledTimes(2);
  } finally {
    if (fs.existsSync(envFile)) fs.unlinkSync(envFile);
    fs.rmdirSync(directory);
  }
});
