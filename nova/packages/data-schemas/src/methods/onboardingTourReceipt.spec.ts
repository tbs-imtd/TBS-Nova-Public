import mongoose, { Types } from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { runAsSystem, tenantStorage } from '~/config/tenantContext';
import { _resetStrictCache } from '~/models/plugins/tenantIsolation';
import { createOnboardingTourReceiptModel } from '~/models/onboardingTourReceipt';
import { createOnboardingTourReceiptMethods } from './onboardingTourReceipt';

let mongoServer: MongoMemoryServer;
let methods: ReturnType<typeof createOnboardingTourReceiptMethods>;
const originalStrictMode = process.env.TENANT_ISOLATION_STRICT;

const identity = (userId: Types.ObjectId, tourVersion = '2026-08-v1') => ({
  userId,
  tourId: 'nova-primary',
  tourVersion,
});

beforeAll(async () => {
  process.env.TENANT_ISOLATION_STRICT = 'true';
  _resetStrictCache();
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  const Receipt = createOnboardingTourReceiptModel(mongoose);
  await Receipt.syncIndexes();
  methods = createOnboardingTourReceiptMethods(mongoose);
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
  await runAsSystem(async () => mongoose.models.OnboardingTourReceipt.deleteMany({}).exec());
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('onboarding tour receipt methods', () => {
  it('creates and finds a receipt in the active tenant', async () => {
    const userId = new Types.ObjectId();

    const receipt = await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      methods.acknowledgeOnboardingTour({ ...identity(userId), outcome: 'completed' }),
    );
    const found = await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      methods.getOnboardingTourReceipt(identity(userId)),
    );

    expect(receipt.tenantId).toBe('tenant-a');
    expect(found?.outcome).toBe('completed');
    expect(found?.acknowledgedAt).toBeInstanceOf(Date);
    expect(found?.completedAt).toEqual(found?.acknowledgedAt);
  });

  it('loads the configured rollout receipts in one tenant-scoped query', async () => {
    const userId = new Types.ObjectId();
    await tenantStorage.run({ tenantId: 'tenant-a' }, async () => {
      await methods.acknowledgeOnboardingTour({ ...identity(userId), outcome: 'completed' });
      await methods.acknowledgeOnboardingTour({
        ...identity(userId),
        tourId: 'skills-library',
        outcome: 'dismissed',
      });
      await methods.acknowledgeOnboardingTour({
        ...identity(userId, 'old-version'),
        tourId: 'learning-hub',
        outcome: 'completed',
      });
    });
    const find = jest.spyOn(mongoose.models.OnboardingTourReceipt, 'find');

    const receipts = await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      methods.getOnboardingTourReceipts({
        userId,
        rollouts: [
          { tourId: 'nova-primary', tourVersion: '2026-08-v1' },
          { tourId: 'skills-library', tourVersion: '2026-08-v1' },
          { tourId: 'learning-hub', tourVersion: '2026-08-v1' },
        ],
      }),
    );

    expect(find).toHaveBeenCalledTimes(1);
    expect(receipts.map((receipt) => receipt.tourId).sort()).toEqual([
      'nova-primary',
      'skills-library',
    ]);
  });

  it('returns an empty batch without querying Mongo', async () => {
    const find = jest.spyOn(mongoose.models.OnboardingTourReceipt, 'find');

    await expect(
      tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
        methods.getOnboardingTourReceipts({
          userId: new Types.ObjectId(),
          rollouts: [],
        }),
      ),
    ).resolves.toEqual([]);
    expect(find).not.toHaveBeenCalled();
  });

  it('keeps tenant data isolated even when receipt identities match', async () => {
    const userId = new Types.ObjectId();

    await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      methods.acknowledgeOnboardingTour({ ...identity(userId), outcome: 'completed' }),
    );
    await tenantStorage.run({ tenantId: 'tenant-b' }, async () =>
      methods.acknowledgeOnboardingTour({ ...identity(userId), outcome: 'dismissed' }),
    );

    const tenantAReceipt = await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      methods.getOnboardingTourReceipt(identity(userId)),
    );
    const tenantBReceipt = await tenantStorage.run({ tenantId: 'tenant-b' }, async () =>
      methods.getOnboardingTourReceipt(identity(userId)),
    );
    const total = await runAsSystem(async () =>
      mongoose.models.OnboardingTourReceipt.countDocuments({}).exec(),
    );

    expect(tenantAReceipt?.outcome).toBe('completed');
    expect(tenantBReceipt?.outcome).toBe('dismissed');
    expect(total).toBe(2);
  });

  it('uses the authenticated user filter for receipt lookup', async () => {
    const firstUserId = new Types.ObjectId();
    const secondUserId = new Types.ObjectId();

    await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      methods.acknowledgeOnboardingTour({ ...identity(firstUserId), outcome: 'completed' }),
    );
    const otherUserReceipt = await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      methods.getOnboardingTourReceipt(identity(secondUserId)),
    );

    expect(otherUserReceipt).toBeNull();
  });

  it('keeps the first acknowledgement immutable while recording later completion once', async () => {
    const userId = new Types.ObjectId();
    const first = await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      methods.acknowledgeOnboardingTour({ ...identity(userId), outcome: 'dismissed' }),
    );
    const replay = await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      methods.acknowledgeOnboardingTour({ ...identity(userId), outcome: 'completed' }),
    );

    expect(replay.id).toBe(first.id);
    expect(replay.outcome).toBe('dismissed');
    expect(replay.acknowledgedAt).toEqual(first.acknowledgedAt);
    expect(first.completedAt).toBeUndefined();
    expect(replay.completedAt).toBeInstanceOf(Date);

    const secondReplay = await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      methods.acknowledgeOnboardingTour({ ...identity(userId), outcome: 'completed' }),
    );
    expect(secondReplay.completedAt).toEqual(replay.completedAt);
  });

  it('collapses concurrent completion upgrades to one completion timestamp', async () => {
    const userId = new Types.ObjectId();
    await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      methods.acknowledgeOnboardingTour({ ...identity(userId), outcome: 'dismissed' }),
    );

    const receipts = await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      Promise.all(
        Array.from({ length: 4 }, () =>
          methods.acknowledgeOnboardingTour({ ...identity(userId), outcome: 'completed' }),
        ),
      ),
    );

    expect(receipts.every((receipt) => receipt.outcome === 'dismissed')).toBe(true);
    expect(new Set(receipts.map((receipt) => receipt.completedAt?.toISOString())).size).toBe(1);
  });

  it('collapses concurrent acknowledgements to one receipt', async () => {
    const userId = new Types.ObjectId();
    const receipts = await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      Promise.all(
        Array.from({ length: 4 }, () =>
          methods.acknowledgeOnboardingTour({ ...identity(userId), outcome: 'completed' }),
        ),
      ),
    );
    const count = await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      mongoose.models.OnboardingTourReceipt.countDocuments(identity(userId)).exec(),
    );

    expect(new Set(receipts.map((receipt) => receipt.id)).size).toBe(1);
    expect(count).toBe(1);
  });

  it('builds the unique receipt index before the first upsert', async () => {
    const Receipt = mongoose.models.OnboardingTourReceipt;
    const createIndexes = jest.spyOn(Receipt, 'createIndexes');
    const freshMethods = createOnboardingTourReceiptMethods(mongoose);

    await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      freshMethods.acknowledgeOnboardingTour({
        ...identity(new Types.ObjectId()),
        outcome: 'completed',
      }),
    );

    expect(createIndexes).toHaveBeenCalledTimes(1);
  });

  it('creates a distinct receipt for a new rollout version', async () => {
    const userId = new Types.ObjectId();
    await tenantStorage.run({ tenantId: 'tenant-a' }, async () => {
      await methods.acknowledgeOnboardingTour({ ...identity(userId), outcome: 'completed' });
      await methods.acknowledgeOnboardingTour({
        ...identity(userId, '2026-09-v1'),
        outcome: 'dismissed',
      });
    });

    const count = await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      mongoose.models.OnboardingTourReceipt.countDocuments({ userId }).exec(),
    );
    expect(count).toBe(2);
  });

  it('deletes only the target user receipts in the active tenant', async () => {
    const targetUserId = new Types.ObjectId();
    const otherUserId = new Types.ObjectId();
    await tenantStorage.run({ tenantId: 'tenant-a' }, async () => {
      await methods.acknowledgeOnboardingTour({
        ...identity(targetUserId),
        outcome: 'completed',
      });
      await methods.acknowledgeOnboardingTour({
        ...identity(otherUserId),
        outcome: 'dismissed',
      });
    });
    await tenantStorage.run({ tenantId: 'tenant-b' }, async () =>
      methods.acknowledgeOnboardingTour({
        ...identity(targetUserId),
        outcome: 'dismissed',
      }),
    );

    const deletedCount = await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      methods.deleteOnboardingTourReceipts(targetUserId),
    );
    const remainingTenantA = await tenantStorage.run({ tenantId: 'tenant-a' }, async () =>
      mongoose.models.OnboardingTourReceipt.find({}).exec(),
    );
    const remainingTenantB = await tenantStorage.run({ tenantId: 'tenant-b' }, async () =>
      mongoose.models.OnboardingTourReceipt.find({}).exec(),
    );

    expect(deletedCount).toBe(1);
    expect(remainingTenantA).toHaveLength(1);
    expect(remainingTenantA[0].userId).toEqual(otherUserId);
    expect(remainingTenantB).toHaveLength(1);
    expect(remainingTenantB[0].userId).toEqual(targetUserId);
  });

  it('fails closed without tenant context in strict mode', async () => {
    const userId = new Types.ObjectId();

    await expect(methods.getOnboardingTourReceipt(identity(userId))).rejects.toThrow(
      'without tenant context',
    );
  });
});
