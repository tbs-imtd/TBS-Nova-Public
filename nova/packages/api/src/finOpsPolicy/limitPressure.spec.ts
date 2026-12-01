import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

import type { FinOpsPolicySettings, ModelPolicyAuthor } from 'librechat-data-provider';
import { createModels, tenantStorage } from '@librechat/data-schemas';
import { createFinOpsLimitPressureService } from './limitPressure';

const author: ModelPolicyAuthor = { id: 'admin-1', displayName: 'Nova Administrator' };
const now = new Date('2026-08-18T16:00:00.000Z');

let mongoServer: MongoMemoryServer;
let models: ReturnType<typeof createModels>;

const publishPolicy = async (settings: FinOpsPolicySettings) =>
  models.FinOpsPolicy.create({
    schemaVersion: 1,
    scope: { kind: 'global', key: 'global' },
    version: 7,
    status: 'published',
    changeSummary: 'Overview pressure test policy',
    settings,
    createdBy: author,
    createdAt: now,
    updatedBy: author,
    updatedAt: now,
    publishedBy: author,
    publishedAt: now,
  });

const createUser = async (index: number, accountType: 'Plus' | 'Pro' = 'Plus', tenantId?: string) =>
  models.User.create({
    name: `User ${index}`,
    username: `user-${index}`,
    email: `user-${index}@example.gc.ca`,
    emailVerified: true,
    provider: 'openid',
    accountType,
    tenantId,
  });

const createUsage = (user: mongoose.Types.ObjectId, usage: number, customQuota?: number | null) =>
  models.MonthlyUsage.create({ user, month: '2026-08', usage, customQuota });

const createService = (
  overrides: {
    attentionLimit?: number;
    getMonth?: () => string;
    snapshotTtlMs?: number;
    snapshotUserLimit?: number;
  } = {},
) =>
  createFinOpsLimitPressureService({
    FinOpsPolicy: models.FinOpsPolicy,
    MonthlyUsage: models.MonthlyUsage,
    User: models.User,
    creditsPerCad: 1000,
    legacyPlusQuotaCredits: 100,
    legacyProQuotaCredits: 500,
    getMonth: () => '2026-08',
    now: () => new Date(now),
    ...overrides,
  });

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
  models = createModels(mongoose);
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
});

describe('FinOps limit pressure service', () => {
  it('loads one compact monthly snapshot and resolves tiers, overrides, and bands', async () => {
    const unlimited = await createUser(1);
    const near = await createUser(2, 'Pro');
    const breached = await createUser(3);
    const warning = await createUser(4, 'Pro');
    const under = await createUser(5, 'Pro');

    await publishPolicy({
      currency: 'CAD',
      enforcementMode: 'soft_request_boundary',
      organizationMonthlyBudgetCAD: 2,
      tiers: { plus: { monthlyBudgetCAD: null }, pro: { monthlyBudgetCAD: 1 } },
      userOverrides: [{ userId: breached.id, email: breached.email, monthlyBudgetCAD: 0.2 }],
      alerts: {
        thresholdsPercent: [80, 90, 100],
        forecastOverrunEnabled: true,
        recipientEmails: ['finops@example.gc.ca'],
      },
    });
    await Promise.all([
      createUsage(unlimited._id, 500),
      createUsage(near._id, 950),
      createUsage(breached._id, 250),
      createUsage(warning._id, 850),
      createUsage(under._id, 100),
    ]);

    const findPolicy = jest.spyOn(models.FinOpsPolicy, 'findOne');
    const aggregateUsage = jest.spyOn(models.MonthlyUsage, 'aggregate');
    const result = await createService().getLimitPressure();

    expect(findPolicy).toHaveBeenCalledTimes(1);
    expect(aggregateUsage).toHaveBeenCalledTimes(1);
    for (const aggregateResult of aggregateUsage.mock.results) {
      expect(aggregateResult.value).toMatchObject({
        options: { allowDiskUse: true, maxTimeMS: 6_000 },
      });
    }
    expect(result).toMatchObject({
      month: '2026-08',
      policy: {
        source: 'published',
        version: 7,
        enforcementMode: 'soft_request_boundary',
      },
      organization: {
        usageCredits: 2650,
        budgetCredits: 2000,
        utilizationPercent: 132.5,
        unlimited: false,
      },
      bands: {
        under80: 1,
        from80To89: 1,
        from90To99: 1,
        atOrOver100: 1,
        unlimited: 1,
      },
    });
    expect(result.attention).toEqual([
      expect.objectContaining({
        userId: breached.id,
        envelopeScope: 'user_override',
        budgetCredits: 200,
        utilizationPercent: 125,
        status: 'breached',
      }),
      expect.objectContaining({
        userId: near.id,
        envelopeScope: 'pro',
        utilizationPercent: 95,
        status: 'near_limit',
      }),
      expect.objectContaining({
        userId: warning.id,
        envelopeScope: 'pro',
        utilizationPercent: 85,
        status: 'near_limit',
      }),
    ]);
  });

  it('uses legacy custom and tier quotas without mutating missing usage records', async () => {
    const custom = await createUser(1, 'Plus');
    const defaultPro = await createUser(2, 'Pro');
    await createUsage(custom._id, 90, 100);

    const result = await createService().getLimitPressure();

    expect(result.policy).toEqual({
      source: 'legacy',
      version: null,
      enforcementMode: 'legacy_estimated_ceiling',
    });
    expect(result.organization).toEqual({
      usageCredits: 90,
      budgetCredits: null,
      utilizationPercent: null,
      unlimited: true,
    });
    expect(result.bands).toEqual({
      under80: 1,
      from80To89: 0,
      from90To99: 1,
      atOrOver100: 0,
      unlimited: 0,
    });
    expect(result.attention).toEqual([
      expect.objectContaining({
        userId: custom.id,
        envelopeScope: 'legacy',
        budgetCredits: 100,
        utilizationPercent: 90,
      }),
    ]);
    await expect(models.MonthlyUsage.countDocuments({ user: defaultPro._id })).resolves.toBe(0);
  });

  it('uses the injected enforcement month instead of deriving a UTC month from generatedAt', async () => {
    const user = await createUser(1, 'Plus');
    await models.MonthlyUsage.create({
      user: user._id,
      month: '2026-07',
      usage: 90,
      customQuota: 100,
    });

    const result = await createService({ getMonth: () => '2026-07' }).getLimitPressure();

    expect(result.month).toBe('2026-07');
    expect(result.organization.usageCredits).toBe(90);
    expect(result.attention).toEqual([
      expect.objectContaining({ userId: user.id, utilizationPercent: 90 }),
    ]);
  });

  it('uses one organization-global scope even when the request carries a tenant context', async () => {
    const tenantAUser = await createUser(1, 'Plus', 'tenant-a');
    const tenantBUser = await createUser(2, 'Plus', 'tenant-b');
    await Promise.all([
      createUsage(tenantAUser._id, 90, 100),
      createUsage(tenantBUser._id, 500, 100),
    ]);

    const result = await tenantStorage.run({ tenantId: 'tenant-a' }, () =>
      createService().getLimitPressure(),
    );

    expect(result.organization.usageCredits).toBe(590);
    expect(result.attention).toEqual([
      expect.objectContaining({ userId: tenantBUser.id, utilizationPercent: 500 }),
      expect.objectContaining({ userId: tenantAUser.id, utilizationPercent: 90 }),
    ]);
    expect(result.bands).toEqual({
      under80: 0,
      from80To89: 0,
      from90To99: 1,
      atOrOver100: 1,
      unlimited: 0,
    });
  });

  it('caps attention independently from the number of source users', async () => {
    const users = await Promise.all(
      Array.from({ length: 25 }, (_, index) => createUser(index + 1, 'Plus')),
    );
    await Promise.all(users.map((user, index) => createUsage(user._id, 80 + index, 100)));

    const result = await createService({ attentionLimit: 20 }).getLimitPressure();

    expect(result.attention).toHaveLength(20);
    expect(result.attention[0].utilizationPercent).toBe(104);
    expect(result.attention[19].utilizationPercent).toBe(85);
    expect(Object.values(result.bands).reduce((total, count) => total + count, 0)).toBe(25);
  });

  it('returns a filtered cursor-paginated roster without per-user database reads', async () => {
    const users = await Promise.all(
      Array.from({ length: 4 }, (_, index) => createUser(index + 1, 'Plus')),
    );
    await Promise.all(
      [120, 95, 85, 10].map((usage, index) => createUsage(users[index]._id, usage, 100)),
    );

    const findUsers = jest.spyOn(models.User, 'find');
    const aggregateUsage = jest.spyOn(models.MonthlyUsage, 'aggregate');
    const service = createService();
    const first = await service.getLimitPressureRoster({ limit: 2 });

    expect(first.users.map((user) => user.utilizationPercent)).toEqual([120, 95]);
    expect(first.pageInfo).toMatchObject({ hasNextPage: true, total: 4 });
    expect(first.pageInfo.nextCursor).toEqual(expect.any(String));
    expect(first.tiers).toEqual([
      expect.objectContaining({
        accountType: 'Plus',
        users: 4,
        nearLimitUsers: 2,
        breachedUsers: 1,
      }),
    ]);

    const second = await service.getLimitPressureRoster({
      limit: 2,
      cursor: first.pageInfo.nextCursor!,
    });
    expect(second.users.map((user) => user.utilizationPercent)).toEqual([85, 10]);
    expect(second.pageInfo).toEqual({ hasNextPage: false, nextCursor: null, total: 4 });

    const filtered = await service.getLimitPressureRoster({
      limit: 25,
      status: 'from80To89',
      search: 'USER 3',
    });
    expect(filtered.users).toEqual([
      expect.objectContaining({
        userId: users[2].id,
        status: 'near_limit',
        remainingCredits: 15,
      }),
    ]);
    expect(filtered.pageInfo.total).toBe(1);
    expect(findUsers).toHaveBeenCalled();
    expect(findUsers).toHaveBeenCalledTimes(1);
    expect(aggregateUsage).toHaveBeenCalledTimes(1);
    expect(await models.MonthlyUsage.countDocuments()).toBe(4);
  });

  it('coalesces concurrent snapshot loads and refreshes only after invalidation', async () => {
    const user = await createUser(1, 'Plus');
    await createUsage(user._id, 50, 100);
    const findPolicy = jest.spyOn(models.FinOpsPolicy, 'findOne');
    const findUsers = jest.spyOn(models.User, 'find');
    const aggregateUsage = jest.spyOn(models.MonthlyUsage, 'aggregate');
    const service = createService();

    const [pressure, roster] = await Promise.all([
      service.getLimitPressure(),
      service.getLimitPressureRoster({ limit: 25 }),
      service.getLimitPressureRoster({ limit: 1, search: 'user 1' }),
    ]);

    expect(pressure.organization.usageCredits).toBe(50);
    expect(roster.users).toHaveLength(1);
    expect(findPolicy).toHaveBeenCalledTimes(1);
    expect(findUsers).toHaveBeenCalledTimes(1);
    expect(aggregateUsage).toHaveBeenCalledTimes(1);

    await models.MonthlyUsage.updateOne({ user: user._id, month: '2026-08' }, { usage: 90 });
    await expect(service.getLimitPressure()).resolves.toMatchObject({
      organization: { usageCredits: 50 },
    });

    service.invalidateCache();
    await expect(service.getLimitPressure()).resolves.toMatchObject({
      organization: { usageCredits: 90 },
    });
    expect(findPolicy).toHaveBeenCalledTimes(2);
    expect(findUsers).toHaveBeenCalledTimes(2);
    expect(aggregateUsage).toHaveBeenCalledTimes(2);
  });

  it('falls back to bounded batches when the organization exceeds the snapshot ceiling', async () => {
    const users = await Promise.all(
      Array.from({ length: 3 }, (_, index) => createUser(index + 1, 'Plus')),
    );
    await Promise.all(users.map((user) => createUsage(user._id, 10, 100)));
    const findUsers = jest.spyOn(models.User, 'find');
    const aggregateUsage = jest.spyOn(models.MonthlyUsage, 'aggregate');

    const service = createService({ snapshotUserLimit: 2 });
    const result = await service.getLimitPressure();
    const roster = await service.getLimitPressureRoster({ limit: 2 });

    expect(result.organization.usageCredits).toBe(30);
    expect(Object.values(result.bands).reduce((total, count) => total + count, 0)).toBe(3);
    expect(roster.users).toHaveLength(2);
    expect(roster.pageInfo).toMatchObject({ hasNextPage: true, total: 3 });
    expect(findUsers).toHaveBeenCalledTimes(3);
    expect(aggregateUsage).toHaveBeenCalledTimes(3);
  });

  it('serves concurrent 1,700-user reads from one three-query snapshot build', async () => {
    const users = await models.User.insertMany(
      Array.from({ length: 1_700 }, (_, index) => ({
        name: `Scale User ${index}`,
        username: `scale-user-${index}`,
        email: `scale-user-${index}@example.gc.ca`,
        emailVerified: true,
        provider: 'openid',
        accountType: 'Plus',
      })),
    );
    await models.MonthlyUsage.insertMany(
      users.map((user, index) => ({
        user: user._id,
        month: '2026-08',
        usage: index + 1,
        customQuota: 10_000,
      })),
    );
    const findPolicy = jest.spyOn(models.FinOpsPolicy, 'findOne');
    const findUsers = jest.spyOn(models.User, 'find');
    const aggregateUsage = jest.spyOn(models.MonthlyUsage, 'aggregate');
    const service = createService();

    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        index % 2 === 0
          ? service.getLimitPressure()
          : service.getLimitPressureRoster({ limit: 25 }),
      ),
    );

    expect(responses).toHaveLength(10);
    expect(findPolicy).toHaveBeenCalledTimes(1);
    expect(findUsers).toHaveBeenCalledTimes(1);
    expect(aggregateUsage).toHaveBeenCalledTimes(1);
    expect(Object.values(responses[0].bands).reduce((total, count) => total + count, 0)).toBe(
      1_700,
    );
  }, 15_000);
});
