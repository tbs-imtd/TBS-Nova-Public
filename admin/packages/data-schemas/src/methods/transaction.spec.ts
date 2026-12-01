import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { EModelEndpoint } from 'librechat-data-provider';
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

let mongoServer: MongoMemoryServer;
let ModelBillingConfig: DataSchemaModels['ModelBillingConfig'];
let MonthlyUsage: DataSchemaModels['MonthlyUsage'];
let Transaction: DataSchemaModels['Transaction'];
let spendTokens: DataSchemaMethods['spendTokens'];
let spendStructuredTokens: DataSchemaMethods['spendStructuredTokens'];
let createTransaction: DataSchemaMethods['createTransaction'];
let createStructuredTransaction: DataSchemaMethods['createStructuredTransaction'];

const getCurrentMonth = () => new Date().toISOString().slice(0, 7);

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  const mongoUri = mongoServer.getUri();
  await mongoose.connect(mongoUri);
  const models = createModels(mongoose);
  const methods = createMethods(mongoose);
  ModelBillingConfig = models.ModelBillingConfig;
  MonthlyUsage = models.MonthlyUsage;
  Transaction = models.Transaction;
  spendTokens = methods.spendTokens;
  spendStructuredTokens = methods.spendStructuredTokens;
  createTransaction = methods.createTransaction;
  createStructuredTransaction = methods.createStructuredTransaction;
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongoServer.stop();
});

beforeEach(async () => {
  await mongoose.connection.dropDatabase();
});

describe('Regular Token Spending Tests', () => {
  test('Monthly usage should increase when spending tokens with spendTokens', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'gpt-3.5-turbo';
    const txData = {
      user: userId,
      conversationId: 'test-conversation-id',
      model,
      context: 'test',
      endpointTokenConfig: null,
      balance: { enabled: true },
    };

    const tokenUsage = {
      promptTokens: 100,
      completionTokens: 50,
    };

    // Act
    await spendTokens(txData, tokenUsage);

    // Assert
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    const promptMultiplier = getCadMultiplier({ model, tokenType: 'prompt' });
    const completionMultiplier = getCadMultiplier({ model, tokenType: 'completion' });
    const expectedTotalCost = 100 * promptMultiplier + 50 * completionMultiplier;

    expect(usageRecord).toBeDefined();
    expect(usageRecord.usage).toBeCloseTo(expectedTotalCost, 0);
  });

  test('spendTokens should handle zero completion tokens', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'gpt-3.5-turbo';
    const txData = {
      user: userId,
      conversationId: 'test-conversation-id',
      model,
      context: 'test',
      endpointTokenConfig: null,
      balance: { enabled: true },
    };

    const tokenUsage = {
      promptTokens: 100,
      completionTokens: 0,
    };

    // Act
    await spendTokens(txData, tokenUsage);

    // Assert
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    const promptMultiplier = getCadMultiplier({ model, tokenType: 'prompt' });
    const expectedCost = 100 * promptMultiplier;
    expect(usageRecord).toBeDefined();
    expect(usageRecord.usage).toBeCloseTo(expectedCost, 0);
  });

  test('spendTokens should handle undefined token counts', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'gpt-3.5-turbo';
    const txData = {
      user: userId,
      conversationId: 'test-conversation-id',
      model,
      context: 'test',
      endpointTokenConfig: null,
      balance: { enabled: true },
    };

    const tokenUsage = {};

    // Act
    const result = await spendTokens(txData, tokenUsage);

    // Assert: No transaction should be created
    expect(result).toBeUndefined();
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeNull();
  });

  test('spendTokens should handle only prompt tokens', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'gpt-3.5-turbo';
    const txData = {
      user: userId,
      conversationId: 'test-conversation-id',
      model,
      context: 'test',
      endpointTokenConfig: null,
      balance: { enabled: true },
    };

    const tokenUsage = { promptTokens: 100 };

    // Act
    await spendTokens(txData, tokenUsage);

    // Assert
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    const promptMultiplier = getCadMultiplier({ model, tokenType: 'prompt' });
    const expectedCost = 100 * promptMultiplier;
    expect(usageRecord).toBeDefined();
    expect(usageRecord.usage).toBeCloseTo(expectedCost, 0);
  });

  test('spendTokens should not update balance when balance feature is disabled', async () => {
    // Arrange: Balance config is now passed directly in txData
    const userId = new mongoose.Types.ObjectId();

    const model = 'gpt-3.5-turbo';
    const txData = {
      user: userId,
      conversationId: 'test-conversation-id',
      model,
      context: 'test',
      endpointTokenConfig: null,
      balance: { enabled: false },
    };

    const tokenUsage = {
      promptTokens: 100,
      completionTokens: 50,
    };

    // Act
    await spendTokens(txData, tokenUsage);

    // Assert: Monthly usage should remain unchanged.
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeNull();
  });
});

describe('Structured Token Spending Tests', () => {
  test('Monthly usage should increase when spending a large number of structured tokens', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'claude-3-5-sonnet';
    const txData = {
      user: userId,
      conversationId: 'c23a18da-706c-470a-ac28-ec87ed065199',
      model,
      context: 'message',
      endpointTokenConfig: null,
      balance: { enabled: true },
    };

    const tokenUsage = {
      promptTokens: {
        input: 11,
        write: 140522,
        read: 0,
      },
      completionTokens: 5,
    };

    const promptMultiplier = getCadMultiplier({ model, tokenType: 'prompt' });
    const completionMultiplier = getCadMultiplier({ model, tokenType: 'completion' });
    const writeMultiplier = getCadCacheMultiplier({ model, cacheType: 'write' });
    const readMultiplier = getCadCacheMultiplier({ model, cacheType: 'read' });

    // Act
    const result = await spendStructuredTokens(txData, tokenUsage);

    // Calculate expected costs.
    const expectedPromptCost =
      tokenUsage.promptTokens.input * promptMultiplier +
      tokenUsage.promptTokens.write * writeMultiplier +
      tokenUsage.promptTokens.read * readMultiplier;
    const expectedCompletionCost = tokenUsage.completionTokens * completionMultiplier;
    const expectedTotalCost = expectedPromptCost + expectedCompletionCost;

    // Assert
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeDefined();
    expect(usageRecord.usage).toBeCloseTo(expectedTotalCost, 0);

    const expectedPromptTokenValue = expectedPromptCost;
    const expectedCompletionTokenValue = expectedCompletionCost;
    expect(result.prompt.prompt).toBeCloseTo(expectedPromptTokenValue, 1);
    expect(result.completion.completion).toBeCloseTo(expectedCompletionTokenValue, 1);
  });

  test('should handle zero completion tokens in structured spending', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'claude-3-5-sonnet';
    const txData = {
      user: userId,
      conversationId: 'test-convo',
      model,
      context: 'message',
      balance: { enabled: true },
    };

    const tokenUsage = {
      promptTokens: {
        input: 10,
        write: 100,
        read: 5,
      },
      completionTokens: 0,
    };

    const promptMultiplier = getCadMultiplier({ model, tokenType: 'prompt' });
    const writeMultiplier = getCadCacheMultiplier({ model, cacheType: 'write' });
    const readMultiplier = getCadCacheMultiplier({ model, cacheType: 'read' });

    // Act
    const result = await spendStructuredTokens(txData, tokenUsage);

    // Assert
    expect(result.prompt).toBeDefined();
    expect(result.completion).toBeUndefined();
    expect(result.prompt.prompt).toBeGreaterThan(0);

    const expectedPromptCost =
      tokenUsage.promptTokens.input * promptMultiplier +
      tokenUsage.promptTokens.write * writeMultiplier +
      tokenUsage.promptTokens.read * readMultiplier;
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeDefined();
    expect(usageRecord.usage).toBeCloseTo(expectedPromptCost, 0);
  });

  test('should handle only prompt tokens in structured spending', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'claude-3-5-sonnet';
    const txData = {
      user: userId,
      conversationId: 'test-convo',
      model,
      context: 'message',
      balance: { enabled: true },
    };

    const tokenUsage = {
      promptTokens: {
        input: 10,
        write: 100,
        read: 5,
      },
    };

    const promptMultiplier = getCadMultiplier({ model, tokenType: 'prompt' });
    const writeMultiplier = getCadCacheMultiplier({ model, cacheType: 'write' });
    const readMultiplier = getCadCacheMultiplier({ model, cacheType: 'read' });

    // Act
    const result = await spendStructuredTokens(txData, tokenUsage);

    // Assert
    expect(result.prompt).toBeDefined();
    expect(result.completion).toBeUndefined();
    expect(result.prompt.prompt).toBeGreaterThan(0);

    const expectedPromptCost =
      tokenUsage.promptTokens.input * promptMultiplier +
      tokenUsage.promptTokens.write * writeMultiplier +
      tokenUsage.promptTokens.read * readMultiplier;
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeDefined();
    expect(usageRecord.usage).toBeCloseTo(expectedPromptCost, 0);
  });

  test('should handle undefined token counts in structured spending', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'claude-3-5-sonnet';
    const txData = {
      user: userId,
      conversationId: 'test-convo',
      model,
      context: 'message',
      balance: { enabled: true },
    };

    const tokenUsage = {};

    // Act
    const result = await spendStructuredTokens(txData, tokenUsage);

    // Assert
    expect(result).toEqual({
      prompt: undefined,
      completion: undefined,
    });
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeNull();
  });

  test('should handle incomplete context for completion tokens', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'claude-3-5-sonnet';
    const cancelRate = 1.15;
    const txData = {
      user: userId,
      conversationId: 'test-convo',
      model,
      context: 'incomplete',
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

    // Act
    const result = await spendStructuredTokens(txData, tokenUsage);

    // Assert:
    const completionMultiplier = getCadMultiplier({ model, tokenType: 'completion' });
    expect(result.completion.completion).toBeCloseTo(
      tokenUsage.completionTokens * completionMultiplier * cancelRate,
      0,
    );
  });
});

describe('NaN Handling Tests', () => {
  test('should skip transaction creation when rawAmount is NaN', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'gpt-3.5-turbo';
    const txData = {
      user: userId,
      conversationId: 'test-conversation-id',
      model,
      context: 'test',
      endpointTokenConfig: null,
      rawAmount: NaN,
      tokenType: 'prompt',
      balance: { enabled: true },
    };

    // Act
    const result = await createTransaction(txData);

    // Assert: No transaction should be created and balance remains unchanged.
    expect(result).toBeUndefined();
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeNull();
  });
});

describe('Transactions Config Tests', () => {
  test('createTransaction should not save when transactions.enabled is false', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'gpt-3.5-turbo';
    const txData = {
      user: userId,
      conversationId: 'test-conversation-id',
      model,
      context: 'test',
      endpointTokenConfig: null,
      rawAmount: -100,
      tokenType: 'prompt',
      transactions: { enabled: false },
    };

    // Act
    const result = await createTransaction(txData);

    // Assert: No transaction should be created
    expect(result).toBeUndefined();
    const transactions = await Transaction.find({ user: userId });
    expect(transactions).toHaveLength(0);
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeNull();
  });

  test('createTransaction should save when transactions.enabled is true', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'gpt-3.5-turbo';
    const txData = {
      user: userId,
      conversationId: 'test-conversation-id',
      model,
      context: 'test',
      endpointTokenConfig: null,
      rawAmount: -100,
      tokenType: 'prompt',
      transactions: { enabled: true },
      balance: { enabled: true },
    };

    // Act
    const result = await createTransaction(txData);

    // Assert: Transaction should be created
    expect(result).toBeDefined();
    expect(result.usage).toBeGreaterThan(0);
    const transactions = await Transaction.find({ user: userId });
    expect(transactions).toHaveLength(1);
    expect(transactions[0].rawAmount).toBe(-100);
  });

  test('createTransaction should save when balance.enabled is true even if transactions config is missing', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'gpt-3.5-turbo';
    const txData = {
      user: userId,
      conversationId: 'test-conversation-id',
      model,
      context: 'test',
      endpointTokenConfig: null,
      rawAmount: -100,
      tokenType: 'prompt',
      balance: { enabled: true },
      // No transactions config provided
    };

    // Act
    const result = await createTransaction(txData);

    // Assert: Transaction should be created (backward compatibility)
    expect(result).toBeDefined();
    expect(result.usage).toBeGreaterThan(0);
    const transactions = await Transaction.find({ user: userId });
    expect(transactions).toHaveLength(1);
  });

  test('createTransaction should save transaction but not update balance when balance is disabled but transactions enabled', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'gpt-3.5-turbo';
    const txData = {
      user: userId,
      conversationId: 'test-conversation-id',
      model,
      context: 'test',
      endpointTokenConfig: null,
      rawAmount: -100,
      tokenType: 'prompt',
      transactions: { enabled: true },
      balance: { enabled: false },
    };

    // Act
    const result = await createTransaction(txData);

    // Assert: Transaction should be created but balance unchanged
    expect(result).toBeUndefined();
    const transactions = await Transaction.find({ user: userId });
    expect(transactions).toHaveLength(1);
    expect(transactions[0].rawAmount).toBe(-100);
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeNull();
  });

  test('createStructuredTransaction should not save when transactions.enabled is false', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'claude-3-5-sonnet';
    const txData = {
      user: userId,
      conversationId: 'test-conversation-id',
      model,
      context: 'message',
      tokenType: 'prompt',
      inputTokens: -10,
      writeTokens: -100,
      readTokens: -5,
      transactions: { enabled: false },
    };

    // Act
    const result = await createStructuredTransaction(txData);

    // Assert: No transaction should be created
    expect(result).toBeUndefined();
    const transactions = await Transaction.find({ user: userId });
    expect(transactions).toHaveLength(0);
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeNull();
  });

  test('createStructuredTransaction should save transaction but not update balance when balance is disabled but transactions enabled', async () => {
    // Arrange
    const userId = new mongoose.Types.ObjectId();

    const model = 'claude-3-5-sonnet';
    const txData = {
      user: userId,
      conversationId: 'test-conversation-id',
      model,
      context: 'message',
      tokenType: 'prompt',
      inputTokens: -10,
      writeTokens: -100,
      readTokens: -5,
      transactions: { enabled: true },
      balance: { enabled: false },
    };

    // Act
    const result = await createStructuredTransaction(txData);

    // Assert: Transaction should be created but balance unchanged
    expect(result).toBeUndefined();
    const transactions = await Transaction.find({ user: userId });
    expect(transactions).toHaveLength(1);
    expect(transactions[0].inputTokens).toBe(-10);
    expect(transactions[0].writeTokens).toBe(-100);
    expect(transactions[0].readTokens).toBe(-5);
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth });
    expect(usageRecord).toBeNull();
  });
});

describe('PTU Billing Tests', () => {
  test('createTransaction discounts Azure PTU-backed models for users while keeping FinOps cost at zero', async () => {
    const userId = new mongoose.Types.ObjectId();
    const model = 'gpt-3.5-turbo';
    const ptuCreditMultiplier = 0.1;
    const rawAmount = -100;

    await ModelBillingConfig.create({
      singletonKey: 'default',
      ptuCreditMultiplier,
      ptuModelKey: model,
    });
    await createTransaction({
      user: userId,
      conversationId: 'ptu-transaction',
      model,
      endpoint: EModelEndpoint.azureOpenAI,
      context: 'message',
      endpointTokenConfig: null,
      rawAmount,
      tokenType: 'prompt',
      balance: { enabled: true },
    });

    const transaction = await Transaction.findOne({ user: userId }).lean();
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth }).lean();
    const baseMultiplier = getCadMultiplier({
      model,
      tokenType: 'prompt',
      endpoint: EModelEndpoint.azureOpenAI,
    });
    const expectedUserCost = Math.abs(rawAmount * baseMultiplier * ptuCreditMultiplier);

    expect(transaction).toBeTruthy();
    expect(Math.abs(transaction.tokenValue)).toBeCloseTo(expectedUserCost, 5);
    expect(transaction.finopsTokenValue).toBe(0);
    expect(usageRecord).toBeTruthy();
    expect(usageRecord.usage).toBeCloseTo(expectedUserCost, 5);
  });

  test('createTransaction does not discount PTU-backed models outside the scoped Azure endpoint', async () => {
    const userId = new mongoose.Types.ObjectId();
    const model = 'gpt-3.5-turbo';
    const rawAmount = -100;

    await ModelBillingConfig.create({
      singletonKey: 'default',
      ptuCreditMultiplier: 0.1,
      ptuModelKey: model,
    });
    await createTransaction({
      user: userId,
      conversationId: 'non-azure-transaction',
      model,
      endpoint: EModelEndpoint.openAI,
      context: 'message',
      endpointTokenConfig: null,
      rawAmount,
      tokenType: 'prompt',
      balance: { enabled: true },
    });

    const transaction = await Transaction.findOne({ user: userId }).lean();
    const baseMultiplier = getCadMultiplier({
      model,
      tokenType: 'prompt',
      endpoint: EModelEndpoint.openAI,
    });
    const expectedCost = Math.abs(rawAmount * baseMultiplier);

    expect(transaction).toBeTruthy();
    expect(Math.abs(transaction.tokenValue)).toBeCloseTo(expectedCost, 5);
    expect(Math.abs(transaction.finopsTokenValue)).toBeCloseTo(expectedCost, 5);
  });

  test('createStructuredTransaction applies PTU discount to user usage but not FinOps', async () => {
    const userId = new mongoose.Types.ObjectId();
    const model = 'claude-3-5-sonnet';
    const ptuCreditMultiplier = 0.2;

    await ModelBillingConfig.create({
      singletonKey: 'default',
      ptuCreditMultiplier,
      ptuModelKey: model,
    });
    await createStructuredTransaction({
      user: userId,
      conversationId: 'ptu-structured-transaction',
      model,
      endpoint: EModelEndpoint.azureOpenAI,
      context: 'message',
      tokenType: 'prompt',
      inputTokens: -10,
      writeTokens: -20,
      readTokens: -5,
      balance: { enabled: true },
    });

    const transaction = await Transaction.findOne({ user: userId }).lean();
    const currentMonth = getCurrentMonth();
    const usageRecord = await MonthlyUsage.findOne({ user: userId, month: currentMonth }).lean();
    const inputMultiplier = getCadMultiplier({
      model,
      tokenType: 'prompt',
      endpoint: EModelEndpoint.azureOpenAI,
    });
    const writeMultiplier =
      getCadCacheMultiplier({
        model,
        cacheType: 'write',
        endpoint: EModelEndpoint.azureOpenAI,
      }) ?? inputMultiplier;
    const readMultiplier =
      getCadCacheMultiplier({
        model,
        cacheType: 'read',
        endpoint: EModelEndpoint.azureOpenAI,
      }) ?? inputMultiplier;
    const expectedUserCost =
      10 * inputMultiplier * ptuCreditMultiplier +
      20 * writeMultiplier * ptuCreditMultiplier +
      5 * readMultiplier * ptuCreditMultiplier;

    expect(transaction).toBeTruthy();
    expect(Math.abs(transaction.tokenValue)).toBeCloseTo(expectedUserCost, 5);
    expect(transaction.finopsTokenValue).toBe(0);
    expect(usageRecord).toBeTruthy();
    expect(usageRecord.usage).toBeCloseTo(expectedUserCost, 5);
  });
});
