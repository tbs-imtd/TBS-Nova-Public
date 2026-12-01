const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const ModelBillingConfig = require('./ModelBillingConfig');
const { checkBalanceRecord } = require('./balanceMethods');
const { invalidateModelBillingCache } = require('~/server/services/ModelBillingService');
const {
  Conversation,
  FinOpsPolicy,
  Message,
  MonthlyUsage,
  Transaction,
  User,
} = require('~/db/models');
const {
  checkUsage,
  getCurrentMonth,
  getQuotaForAccountType,
  getMonthlyUsageBreakdown,
  incrementUsage,
  resetUsage,
  setCustomQuota,
} = require('./MonthlyUsage');

let mongoServer;
const originalPlusQuota = process.env.QUOTA_PLUS;
const originalProQuota = process.env.QUOTA_PRO;

const createUser = async (accountType) => {
  const _id = new mongoose.Types.ObjectId();
  await User.collection.insertOne({ _id, accountType });
  return _id;
};

const publishPolicy = async ({
  plus = 10,
  pro = 50,
  organization = null,
  userOverrides = [],
} = {}) => {
  const now = new Date();
  const author = { id: 'finops-admin', displayName: 'FinOps Admin' };
  return FinOpsPolicy.create({
    schemaVersion: 1,
    scope: { kind: 'global', key: 'global' },
    version: 1,
    status: 'published',
    changeSummary: 'Runtime enforcement test policy',
    settings: {
      currency: 'CAD',
      enforcementMode: 'soft_request_boundary',
      organizationMonthlyBudgetCAD: organization,
      tiers: {
        plus: { monthlyBudgetCAD: plus },
        pro: { monthlyBudgetCAD: pro },
      },
      userOverrides,
      alerts: {
        thresholdsPercent: [80, 100],
        forecastOverrunEnabled: true,
        recipientEmails: ['finops@example.gc.ca'],
      },
    },
    createdBy: author,
    createdAt: now,
    updatedBy: author,
    updatedAt: now,
    publishedBy: author,
    publishedAt: now,
  });
};

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await mongoose.connect(mongoServer.getUri());
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
  if (originalPlusQuota == null) {
    delete process.env.QUOTA_PLUS;
  } else {
    process.env.QUOTA_PLUS = originalPlusQuota;
  }
  if (originalProQuota == null) {
    delete process.env.QUOTA_PRO;
  } else {
    process.env.QUOTA_PRO = originalProQuota;
  }
});

beforeEach(async () => {
  delete process.env.QUOTA_PLUS;
  delete process.env.QUOTA_PRO;
  await mongoose.connection.dropDatabase();
});

describe('MonthlyUsage CAD envelopes', () => {
  it('uses CAD $10 for Plus and CAD $50 for Pro by default', () => {
    expect(getQuotaForAccountType('Plus')).toBe(10_000_000);
    expect(getQuotaForAccountType('Pro')).toBe(50_000_000);
  });

  it('selects the account envelope and preserves a custom quota', async () => {
    const proUser = await createUser('Pro');
    await expect(checkUsage({ userId: proUser, amount: 1 })).resolves.toMatchObject({
      canSpend: true,
      quota: 50_000_000,
    });

    await setCustomQuota(proUser, 12_345_678);
    await expect(checkUsage({ userId: proUser, amount: 1 })).resolves.toMatchObject({
      canSpend: true,
      quota: 12_345_678,
    });
  });

  it('allows an in-flight request to finish above quota and blocks the next billable request', async () => {
    const plusUser = await createUser('Plus');
    await setCustomQuota(plusUser, 100);
    await incrementUsage({ userId: plusUser, amount: 90 });

    await expect(checkUsage({ userId: plusUser, amount: 5 })).resolves.toMatchObject({
      canSpend: true,
      currentUsage: 90,
      newUsage: 95,
    });

    await incrementUsage({ userId: plusUser, amount: 20 });
    await expect(checkUsage({ userId: plusUser, amount: 1 })).resolves.toMatchObject({
      canSpend: false,
      currentUsage: 110,
      newUsage: 111,
      remaining: 0,
      quota: 100,
    });
  });

  it('uses the published tier envelope as a soft request boundary', async () => {
    const plusUser = await createUser('Plus');
    await publishPolicy({ plus: 0.0001 });
    await incrementUsage({ userId: plusUser, amount: 90 });

    await expect(checkUsage({ userId: plusUser, amount: 50 })).resolves.toMatchObject({
      canSpend: true,
      source: 'published',
      envelopeScope: 'plus',
      currentUsage: 90,
      newUsage: 140,
      quota: 100,
      policyVersion: 1,
    });

    await incrementUsage({ userId: plusUser, amount: 50 });
    await expect(checkUsage({ userId: plusUser, amount: 1 })).resolves.toMatchObject({
      canSpend: false,
      currentUsage: 140,
      limitScope: 'user',
      remaining: 0,
      quota: 100,
    });
  });

  it('allows a zero-credit PTU request after the user and organization envelopes are reached', async () => {
    const plusUser = await createUser('Plus');
    await publishPolicy({ plus: 0.0001, organization: 0.0001 });
    await incrementUsage({ userId: plusUser, amount: 100 });

    await expect(checkUsage({ userId: plusUser, amount: 0 })).resolves.toMatchObject({
      canSpend: true,
      currentUsage: 100,
      limitScope: 'organization',
    });
  });

  it('admits exact PTU models above quota even without a usable token estimate, while blocking paid models', async () => {
    const user = await createUser('Plus');
    await setCustomQuota(user, 100);
    await incrementUsage({ userId: user, amount: 110 });
    await ModelBillingConfig.create({
      ptuBillingEntries: [{ modelKey: 'gpt-5.1', creditMultiplier: 0 }],
      scopedEndpoints: ['azureOpenAI'],
    });
    await invalidateModelBillingCache();
    const params = {
      req: { config: { config: {} } },
      user,
      model: 'gpt-5.1',
      endpoint: 'azureOpenAI',
      tokenType: 'prompt',
      amount: 100,
    };

    for (const amount of [100, undefined, NaN]) {
      await expect(checkBalanceRecord({ ...params, amount })).resolves.toMatchObject({
        canSpend: true,
        tokenCost: 0,
        usage: 110,
        remaining: 0,
        billingPolicy: { isPtuBacked: true },
      });
    }
    for (const routing of [
      { endpoint: 'agents', provider: 'azure' },
      { endpoint: 'azureAssistants' },
    ]) {
      await expect(checkBalanceRecord({ ...params, ...routing })).resolves.toMatchObject({
        canSpend: true,
        tokenCost: 0,
      });
    }
    for (const routing of [{ model: 'gpt-5.1-chat' }, { endpoint: 'openAI' }]) {
      await expect(checkBalanceRecord({ ...params, ...routing })).resolves.toMatchObject({
        canSpend: false,
        billingPolicy: { isPtuBacked: false },
      });
    }
  });

  it('applies a published user override instead of the tier envelope', async () => {
    const proUser = await createUser('Pro');
    await publishPolicy({
      pro: 50,
      userOverrides: [{ userId: proUser.toString(), monthlyBudgetCAD: 0.0002 }],
    });
    await incrementUsage({ userId: proUser, amount: 200 });

    await expect(checkUsage({ userId: proUser, amount: 1 })).resolves.toMatchObject({
      canSpend: false,
      envelopeScope: 'user_override',
      quota: 200,
      limitScope: 'user',
    });
  });

  it('blocks a new billable request when the organization envelope is reached', async () => {
    const firstUser = await createUser('Plus');
    const secondUser = await createUser('Pro');
    await publishPolicy({ plus: 1, pro: 1, organization: 0.00015 });
    await incrementUsage({ userId: firstUser, amount: 150 });

    await expect(checkUsage({ userId: secondUser, amount: 1 })).resolves.toMatchObject({
      canSpend: false,
      limitScope: 'organization',
      organization: {
        usage: 150,
        quota: 150,
        remaining: 0,
        exceeded: true,
      },
    });
  });

  it('resets usage without discarding the custom monthly envelope', async () => {
    const plusUser = await createUser('Plus');
    await setCustomQuota(plusUser, 250);
    await incrementUsage({ userId: plusUser, amount: 200 });

    await resetUsage(plusUser);

    const record = await MonthlyUsage.findOne({
      user: plusUser,
      month: getCurrentMonth(),
    }).lean();
    expect(record).toMatchObject({ usage: 0, customQuota: 250 });
  });

  it('summarizes current-period credits by model, reasoning effort, and token type', async () => {
    const userId = await createUser('Plus');
    const periodStart = new Date(Date.now() - 60_000);
    const beforePeriod = new Date(periodStart.getTime() - 60_000);
    const now = new Date();

    await Message.collection.insertMany([
      {
        messageId: 'sol-response',
        conversationId: 'conversation-1',
        user: userId.toString(),
        isCreatedByUser: false,
        text: 'This content must not be needed for the usage summary.',
        metadata: { reasoningDebug: { effort: 'high', reasoningTokens: 125 } },
        createdAt: now,
        updatedAt: now,
      },
      {
        messageId: 'terra-response',
        conversationId: 'conversation-2',
        user: userId.toString(),
        isCreatedByUser: false,
        metadata: { forwardedReasoning: { reasoning_effort: 'low' } },
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await Transaction.collection.insertMany([
      {
        user: userId,
        tokenType: 'prompt',
        model: 'azure/deployment-name',
        billingModelId: 'gpt-5.6-sol',
        messageId: 'sol-response',
        tokenValue: -400,
        userCredits: 400,
        createdAt: now,
        updatedAt: now,
      },
      {
        user: userId,
        tokenType: 'completion',
        model: 'azure/deployment-name',
        billingModelId: 'gpt-5.6-sol',
        messageId: 'sol-response',
        tokenValue: -300,
        userCredits: 300,
        createdAt: now,
        updatedAt: now,
      },
      {
        user: userId,
        tokenType: 'prompt',
        model: 'openai/gpt-5.6-terra',
        messageId: 'terra-response',
        tokenValue: -200,
        createdAt: now,
        updatedAt: now,
      },
      {
        user: userId,
        tokenType: 'completion',
        tokenValue: -100,
        createdAt: now,
        updatedAt: now,
      },
      {
        user: userId,
        tokenType: 'completion',
        model: 'gpt-5.6-sol',
        tokenValue: -50,
        createdAt: beforePeriod,
        updatedAt: beforePeriod,
      },
    ]);

    await expect(
      getMonthlyUsageBreakdown({ userId, periodStart, currentUsage: 1_000 }),
    ).resolves.toEqual({
      periodStart: periodStart.toISOString(),
      totalCredits: 1_000,
      byModel: [
        { key: 'gpt-5.6-sol', credits: 700, percentage: 70 },
        { key: 'gpt-5.6-terra', credits: 200, percentage: 20 },
        { key: 'unattributed', credits: 100, percentage: 10 },
      ],
      byReasoningEffort: [
        { key: 'high', credits: 700, percentage: 70 },
        { key: 'low', credits: 200, percentage: 20 },
        { key: 'unattributed', credits: 100, percentage: 10 },
      ],
      byTokenType: [
        { key: 'prompt', credits: 600, percentage: 60 },
        { key: 'completion', credits: 400, percentage: 40 },
      ],
    });
  });

  it('uses conversation settings when legacy messages do not have reasoning metadata', async () => {
    const userId = await createUser('Plus');
    const periodStart = new Date(Date.now() - 60_000);
    const now = new Date();

    await Conversation.collection.insertMany([
      {
        conversationId: 'explicit-conversation',
        user: userId.toString(),
        endpoint: 'azureOpenAI',
        model: 'gpt-5.6-terra',
        reasoning_effort: 'high',
        createdAt: now,
        updatedAt: now,
      },
      {
        conversationId: 'automatic-conversation',
        user: userId.toString(),
        endpoint: 'azureOpenAI',
        model: 'gpt-5.6-sol',
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await Message.collection.insertMany([
      {
        messageId: 'explicit-response',
        conversationId: 'explicit-conversation',
        user: userId.toString(),
        isCreatedByUser: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        messageId: 'automatic-response',
        conversationId: 'automatic-conversation',
        user: userId.toString(),
        isCreatedByUser: false,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    await Transaction.collection.insertMany([
      {
        user: userId,
        tokenType: 'prompt',
        model: 'gpt-5.6-terra',
        messageId: 'explicit-response',
        conversationId: 'explicit-conversation',
        tokenValue: -400,
        createdAt: now,
        updatedAt: now,
      },
      {
        user: userId,
        tokenType: 'prompt',
        model: 'gpt-5.6-sol',
        messageId: 'automatic-response',
        conversationId: 'automatic-conversation',
        tokenValue: -600,
        createdAt: now,
        updatedAt: now,
      },
    ]);

    const breakdown = await getMonthlyUsageBreakdown({
      userId,
      periodStart,
      currentUsage: 1_000,
    });

    expect(breakdown.byReasoningEffort).toEqual([
      { key: 'auto', credits: 600, percentage: 60 },
      { key: 'high', credits: 400, percentage: 40 },
    ]);
  });
});
