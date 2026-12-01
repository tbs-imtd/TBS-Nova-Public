import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { runAsSystem, tenantStorage } from '~/config/tenantContext';
import { _resetStrictCache } from '~/models/plugins/tenantIsolation';
import {
  createGuardrailScanWindowModel,
  createGuardrailContextPreparationModel,
} from '~/models/guardrailLedger';
import { createGuardrailLedgerMethods } from './guardrailLedger';
import type { AcquireGuardrailPreparationParams } from './guardrailLedger';

let mongoServer: MongoMemoryServer;
let methods: ReturnType<typeof createGuardrailLedgerMethods>;
const originalStrictMode = process.env.TENANT_ISOLATION_STRICT;

const hex = (character: string) => character.repeat(64);
const fingerprint = '0123456789abcdef0123456789abcdef';
const hour = 3_600_000;

function window(key: string, changes: Record<string, unknown> = {}) {
  const now = Date.now();
  return {
    key,
    scopeKey: hex('a'),
    fingerprint,
    stage: 'input',
    role: 'user',
    characters: 100,
    tokens: 25,
    attestationToken: 'A'.repeat(43),
    attestationExpiresAt: new Date(now + hour),
    expiresAt: new Date(now + hour),
    mac: hex('f'),
    ...changes,
  };
}

function claim(owner: string, changes: Partial<AcquireGuardrailPreparationParams> = {}) {
  const now = Date.now();
  return {
    key: hex('c'),
    scopeKey: hex('a'),
    fingerprint,
    stage: 'input',
    owner,
    now: new Date(now),
    leaseExpiresAt: new Date(now + 60_000),
    expiresAt: new Date(now + hour),
    units: 2,
    windows: 10,
    characters: 1000,
    ...changes,
  };
}

beforeAll(async () => {
  process.env.TENANT_ISOLATION_STRICT = 'true';
  _resetStrictCache();
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  await createGuardrailScanWindowModel(mongoose).syncIndexes();
  await createGuardrailContextPreparationModel(mongoose).syncIndexes();
  methods = createGuardrailLedgerMethods(mongoose);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
  if (originalStrictMode === undefined) {
    delete process.env.TENANT_ISOLATION_STRICT;
  } else {
    process.env.TENANT_ISOLATION_STRICT = originalStrictMode;
  }
  _resetStrictCache();
});

beforeEach(async () => {
  await runAsSystem(async () => {
    await mongoose.models.GuardrailScanWindow.deleteMany({}).exec();
    await mongoose.models.GuardrailContextPreparation.deleteMany({}).exec();
  });
});

const inTenant = <T>(tenantId: string, callback: () => Promise<T>) =>
  tenantStorage.run({ tenantId }, callback);

describe('guardrail scan windows', () => {
  it('stores one record per key and finds only unexpired records of the same scope', async () => {
    await inTenant('tenant-a', async () => {
      await methods.insertGuardrailScanWindow(window(hex('1')), new Date());
      // A concurrent worker's duplicate of a live record is ignored; the first record wins.
      await methods.insertGuardrailScanWindow(window(hex('1'), { tokens: 99 }), new Date());
      await methods.insertGuardrailScanWindow(
        window(hex('2'), { expiresAt: new Date(Date.now() - 1000) }),
        new Date(),
      );
      await methods.insertGuardrailScanWindow(
        window(hex('3'), { attestationExpiresAt: new Date(Date.now() - 1000) }),
        new Date(),
      );
      await methods.insertGuardrailScanWindow(window(hex('4'), { scopeKey: hex('b') }), new Date());
      await methods.insertGuardrailScanWindow(
        window(hex('5'), { fingerprint: 'f'.repeat(32) }),
        new Date(),
      );
    });
    const found = await inTenant('tenant-a', () =>
      methods.findGuardrailScanWindows({
        scopeKey: hex('a'),
        fingerprint,
        keys: ['1', '2', '3', '4', '5'].map(hex),
        now: new Date(),
      }),
    );
    expect(found.map((record) => [record.key, record.tokens])).toEqual([[hex('1'), 25]]);
    // Another tenant sees nothing, even with the same keys.
    const otherTenant = await inTenant('tenant-b', () =>
      methods.findGuardrailScanWindows({
        scopeKey: hex('a'),
        fingerprint,
        keys: [hex('1')],
        now: new Date(),
      }),
    );
    expect(otherTenant).toEqual([]);
  });

  it('renews an expired record still present, and only while it is expired', async () => {
    const expired = window(hex('6'), {
      attestationToken: 'E'.repeat(43),
      attestationExpiresAt: new Date(Date.now() - 1000),
      expiresAt: new Date(Date.now() - 1000),
    });
    const fresh = window(hex('6'), { attestationToken: 'F'.repeat(43), mac: hex('e') });
    const racing = window(hex('6'), { attestationToken: 'R'.repeat(43), mac: hex('d') });
    const outcomes = await inTenant('tenant-a', async () => {
      // As the TTL monitor has not run yet: the expired record is physically present.
      expect(await methods.insertGuardrailScanWindow(expired, new Date())).toBe('inserted');
      return Promise.all([
        methods.insertGuardrailScanWindow(fresh, new Date()),
        methods.insertGuardrailScanWindow(racing, new Date()),
      ]);
    });
    // Two concurrent renewals: exactly one replaces the expired record; the other keeps it.
    expect([...outcomes].sort()).toEqual(['kept', 'renewed']);
    const [stored] = await inTenant('tenant-a', () =>
      methods.findGuardrailScanWindows({
        scopeKey: hex('a'),
        fingerprint,
        keys: [hex('6')],
        now: new Date(),
      }),
    );
    const winner = outcomes[0] === 'renewed' ? fresh : racing;
    expect(stored).toMatchObject({ attestationToken: winner.attestationToken, mac: winner.mac });
    // A live record is never overwritten, by a renewal or by another tenant.
    expect(
      await inTenant('tenant-a', () =>
        methods.insertGuardrailScanWindow(window(hex('6'), { mac: hex('c') }), new Date()),
      ),
    ).toBe('kept');
    await runAsSystem(() =>
      mongoose.models.GuardrailScanWindow.collection.updateOne(
        { key: hex('6') },
        { $set: { expiresAt: new Date(Date.now() - 1000) } },
      ),
    );
    expect(
      await inTenant('tenant-b', () =>
        methods.insertGuardrailScanWindow(window(hex('6'), { mac: hex('b') }), new Date()),
      ),
    ).toBe('kept');
    const raw = await runAsSystem(() =>
      mongoose.models.GuardrailScanWindow.collection.findOne({ key: hex('6') }),
    );
    expect(raw).toMatchObject({ mac: winner.mac, tenantId: 'tenant-a' });
  });

  it('keeps no content fields and expires records by index', async () => {
    const indexes = await mongoose.models.GuardrailScanWindow.collection.indexes();
    expect(indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: { key: 1 }, unique: true }),
        expect.objectContaining({ key: { expiresAt: 1 }, expireAfterSeconds: 0 }),
      ]),
    );
    expect(Object.keys(mongoose.models.GuardrailScanWindow.schema.paths)).not.toEqual(
      expect.arrayContaining(['text']),
    );
    await expect(
      inTenant('tenant-a', () =>
        methods.insertGuardrailScanWindow(window('not-a-digest' as string), new Date()),
      ),
    ).rejects.toThrow();
  });
});

describe('guardrail context preparations', () => {
  it('leases, refuses a second owner, and lets only the current lease commit', async () => {
    await inTenant('tenant-a', async () => {
      const first = await methods.acquireGuardrailPreparation(claim('owner-1'));
      expect(first).toMatchObject({
        outcome: 'acquired',
        record: { version: 1, status: 'pending' },
      });
      const busy = await methods.acquireGuardrailPreparation(claim('owner-2'));
      expect(busy.outcome).toBe('busy');
      expect(
        await methods.heartbeatGuardrailPreparation({
          key: hex('c'),
          owner: 'owner-1',
          version: 1,
          leaseExpiresAt: new Date(0),
          completedWindows: 4,
        }),
      ).toBe(true);
      // The lapsed lease is taken over; the first owner is now stale.
      const takeover = await methods.acquireGuardrailPreparation(claim('owner-2'));
      expect(takeover).toMatchObject({ outcome: 'acquired', record: { version: 2 } });
      const commit = {
        key: hex('c'),
        completedWindows: 10,
        scannedWindows: 6,
        preparedId: 'prepared-1',
        readyAt: new Date(),
        expiresAt: new Date(Date.now() + hour),
        mac: hex('d'),
      };
      expect(
        await methods.completeGuardrailPreparation({ ...commit, owner: 'owner-1', version: 1 }),
      ).toBeNull();
      expect(
        await methods.heartbeatGuardrailPreparation({
          key: hex('c'),
          owner: 'owner-1',
          version: 1,
          leaseExpiresAt: new Date(Date.now() + 60_000),
          completedWindows: 5,
        }),
      ).toBe(false);
      expect(
        await methods.releaseGuardrailPreparation({
          key: hex('c'),
          owner: 'owner-1',
          version: 1,
          status: 'failed',
        }),
      ).toBe(false);
      const ready = await methods.completeGuardrailPreparation({
        ...commit,
        owner: 'owner-2',
        version: 2,
      });
      expect(ready).toMatchObject({ status: 'ready', preparedId: 'prepared-1', leaseOwner: null });
      expect(await methods.acquireGuardrailPreparation(claim('owner-3'))).toMatchObject({
        outcome: 'ready',
      });
      // A ready preparation is never released back to failed.
      expect(
        await methods.releaseGuardrailPreparation({
          key: hex('c'),
          owner: 'owner-2',
          version: 2,
          status: 'cancelled',
        }),
      ).toBe(false);
    });
  });

  it('retries failed, cancelled and expired preparations under a new lease', async () => {
    await inTenant('tenant-a', async () => {
      await methods.acquireGuardrailPreparation(claim('owner-1'));
      await methods.releaseGuardrailPreparation({
        key: hex('c'),
        owner: 'owner-1',
        version: 1,
        status: 'cancelled',
      });
      const retry = await methods.acquireGuardrailPreparation(claim('owner-2'));
      expect(retry).toMatchObject({ outcome: 'acquired', record: { version: 2 } });
      await methods.completeGuardrailPreparation({
        key: hex('c'),
        owner: 'owner-2',
        version: 2,
        completedWindows: 10,
        scannedWindows: 10,
        preparedId: 'prepared-2',
        readyAt: new Date(),
        expiresAt: new Date(Date.now() - 1000),
        mac: hex('d'),
      });
      const renewed = await methods.acquireGuardrailPreparation(claim('owner-3'));
      expect(renewed).toMatchObject({
        outcome: 'acquired',
        record: { version: 3, status: 'pending', preparedId: null, mac: null },
      });
    });
  });

  it('withdraws only the ready version that was read, so it is prepared again', async () => {
    await inTenant('tenant-a', async () => {
      await methods.acquireGuardrailPreparation(claim('owner-1'));
      // Pending is never withdrawn.
      expect(await methods.withdrawGuardrailPreparation({ key: hex('c'), version: 1 })).toBe(false);
      await methods.completeGuardrailPreparation({
        key: hex('c'),
        owner: 'owner-1',
        version: 1,
        completedWindows: 10,
        scannedWindows: 10,
        preparedId: 'prepared-1',
        readyAt: new Date(),
        expiresAt: new Date(Date.now() + hour),
        mac: hex('d'),
      });
      expect(await methods.withdrawGuardrailPreparation({ key: hex('c'), version: 2 })).toBe(false);
      const withdrawals = await Promise.all([
        methods.withdrawGuardrailPreparation({ key: hex('c'), version: 1 }),
        methods.withdrawGuardrailPreparation({ key: hex('c'), version: 1 }),
      ]);
      expect(withdrawals.sort()).toEqual([false, true]);
      expect(await methods.acquireGuardrailPreparation(claim('owner-2'))).toMatchObject({
        outcome: 'acquired',
        record: { version: 2, status: 'pending', mac: null },
      });
    });
  });
});
