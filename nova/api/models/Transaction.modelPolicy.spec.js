const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { recordCollectedUsage } = require('@librechat/api');

let mockBillingPolicy;
jest.mock('~/server/services/ModelBillingService', () => ({
  resolveModelBillingPolicy: jest.fn(async () => mockBillingPolicy),
}));

const { MonthlyUsage, Transaction } = require('~/db/models');
const { spendStructuredTokens, spendTokens } = require('./spendTokens');
const { createStructuredTransaction, createTransaction } = require('./Transaction');

let mongoServer;

const publishedPolicy = {
  source: 'model_policy',
  policyVersion: 12,
  catalogueVersion: 'b'.repeat(64),
  assignmentRole: 'work_default',
  modelId: 'azureOpenAI:gpt-5.6-sol',
  pricing: {
    inputCadPerMillion: 2.25,
    outputCadPerMillion: 18,
    cachedInputCadPerMillion: 0.225,
  },
  isPtuBacked: false,
  userMultiplier: 1,
  finopsMultiplier: 1,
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
  mockBillingPolicy = publishedPolicy;
  await mongoose.connection.dropDatabase();
});

describe('legacy API transaction model-policy pricing', () => {
  it('records Deep Research usage in transactions and MonthlyUsage at policy prices', async () => {
    const user = new mongoose.Types.ObjectId();
    const writes = [];
    const deepResearchPolicy = {
      ...publishedPolicy,
      assignmentRole: 'deep_research',
    };

    await recordCollectedUsage(
      {
        spendTokens: (...args) => {
          const write = spendTokens(...args);
          writes.push(write);
          return write;
        },
        spendStructuredTokens: (...args) => {
          const write = spendStructuredTokens(...args);
          writes.push(write);
          return write;
        },
      },
      {
        user: user.toString(),
        tenantId: 'tenant-1',
        conversationId: 'research-conversation-1',
        messageId: 'research-response-1',
        context: 'deep_research',
        endpoint: 'agents',
        provider: 'azureOpenAI',
        agent_id: 'agent-1',
        model: 'gpt-5.6-sol',
        balance: { enabled: true },
        transactions: { enabled: true },
        billingPolicy: deepResearchPolicy,
        collectedUsage: [
          {
            input_tokens: 1000,
            output_tokens: 300,
            total_tokens: 1300,
            input_token_details: { cache_read: 400 },
            output_token_details: { reasoning: 200 },
            model: 'gpt-5.6-sol',
            endpoint: 'agents',
            provider: 'azureOpenAI',
          },
        ],
      },
    );
    await Promise.all(writes);

    const transactions = await Transaction.find({ user }).sort({ tokenType: 1 }).lean();
    const usage = await MonthlyUsage.findOne({ user }).lean();
    expect(transactions).toHaveLength(2);
    expect(transactions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          tokenType: 'prompt',
          inputTokens: -600,
          readTokens: -400,
          userCredits: 1440,
          context: 'deep_research',
          conversationId: 'research-conversation-1',
          messageId: 'research-response-1',
          tenantId: 'tenant-1',
          agent_id: 'agent-1',
          assignmentRole: 'deep_research',
        }),
        expect.objectContaining({
          tokenType: 'completion',
          rawAmount: -300,
          userCredits: 5400,
          assignmentRole: 'deep_research',
        }),
      ]),
    );
    expect(usage?.usage).toBe(6840);
  });

  it('persists direct-CAD rates and immutable policy attribution', async () => {
    const user = new mongoose.Types.ObjectId();
    await createTransaction({
      user,
      conversationId: 'api-direct-cad',
      model: 'gpt-5.6-sol',
      endpoint: 'azureOpenAI',
      context: 'message',
      tokenType: 'completion',
      rawAmount: -100,
      balance: { enabled: true },
    });

    const transaction = await Transaction.findOne({ user }).lean();
    expect(transaction).toMatchObject({
      rate: 18,
      tokenValue: -1_800,
      finopsTokenValue: -1_800,
      userCredits: 1_800,
      estimatedCadCost: 0.0018,
      pricingSource: 'model_policy',
      pricingPolicyVersion: 12,
      pricingCatalogueVersion: 'b'.repeat(64),
      assignmentRole: 'work_default',
      billingModelId: 'azureOpenAI:gpt-5.6-sol',
      isPtuBacked: false,
      pricingSnapshot: publishedPolicy.pricing,
    });
  });

  it('falls back to the input rate for cache writes when no cache-write rate is published', async () => {
    const user = new mongoose.Types.ObjectId();
    await createStructuredTransaction({
      user,
      conversationId: 'api-direct-cad-cache',
      model: 'gpt-5.6-sol',
      endpoint: 'azureOpenAI',
      context: 'message',
      tokenType: 'prompt',
      inputTokens: -100,
      writeTokens: -20,
      readTokens: -200,
      balance: { enabled: true },
    });

    const expectedCredits = 100 * 2.25 + 20 * 2.25 + 200 * 0.225;
    const transaction = await Transaction.findOne({ user }).lean();
    expect(transaction?.rateDetail).toEqual({ input: 2.25, write: 2.25, read: 0.225 });
    expect(transaction?.userCredits).toBe(expectedCredits);
    expect(transaction?.estimatedCadCost).toBe(expectedCredits / 1_000_000);
  });

  it('prices cache writes at the published cache-write rate when one is set', async () => {
    const user = new mongoose.Types.ObjectId();
    mockBillingPolicy = {
      ...publishedPolicy,
      pricing: { ...publishedPolicy.pricing, cacheWriteCadPerMillion: 2.8125 },
    };

    await createStructuredTransaction({
      user,
      conversationId: 'api-direct-cad-cache-write',
      model: 'gpt-5.6-sol',
      endpoint: 'azureOpenAI',
      context: 'message',
      tokenType: 'prompt',
      inputTokens: -100,
      writeTokens: -20,
      readTokens: -200,
      balance: { enabled: true },
    });

    const expectedCredits = 100 * 2.25 + 20 * 2.8125 + 200 * 0.225;
    const transaction = await Transaction.findOne({ user }).lean();
    expect(transaction?.rateDetail).toEqual({ input: 2.25, write: 2.8125, read: 0.225 });
    expect(transaction?.userCredits).toBe(expectedCredits);
    expect(transaction?.estimatedCadCost).toBe(expectedCredits / 1_000_000);
    expect(transaction?.pricingSnapshot).toMatchObject({ cacheWriteCadPerMillion: 2.8125 });
  });

  it('records zero credits and zero marginal CAD cost when the active model is PTU-backed', async () => {
    mockBillingPolicy = {
      ...publishedPolicy,
      modelId: 'azureOpenAI:gpt-5.1',
      isPtuBacked: true,
      userMultiplier: 0,
      finopsMultiplier: 0,
    };
    const user = new mongoose.Types.ObjectId();
    await createTransaction({
      user,
      conversationId: 'api-ptu',
      model: 'gpt-5.1',
      endpoint: 'azureOpenAI',
      context: 'title',
      tokenType: 'prompt',
      rawAmount: -1_000_000,
      balance: { enabled: true },
    });

    const transaction = await Transaction.findOne({ user }).lean();
    const usage = await MonthlyUsage.findOne({ user }).lean();
    expect(transaction).toMatchObject({
      tokenValue: 0,
      finopsTokenValue: 0,
      userCredits: 0,
      estimatedCadCost: 0,
      isPtuBacked: true,
    });
    expect(usage?.usage).toBe(0);
  });

  it('continues to read historical transaction rows without new attribution fields', async () => {
    const user = new mongoose.Types.ObjectId();
    await Transaction.collection.insertOne({
      user,
      conversationId: 'historical',
      tokenType: 'prompt',
      model: 'gpt-5.1',
      tokenValue: -500,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const transaction = await Transaction.findOne({ user }).lean();
    expect(transaction).toMatchObject({ tokenValue: -500, conversationId: 'historical' });
    expect(transaction?.pricingSource).toBeUndefined();
    expect(transaction?.pricingPolicyVersion).toBeUndefined();
    expect(transaction?.userCredits).toBeUndefined();
  });
});
