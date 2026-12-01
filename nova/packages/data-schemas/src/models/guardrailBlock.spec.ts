import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createGuardrailBlockModel } from './guardrailBlock';
import { tenantStorage } from '../config/tenantContext';

const Model = createGuardrailBlockModel(mongoose);
let server: MongoMemoryServer;
beforeAll(async () => {
  server = await MongoMemoryServer.create();
  await mongoose.connect(server.getUri());
  await Model.createIndexes();
}, 120000);
afterAll(async () => {
  await mongoose.disconnect();
  await server?.stop();
});

it('deduplicates incidents per tenant and rejects content or arbitrary rule names', async () => {
  const record = {
    tenantId: 'a',
    userId: 'user',
    eventId: randomUUID(),
    occurredAt: new Date(),
    rules: ['jailbreak'],
  };
  await tenantStorage.run({ tenantId: 'a' }, async () => {
    await Model.updateOne(
      { tenantId: 'a', eventId: record.eventId },
      { $setOnInsert: record },
      { upsert: true, runValidators: true, maxTimeMS: 2000, timeoutMS: 2000 },
    );
    await Model.updateOne(
      { tenantId: 'a', eventId: record.eventId },
      { $setOnInsert: record },
      { upsert: true, runValidators: true, maxTimeMS: 2000, timeoutMS: 2000 },
    );
    expect(await Model.countDocuments({})).toBe(1);
    await expect(
      Model.create({ ...record, eventId: randomUUID(), prompt: 'private' }),
    ).rejects.toThrow();
    await expect(
      Model.create({ ...record, eventId: randomUUID(), rules: ['private content'] }),
    ).rejects.toThrow();
  });
  await tenantStorage.run({ tenantId: 'b' }, async () => {
    expect(await Model.countDocuments({})).toBe(0);
    await Model.create({ ...record, tenantId: 'b' });
    expect(await Model.countDocuments({})).toBe(1);
  });
  expect(Model.schema.indexes()).toContainEqual([
    { occurredAt: 1 },
    expect.objectContaining({ expireAfterSeconds: 365 * 86400 }),
  ]);
});
