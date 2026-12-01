import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { createModels } from '../models';
import { createMethods } from './index';
import { getCadMultiplier, getCadCacheMultiplier } from './tx';

jest.mock('@librechat/api', () => ({
  matchModelName: (modelName: string) => modelName,
  findMatchingPattern: (
    modelName: string,
    tokensMap: Record<string, number | Record<string, number>>,
  ) => {
    const lowerModelName = modelName.toLowerCase();
    return Object.keys(tokensMap)
      .reverse()
      .find((key) => lowerModelName.includes(key));
  },
}));

type DataSchemaModels = ReturnType<typeof createModels>;
type DataSchemaMethods = ReturnType<typeof createMethods>;

const getCurrentMonth = () => new Date().toISOString().slice(0, 7);

describe('spendTokens', () => {
  let mongoServer: MongoMemoryServer;
  let userId: mongoose.Types.ObjectId;
  let Transaction: DataSchemaModels['Transaction'];
  let Balance: DataSchemaModels['Balance'];
  let MonthlyUsage: DataSchemaModels['MonthlyUsage'];
  let spendTokens: DataSchemaMethods['spendTokens'];
  let spendStructuredTokens: DataSchemaMethods['spendStructuredTokens'];
  let createAutoRefillTransaction: DataSchemaMethods['createAutoRefillTransaction'];

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());
    const models = createModels(mongoose);
    const methods = createMethods(mongoose);
    Transaction = models.Transaction;
    Balance = models.Balance;
    MonthlyUsage = models.MonthlyUsage;
    spendTokens = methods.spendTokens;
    spendStructuredTokens = methods.spendStructuredTokens;
    createAutoRefillTransaction = methods.createAutoRefillTransaction;
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await Transaction.deleteMany({});
    await Balance.deleteMany({});
    await MonthlyUsage.deleteMany({});

    userId = new mongoose.Types.ObjectId();
  });

  it('should create transactions for both prompt and completion tokens', async () => {
    const txData = {
      user: userId,
      conversationId: 'test-convo',
      model: 'gpt-3.5-turbo',
      context: 'test',
      balance: { enabled: true },
    };
    const tokenUsage = {
      promptTokens: 100,
      completionTokens: 50,
    };

    await spendTokens(txData, tokenUsage);

    const transactions = await Transaction.find({ user: userId }).sort({ tokenType: 1 });
    expect(transactions).toHaveLength(2);
    expect(transactions[0].tokenType).toBe('completion');
    expect(transactions[0].rawAmount).toBe(-50);
    expect(transactions[1].tokenType).toBe('prompt');
    expect(transactions[1].rawAmount).toBe(-100);

    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeDefined();
    expect(usageRecord.usage).toBeGreaterThan(0);
  });

  it('should handle zero completion tokens', async () => {
    const txData = {
      user: userId,
      conversationId: 'test-convo',
      model: 'gpt-3.5-turbo',
      context: 'test',
      balance: { enabled: true },
    };
    const tokenUsage = {
      promptTokens: 100,
      completionTokens: 0,
    };

    await spendTokens(txData, tokenUsage);

    const transactions = await Transaction.find({ user: userId }).sort({ tokenType: 1 });
    expect(transactions).toHaveLength(2);
    expect(transactions[0].tokenType).toBe('completion');
    expect(Math.abs(transactions[0].rawAmount)).toBe(0);
    expect(transactions[1].tokenType).toBe('prompt');
    expect(transactions[1].rawAmount).toBe(-100);

    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeDefined();
  });

  it('should create an image_generation transaction for detailed image usage', async () => {
    const model = 'gpt-image-1';
    const txData = {
      user: userId,
      conversationId: 'test-image-convo',
      model,
      context: 'image_generation',
      balance: { enabled: true },
    };

    const tokenUsage = {
      textPromptTokens: 120,
      imagePromptTokens: 30,
      completionTokens: 500,
    };

    await spendTokens(txData, tokenUsage);

    const transactions = await Transaction.find({ user: userId });
    expect(transactions).toHaveLength(1);
    expect(transactions[0].tokenType).toBe('image_generation');
    expect(transactions[0].rawAmount).toBe(-(120 + 30 + 500));
    expect(transactions[0].tokenValue).toBeLessThan(0);

    const textMultiplier = getCadMultiplier({ model, tokenType: 'text_prompt' });
    const imageMultiplier = getCadMultiplier({ model, tokenType: 'image_prompt' });
    const completionMultiplier = getCadMultiplier({ model, tokenType: 'completion' });
    const expectedCost =
      tokenUsage.textPromptTokens * textMultiplier +
      tokenUsage.imagePromptTokens * imageMultiplier +
      tokenUsage.completionTokens * completionMultiplier;

    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeDefined();
    expect(usageRecord.usage).toBeCloseTo(expectedCost, 0);
  });

  it('should handle undefined token counts', async () => {
    const txData = {
      user: userId,
      conversationId: 'test-convo',
      model: 'gpt-3.5-turbo',
      context: 'test',
      balance: { enabled: true },
    };

    await spendTokens(txData, {});

    const transactions = await Transaction.find({ user: userId });
    expect(transactions).toHaveLength(0);

    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeNull();
  });

  it('should not update balance when the balance feature is disabled', async () => {
    const txData = {
      user: userId,
      conversationId: 'test-convo',
      model: 'gpt-3.5-turbo',
      context: 'test',
      balance: { enabled: false },
    };
    const tokenUsage = {
      promptTokens: 100,
      completionTokens: 50,
    };

    await spendTokens(txData, tokenUsage);

    const transactions = await Transaction.find({ user: userId });
    expect(transactions).toHaveLength(2);

    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeNull();
  });

  it('should record usage for large spends', async () => {
    const txData = {
      user: userId,
      conversationId: 'test-convo',
      model: 'gpt-4',
      context: 'test',
      balance: { enabled: true },
    };

    const tokenUsage = {
      promptTokens: 1000,
      completionTokens: 500,
    };

    await spendTokens(txData, tokenUsage);

    const transactions = await Transaction.find({ user: userId }).sort({ tokenType: 1 });
    expect(transactions).toHaveLength(2);

    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeDefined();
    expect(usageRecord.usage).toBeGreaterThan(0);
  });

  it('should accumulate usage across multiple spends', async () => {
    const txData1 = {
      user: userId,
      conversationId: 'test-convo-1',
      model: 'gpt-4',
      context: 'test',
      balance: { enabled: true },
    };

    await spendTokens(txData1, {
      promptTokens: 100,
      completionTokens: 50,
    });

    const txData2 = {
      user: userId,
      conversationId: 'test-convo-2',
      model: 'gpt-4',
      context: 'test',
      balance: { enabled: true },
    };

    await spendTokens(txData2, {
      promptTokens: 200,
      completionTokens: 100,
    });

    const transactions = await Transaction.find({ user: userId });
    expect(transactions).toHaveLength(4);

    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeDefined();
    expect(usageRecord.usage).toBeGreaterThan(0);
  });

  it('should ensure tokenValue is always negative for spending tokens', async () => {
    const models = ['gpt-3.5-turbo', 'gpt-4', 'claude-3-5-sonnet'];

    for (const model of models) {
      const txData = {
        user: userId,
        conversationId: `test-convo-${model}`,
        model,
        context: 'test',
        balance: { enabled: true },
      };

      await spendTokens(txData, {
        promptTokens: 100,
        completionTokens: 50,
      });

      const transactions = await Transaction.find({
        user: userId,
        model,
      });

      transactions.forEach((tx) => {
        expect(tx.tokenValue).toBeLessThan(0);
      });
    }
  });

  it('should handle structured transactions in sequence', async () => {
    const txData1 = {
      user: userId,
      conversationId: 'test-convo-1',
      model: 'claude-3-5-sonnet',
      context: 'test',
      balance: { enabled: true },
    };

    await spendStructuredTokens(txData1, {
      promptTokens: {
        input: 10,
        write: 100,
        read: 5,
      },
      completionTokens: 50,
    });

    const txData2 = {
      user: userId,
      conversationId: 'test-convo-2',
      model: 'claude-3-5-sonnet',
      context: 'test',
      balance: { enabled: true },
    };

    await spendStructuredTokens(txData2, {
      promptTokens: {
        input: 20,
        write: 200,
        read: 10,
      },
      completionTokens: 100,
    });

    const transactions = await Transaction.find({ user: userId });
    expect(transactions).toHaveLength(4);

    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeDefined();
    expect(usageRecord.usage).toBeGreaterThan(0);
  });

  it('should record usage when spending structured tokens', async () => {
    const txData = {
      user: userId,
      conversationId: 'test-convo',
      model: 'claude-3-5-sonnet',
      context: 'test',
      balance: { enabled: true },
    };

    const result = await spendStructuredTokens(txData, {
      promptTokens: {
        input: 100,
        write: 1000,
        read: 50,
      },
      completionTokens: 500,
    });

    const transactions = await Transaction.find({ user: userId }).sort({ tokenType: 1 });
    expect(transactions).toHaveLength(2);

    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeDefined();
    expect(usageRecord.usage).toBeGreaterThan(0);
    expect(result.prompt).toBeDefined();
  });

  it('should handle multiple concurrent transactions correctly with a high balance', async () => {
    const conversationId = 'test-concurrent-convo';
    const model = 'gpt-4';

    const collectedUsage = Array.from({ length: 50 }, (_, i) => ({
      model,
      input_tokens: 100 + i * 10,
      output_tokens: 50 + i * 5,
      input_token_details: {
        cache_creation: i % 2 === 0 ? 20 : 0,
        cache_read: i % 3 === 0 ? 10 : 0,
      },
    }));

    const promises = [];
    let expectedTotalSpend = 0;

    for (const usage of collectedUsage) {
      const cacheCreation = Number(usage.input_token_details?.cache_creation) || 0;
      const cacheRead = Number(usage.input_token_details?.cache_read) || 0;

      const txMetadata = {
        context: 'message',
        conversationId,
        user: userId,
        model: usage.model,
        balance: { enabled: true },
      };

      const promptTokens = usage.input_tokens;
      const completionTokens = usage.output_tokens;
      const promptRate = getCadMultiplier({ model: 'gpt-4', tokenType: 'prompt' });
      const completionRate = getCadMultiplier({ model: 'gpt-4', tokenType: 'completion' });
      const cacheWriteRate =
        getCadCacheMultiplier({ model: 'gpt-4', cacheType: 'write' }) ?? promptRate;
      const cacheReadRate =
        getCadCacheMultiplier({ model: 'gpt-4', cacheType: 'read' }) ?? promptRate;

      if (cacheCreation === 0 && cacheRead === 0) {
        expectedTotalSpend += promptTokens * promptRate;
        expectedTotalSpend += completionTokens * completionRate;
        promises.push(spendTokens(txMetadata, { promptTokens, completionTokens }));
      } else {
        expectedTotalSpend += promptTokens * promptRate;
        expectedTotalSpend += cacheCreation * cacheWriteRate;
        expectedTotalSpend += cacheRead * cacheReadRate;
        expectedTotalSpend += completionTokens * completionRate;
        promises.push(
          spendStructuredTokens(txMetadata, {
            promptTokens: {
              input: promptTokens,
              write: cacheCreation,
              read: cacheRead,
            },
            completionTokens,
          }),
        );
      }
    }

    await Promise.all(promises);

    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeDefined();
    expect(usageRecord.usage).toBeCloseTo(expectedTotalSpend, 0);

    const transactions = await Transaction.find({
      user: userId,
      conversationId,
    });

    expect(transactions.length).toBeGreaterThanOrEqual(collectedUsage.length);
  });

  it('should handle multiple concurrent balance increases correctly', async () => {
    await Balance.create({
      user: userId,
      tokenCredits: 0,
    });

    const promises = [];
    for (let i = 0; i < 25; i++) {
      promises.push(
        createAutoRefillTransaction({
          user: userId,
          tokenType: 'credits',
          context: 'concurrent-refill-test',
          rawAmount: 1000,
          balance: { enabled: true },
        }),
      );
    }

    const results = await Promise.all(promises);
    const finalBalance = await Balance.findOne({ user: userId });
    expect(finalBalance).toBeDefined();
    expect(finalBalance.tokenCredits).toBeCloseTo(25000, 0);

    const transactions = await Transaction.find({
      user: userId,
      context: 'concurrent-refill-test',
    });

    expect(transactions.length).toBe(25);

    const totalIncrementReported = results.reduce((sum, result) => {
      return sum + (result?.transaction?.rawAmount || 0);
    }, 0);
    expect(totalIncrementReported).toBe(25000);

    const totalRawAmountFromDb = transactions.reduce((sum, tx) => sum + tx.rawAmount, 0);
    expect(totalRawAmountFromDb).toBeCloseTo(25000, 0);
  });

  it('should create structured transactions for both prompt and completion tokens', async () => {
    const txData = {
      user: userId,
      conversationId: 'test-convo',
      model: 'claude-3-5-sonnet',
      context: 'test',
      balance: { enabled: true },
    };
    const tokenUsage = {
      promptTokens: {
        input: 10,
        write: 100,
        read: 5,
      },
      completionTokens: 50,
    };

    const result = await spendStructuredTokens(txData, tokenUsage);

    const transactions = await Transaction.find({ user: userId }).sort({ tokenType: 1 });
    expect(transactions).toHaveLength(2);
    expect(transactions[0].tokenType).toBe('completion');
    expect(transactions[0].rawAmount).toBe(-50);
    expect(transactions[1].tokenType).toBe('prompt');
    expect(transactions[1].inputTokens).toBe(-10);
    expect(transactions[1].writeTokens).toBe(-100);
    expect(transactions[1].readTokens).toBe(-5);

    expect(result).toEqual({
      prompt: expect.objectContaining({
        user: userId.toString(),
        prompt: expect.any(Number),
      }),
      completion: expect.objectContaining({
        user: userId.toString(),
        completion: expect.any(Number),
      }),
    });

    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeDefined();
    expect(usageRecord.usage).toBeGreaterThan(0);
  });
});
