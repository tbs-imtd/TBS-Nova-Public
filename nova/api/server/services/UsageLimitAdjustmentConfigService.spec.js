const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const UsageLimitAdjustmentConfig = require('~/models/UsageLimitAdjustmentConfig');
const {
  getUsageLimitAdjustmentConfig,
  upsertUsageLimitAdjustmentConfig,
} = require('./UsageLimitAdjustmentConfigService');

let mongoServer;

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

describe('UsageLimitAdjustmentConfigService', () => {
  it('returns the safe default before an administrator saves a setting', async () => {
    await expect(getUsageLimitAdjustmentConfig()).resolves.toEqual({
      maxUsageResetsPerMonth: 1,
      updatedAt: null,
      updatedBy: null,
    });
  });

  it('persists the global monthly reset limit', async () => {
    const updatedBy = new mongoose.Types.ObjectId();

    await expect(
      upsertUsageLimitAdjustmentConfig({ maxUsageResetsPerMonth: 4, updatedBy }),
    ).resolves.toMatchObject({
      maxUsageResetsPerMonth: 4,
      updatedBy: updatedBy.toString(),
    });
    await expect(
      UsageLimitAdjustmentConfig.findOne({ singletonKey: 'default' }).lean(),
    ).resolves.toMatchObject({ maxUsageResetsPerMonth: 4, updatedBy });
  });
});
