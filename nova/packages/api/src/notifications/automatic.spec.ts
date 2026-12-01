import mongoose from 'mongoose';
import { createModels, tenantStorage } from '@librechat/data-schemas';
import { MongoMemoryServer } from 'mongodb-memory-server';

import type { TNotification } from 'librechat-data-provider';

import { createAutomaticReleaseService, RELEASE_CLAIM_MS } from './automatic';

let mongo: MongoMemoryServer;
const { NotificationReleaseState: states } = createModels(mongoose);
const userId = new mongoose.Types.ObjectId().toString();
let time = new Date('2026-10-28T12:00:00Z');
const older: TNotification = {
  id: new mongoose.Types.ObjectId().toString(),
  status: 'published',
  type: 'release_note',
  source: 'admin',
  delivery: 'broadcast',
  version: '1',
  autoShow: true,
  titleEn: 'Release',
  titleFr: 'Version',
  bodyEn: 'Demo',
  bodyFr: 'Démo',
  publishedAt: '2026-10-27T12:00:00.000Z',
  scheduledFor: null,
  expiresAt: null,
  recipientUserId: null,
  eventKey: null,
  resourceType: null,
  resourceId: null,
  actorUserId: null,
  actionPath: null,
  createdBy: null,
  updatedBy: null,
  createdAt: '2026-10-27T12:00:00.000Z',
  updatedAt: '2026-10-27T12:00:00.000Z',
  isRead: false,
  readAt: null,
};
const newer = {
  ...older,
  id: new mongoose.Types.ObjectId().toString(),
  publishedAt: '2026-10-28T10:00:00.000Z',
};
let notes: TNotification[];
const service = createAutomaticReleaseService({
  states,
  latest: async () => notes[0] ?? null,
  visible: async (_userId, id) => notes.find((note) => note.id === id) ?? null,
  now: () => time,
});

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri(), { autoIndex: false, autoCreate: false });
  await states.init();
});
beforeEach(async () => {
  await states.deleteMany({});
  notes = [newer, older];
  time = new Date('2026-10-28T12:00:00Z');
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongo.stop();
});

it('atomically admits only one simultaneous device and recovers an abandoned lease', async () => {
  const results = await Promise.all([
    service.claim(userId, newer.id),
    service.claim(userId, newer.id),
  ]);
  expect(results.filter(Boolean)).toHaveLength(1);
  expect(
    (await states.collection.indexes()).some(
      (index) => index.unique === true && index.key.userId === 1,
    ),
  ).toBe(true);
  expect(await service.candidate(userId)).toEqual(newer);
  time = new Date(time.getTime() + RELEASE_CLAIM_MS + 1);
  expect(await service.claim(userId, newer.id)).not.toBeNull();
});

it('renews a live claim, refuses foreign ownership and permits explicit release', async () => {
  const claim = await service.claim(userId, newer.id);
  expect(claim).not.toBeNull();
  expect(await service.renew(userId, claim!.leaseToken)).toBe(true);
  expect(await service.renew(new mongoose.Types.ObjectId().toString(), claim!.leaseToken)).toBe(
    false,
  );
  await service.release(userId, claim!.leaseToken);
  expect(await service.claim(userId, newer.id)).not.toBeNull();
});

it('keeps read state separate and suppresses older notes even after newest is archived', async () => {
  notes = [{ ...newer, isRead: true }, older];
  expect(await service.candidate(userId)).not.toBeNull();
  expect(await service.acknowledge(userId, newer.id)).toBe(true);
  expect(await service.acknowledge(userId, newer.id)).toBe(true);
  notes = [older];
  expect(await service.candidate(userId)).toBeNull();
});

it('preserves acknowledgements across edits and never lets an older manual view hide a newer release', async () => {
  await service.acknowledge(userId, older.id);
  expect(await service.candidate(userId)).toEqual(newer);
  await service.acknowledge(userId, newer.id);
  notes = [{ ...newer, version: 'corrected', updatedAt: time.toISOString() }];
  expect(await service.candidate(userId)).toBeNull();
  expect(await service.claim(userId, newer.id)).toBeNull();
});

it('rejects unavailable and non-release notifications and isolates accounts', async () => {
  expect(await service.acknowledge(userId, new mongoose.Types.ObjectId().toString())).toBe(false);
  notes = [{ ...newer, autoShow: false }];
  expect(await service.claim(userId, newer.id)).toBeNull();
  notes = [newer];
  await service.acknowledge(userId, newer.id);
  expect(await service.candidate(new mongoose.Types.ObjectId().toString())).toEqual(newer);
});

it('keeps claims and acknowledgements isolated when an account identifier occurs in two tenants', async () => {
  await tenantStorage.run({ tenantId: 'fixture-tenant-one' }, async () => {
    expect(await service.claim(userId, newer.id)).not.toBeNull();
    await service.acknowledge(userId, newer.id);
    expect(await service.candidate(userId)).toBeNull();
  });
  await tenantStorage.run({ tenantId: 'fixture-tenant-two' }, async () => {
    expect(await service.candidate(userId)).toEqual(newer);
    expect(await service.claim(userId, newer.id)).not.toBeNull();
  });
});
