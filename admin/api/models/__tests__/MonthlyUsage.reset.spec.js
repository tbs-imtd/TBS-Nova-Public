const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const { SystemRoles } = require('librechat-data-provider');

let mongoServer;
let User;
let Transaction;
let MonthlyUsage;
let UsageResetLog;
let resetUsage;
let getMonthGrossUsage;
let getUsageByModel;
let getResetHistory;
let getCurrentMonth;

beforeAll(async () => {
  mongoServer = await MongoMemoryReplSet.create({
    replSet: { count: 1 },
  });
  await mongoose.connect(mongoServer.getUri());

  const dbModels = require('~/db/models');
  User = dbModels.User;
  Transaction = dbModels.Transaction;
  MonthlyUsage = dbModels.MonthlyUsage;
  UsageResetLog = dbModels.UsageResetLog;
  ({
    resetUsage,
    getMonthGrossUsage,
    getUsageByModel,
    getResetHistory,
    getCurrentMonth,
  } = require('~/models/MonthlyUsage'));
});

afterAll(async () => {
  await mongoose.disconnect();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
});

describe('MonthlyUsage.resetUsage', () => {
  it('zeros usage, increments resetCount, and writes an audit log entry', async () => {
    const admin = await User.create({
      email: 'admin@example.com',
      name: 'Admin',
      role: SystemRoles.ADMIN,
      provider: 'local',
    });
    const user = await User.create({
      email: 'user@example.com',
      name: 'User',
      role: SystemRoles.USER,
      provider: 'local',
    });

    const currentMonth = getCurrentMonth();
    await MonthlyUsage.create({
      user: user._id,
      month: currentMonth,
      usage: 1500,
      customQuota: 10000,
      resetCount: 2,
    });
    await Transaction.create({
      user: user._id,
      tokenType: 'prompt',
      rawAmount: -20,
      tokenValue: -900,
      model: 'gpt-4o',
      createdAt: new Date(),
    });

    const result = await resetUsage(user._id, {
      resetBy: { _id: admin._id, email: admin.email, name: admin.name },
    });

    expect(result.previousUsage).toBe(1500);
    expect(result.monthGrossBeforeReset).toBe(900);
    expect(result.record.usage).toBe(0);
    expect(result.record.resetCount).toBe(3);

    const monthGross = await getMonthGrossUsage(user._id, currentMonth);
    expect(monthGross).toBe(900);

    const history = await getResetHistory(user._id);
    expect(history).toHaveLength(1);
    expect(history[0].previousUsage).toBe(1500);
    expect(history[0].monthGrossBeforeReset).toBe(900);
    expect(history[0].resetByEmail).toBe(admin.email);

    const logs = await UsageResetLog.find({ user: user._id }).lean();
    expect(logs).toHaveLength(1);
  });

  it('rolls back the audit log when the usage update fails', async () => {
    const admin = await User.create({
      email: 'rollback-admin@example.com',
      name: 'Rollback Admin',
      role: SystemRoles.ADMIN,
      provider: 'local',
    });
    const user = await User.create({
      email: 'rollback-user@example.com',
      name: 'Rollback User',
      role: SystemRoles.USER,
      provider: 'local',
    });
    const currentMonth = getCurrentMonth();
    await MonthlyUsage.create({
      user: user._id,
      month: currentMonth,
      usage: 2500,
      customQuota: 10000,
    });

    const updateSpy = jest.spyOn(MonthlyUsage, 'findOneAndUpdate').mockImplementationOnce(() => {
      throw new Error('update failed');
    });

    await expect(
      resetUsage(user._id, {
        resetBy: { _id: admin._id, email: admin.email, name: admin.name },
      }),
    ).rejects.toThrow('update failed');
    updateSpy.mockRestore();

    const [record, logs] = await Promise.all([
      MonthlyUsage.findOne({ user: user._id, month: currentMonth }).lean(),
      UsageResetLog.find({ user: user._id }).lean(),
    ]);
    expect(record.usage).toBe(2500);
    expect(logs).toHaveLength(0);
  });
});

describe('MonthlyUsage.getUsageByModel', () => {
  it('aggregates monthly credit usage by model, sorted descending', async () => {
    const user = await User.create({
      email: 'model-user@example.com',
      name: 'Model User',
      role: SystemRoles.USER,
      provider: 'local',
    });

    const currentMonth = getCurrentMonth();
    await Transaction.create([
      {
        user: user._id,
        tokenType: 'prompt',
        rawAmount: -10,
        tokenValue: -500,
        model: 'gpt-4o-mini',
        createdAt: new Date(),
      },
      {
        user: user._id,
        tokenType: 'completion',
        rawAmount: -20,
        tokenValue: -1500,
        model: 'gpt-4o',
        createdAt: new Date(),
      },
      {
        user: user._id,
        tokenType: 'prompt',
        rawAmount: -5,
        tokenValue: -250,
        model: 'gpt-4o-mini',
        createdAt: new Date(),
      },
      {
        user: user._id,
        tokenType: 'prompt',
        rawAmount: -1,
        tokenValue: -100,
        model: '',
        createdAt: new Date(),
      },
    ]);

    const usageByModel = await getUsageByModel(user._id, currentMonth);

    expect(usageByModel).toEqual([
      { model: 'gpt-4o', usage: 1500 },
      { model: 'gpt-4o-mini', usage: 750 },
    ]);
  });

  it('returns an empty array when there is no spend', async () => {
    const user = await User.create({
      email: 'empty-user@example.com',
      name: 'Empty User',
      role: SystemRoles.USER,
      provider: 'local',
    });

    const usageByModel = await getUsageByModel(user._id);
    expect(usageByModel).toEqual([]);
  });
});
