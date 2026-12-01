const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { MonthlyUsage, UsageLimitAdjustment, User } = require('~/db/models');
const UsageLimitAdjustmentConfig = require('./UsageLimitAdjustmentConfig');
const { getCurrentMonth, incrementUsage, setCustomQuota } = require('./MonthlyUsage');
const { applyUsageLimitAdjustment } = require('./UsageLimitAdjustment');

let mongoServer;

const createUser = async (accountType = 'Plus') => {
  const _id = new mongoose.Types.ObjectId();
  await User.collection.insertOne({ _id, accountType });
  return _id;
};

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
});

afterEach(() => jest.restoreAllMocks());

describe('applyUsageLimitAdjustment', () => {
  it.each([
    [false, 'network'],
    [true, 'network'],
    [false, 'write-concern'],
    [true, 'write-concern'],
  ])(
    'retains persisted changes after an unacknowledged write (reset=%s, %s)',
    async (reset, failure) => {
      const userId = await createUser();
      await incrementUsage({ userId, amount: 250 });
      const error =
        failure === 'network'
          ? new mongoose.mongo.MongoNetworkError('Connection lost after write')
          : new mongoose.mongo.MongoWriteConcernError({
              ok: 1,
              writeConcernError: { code: 64, errmsg: 'Write concern acknowledgement timed out' },
            });
      const collection = MonthlyUsage.collection;
      const write = collection.findOneAndUpdate.bind(collection);
      jest.spyOn(collection, 'findOneAndUpdate').mockImplementation(async (...args) => {
        const result = await write(...args);
        if (args[1].$set?.customQuota === 50_000_000) {
          throw error;
        }
        return result;
      });

      await expect(
        applyUsageLimitAdjustment({
          userId,
          resetUsage: reset,
          upgradeToPro: true,
          justification: 'Lost acknowledgement requires reconciliation.',
        }),
      ).rejects.toBe(error);

      await expect(User.findById(userId).lean()).resolves.toMatchObject({ accountType: 'Pro' });
      await expect(MonthlyUsage.findOne({ user: userId }).lean()).resolves.toMatchObject({
        usage: reset ? 0 : 250,
        customQuota: 50_000_000,
        selfServiceResetCount: reset ? 1 : 0,
      });
      await expect(UsageLimitAdjustment.findOne({ user: userId }).lean()).resolves.toMatchObject({
        outcome: 'processing',
      });
    },
  );

  it('resets current-month usage and records the justification and snapshots', async () => {
    const userId = await createUser();
    await setCustomQuota(userId, 500);
    await incrementUsage({ userId, amount: 350 });

    const result = await applyUsageLimitAdjustment({
      userId,
      resetUsage: true,
      upgradeToPro: false,
      justification: 'Need to finish an urgent briefing.',
    });

    expect(result).toMatchObject({
      accountType: 'Plus',
      balance: { usage: 0, quota: 500 },
    });
    const adjustment = await UsageLimitAdjustment.findOne({ user: userId }).lean();
    expect(adjustment).toMatchObject({
      resetUsage: true,
      upgradeToPro: false,
      justification: 'Need to finish an urgent briefing.',
      outcome: 'applied',
      previousAccountType: 'Plus',
      newAccountType: 'Plus',
      previousUsage: 350,
      newUsage: 0,
      previousQuota: 500,
      newQuota: 500,
    });
    expect(adjustment.appliedAt).toBeInstanceOf(Date);
  });

  it('upgrades a Plus account to Pro and updates its legacy quota without resetting usage', async () => {
    const userId = await createUser();
    await incrementUsage({ userId, amount: 125 });

    const result = await applyUsageLimitAdjustment({
      userId,
      resetUsage: false,
      upgradeToPro: true,
      justification: 'Need the Pro envelope for sustained analysis.',
    });

    expect(result).toMatchObject({
      accountType: 'Pro',
      balance: { usage: 125, quota: 50_000_000 },
    });
    await expect(User.findById(userId).lean()).resolves.toMatchObject({ accountType: 'Pro' });
    await expect(
      MonthlyUsage.findOne({ user: userId, month: getCurrentMonth() }).lean(),
    ).resolves.toMatchObject({ usage: 125, customQuota: 50_000_000 });
  });

  it('applies a reset and upgrade together', async () => {
    const userId = await createUser();
    await incrementUsage({ userId, amount: 250 });

    const result = await applyUsageLimitAdjustment({
      userId,
      resetUsage: true,
      upgradeToPro: true,
      justification: 'Need both changes for a time-sensitive project.',
    });

    expect(result).toMatchObject({
      accountType: 'Pro',
      balance: { usage: 0, quota: 50_000_000 },
    });
    await expect(UsageLimitAdjustment.findOne({ user: userId }).lean()).resolves.toMatchObject({
      resetUsage: true,
      upgradeToPro: true,
      outcome: 'applied',
      newAccountType: 'Pro',
      newUsage: 0,
    });
  });

  it('rejects a Pro upgrade and retains a failed operation record', async () => {
    const userId = await createUser('Pro');

    await expect(
      applyUsageLimitAdjustment({
        userId,
        resetUsage: false,
        upgradeToPro: true,
        justification: 'Trying to upgrade again.',
      }),
    ).rejects.toMatchObject({ code: 'upgrade_not_available', status: 409 });

    await expect(UsageLimitAdjustment.findOne({ user: userId }).lean()).resolves.toMatchObject({
      justification: 'Trying to upgrade again.',
      outcome: 'failed',
      failureCode: 'upgrade_not_available',
    });
  });

  it.each([
    ['quota', false, { customQuota: { $ne: 50_000_000 } }],
    ['combined quota/reset', true, { usage: { $gt: 0 } }],
  ])(
    'rolls back the upgrade when the %s write fails and permits a retry',
    async (_, reset, validator) => {
      const userId = await createUser();
      await setCustomQuota(userId, 500);
      await incrementUsage({ userId, amount: 250 });
      const previous = await MonthlyUsage.findOne({ user: userId }).lean();
      await mongoose.connection.db.command({
        collMod: MonthlyUsage.collection.name,
        validator,
        validationLevel: 'strict',
        validationAction: 'error',
      });
      const request = {
        userId,
        resetUsage: reset,
        upgradeToPro: true,
        justification: 'Retryable database failure.',
      };

      await expect(applyUsageLimitAdjustment(request)).rejects.toMatchObject({ code: 121 });

      await expect(User.findById(userId).lean()).resolves.toMatchObject({ accountType: 'Plus' });
      await expect(MonthlyUsage.findOne({ user: userId }).lean()).resolves.toMatchObject({
        usage: previous.usage,
        customQuota: previous.customQuota,
        lastResetDate: previous.lastResetDate,
        selfServiceResetCount: 0,
      });
      await expect(UsageLimitAdjustment.findOne({ user: userId }).lean()).resolves.toMatchObject({
        outcome: 'failed',
        failureCode: 'internal_error',
      });

      await mongoose.connection.db.command({
        collMod: MonthlyUsage.collection.name,
        validator: {},
      });
      await expect(applyUsageLimitAdjustment(request)).resolves.toMatchObject({
        accountType: 'Pro',
        balance: {
          usage: reset ? 0 : 250,
          quota: 50_000_000,
          selfServiceResetCount: reset ? 1 : 0,
        },
      });
    },
  );

  it('does not allow immutable history fields to be changed', async () => {
    const userId = await createUser();
    await applyUsageLimitAdjustment({
      userId,
      resetUsage: true,
      upgradeToPro: false,
      justification: 'Original justification.',
    });
    const adjustment = await UsageLimitAdjustment.findOne({ user: userId });

    adjustment.justification = 'Changed justification.';
    await adjustment.save();

    await expect(UsageLimitAdjustment.findById(adjustment._id).lean()).resolves.toMatchObject({
      justification: 'Original justification.',
    });
  });

  it('retains processing status if the database rejects account compensation', async () => {
    const userId = await createUser();
    await incrementUsage({ userId, amount: 250 });
    await mongoose.connection.db.command({
      collMod: MonthlyUsage.collection.name,
      validator: { usage: { $gt: 0 } },
    });
    await mongoose.connection.db.command({
      collMod: User.collection.name,
      validator: { accountType: 'Pro' },
    });

    await expect(
      applyUsageLimitAdjustment({
        userId,
        resetUsage: true,
        upgradeToPro: true,
        justification: 'Compensation requires operator reconciliation.',
      }),
    ).rejects.toMatchObject({ code: 121 });

    await expect(User.findById(userId).lean()).resolves.toMatchObject({ accountType: 'Pro' });
    await expect(MonthlyUsage.findOne({ user: userId }).lean()).resolves.toMatchObject({
      usage: 250,
      customQuota: 10_000_000,
    });
    await expect(UsageLimitAdjustment.findOne({ user: userId }).lean()).resolves.toMatchObject({
      outcome: 'processing',
    });
  });

  it('does not mark an applied change as failed when finalizing its audit record fails', async () => {
    const userId = await createUser();
    await incrementUsage({ userId, amount: 250 });
    await UsageLimitAdjustment.createCollection();
    await mongoose.connection.db.command({
      collMod: UsageLimitAdjustment.collection.name,
      validator: { outcome: { $ne: 'applied' } },
    });

    await expect(
      applyUsageLimitAdjustment({
        userId,
        resetUsage: true,
        upgradeToPro: true,
        justification: 'Audit requires operator reconciliation.',
      }),
    ).rejects.toMatchObject({ code: 121 });

    await expect(User.findById(userId).lean()).resolves.toMatchObject({ accountType: 'Pro' });
    await expect(MonthlyUsage.findOne({ user: userId }).lean()).resolves.toMatchObject({
      usage: 0,
      customQuota: 50_000_000,
      selfServiceResetCount: 1,
    });
    await expect(UsageLimitAdjustment.findOne({ user: userId }).lean()).resolves.toMatchObject({
      outcome: 'processing',
    });
  });

  it('blocks further self-service resets after the configured monthly maximum', async () => {
    const userId = await createUser();
    await UsageLimitAdjustmentConfig.create({ maxUsageResetsPerMonth: 2 });

    await applyUsageLimitAdjustment({
      userId,
      resetUsage: true,
      upgradeToPro: false,
      justification: 'First reset.',
    });
    await applyUsageLimitAdjustment({
      userId,
      resetUsage: true,
      upgradeToPro: false,
      justification: 'Second reset.',
    });

    await expect(
      applyUsageLimitAdjustment({
        userId,
        resetUsage: true,
        upgradeToPro: false,
        justification: 'Third reset.',
      }),
    ).rejects.toMatchObject({ code: 'monthly_reset_limit_reached', status: 409 });
    await expect(
      MonthlyUsage.findOne({ user: userId, month: getCurrentMonth() }).lean(),
    ).resolves.toMatchObject({ selfServiceResetCount: 2 });
    await expect(
      UsageLimitAdjustment.findOne({ user: userId, justification: 'Third reset.' }).lean(),
    ).resolves.toMatchObject({ outcome: 'failed', failureCode: 'monthly_reset_limit_reached' });
  });

  it('atomically allows only one concurrent reset when one reset remains', async () => {
    const userId = await createUser();

    const results = await Promise.allSettled([
      applyUsageLimitAdjustment({
        userId,
        resetUsage: true,
        upgradeToPro: false,
        justification: 'Concurrent reset A.',
      }),
      applyUsageLimitAdjustment({
        userId,
        resetUsage: true,
        upgradeToPro: false,
        justification: 'Concurrent reset B.',
      }),
    ]);

    expect(results.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(results.filter(({ status }) => status === 'rejected')).toHaveLength(1);
    await expect(
      MonthlyUsage.findOne({ user: userId, month: getCurrentMonth() }).lean(),
    ).resolves.toMatchObject({ selfServiceResetCount: 1 });
  });
});
