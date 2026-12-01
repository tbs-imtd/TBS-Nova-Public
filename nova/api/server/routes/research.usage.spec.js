const mockCountTokens = jest.fn();
const mockGetBalanceConfig = jest.fn();
const mockGetTransactionsConfig = jest.fn();
const mockRecordCollectedUsage = jest.fn();
const mockBuildUsageCost = jest.fn();
const mockCheckBalance = jest.fn();
const mockResolveModelBillingPolicy = jest.fn();
const mockSpendTokens = jest.fn();
const mockSpendStructuredTokens = jest.fn();

jest.mock('@librechat/api', () => ({
  ...jest.requireActual('@librechat/api'),
  countTokens: (...args) => mockCountTokens(...args),
  getBalanceConfig: (...args) => mockGetBalanceConfig(...args),
  getTransactionsConfig: (...args) => mockGetTransactionsConfig(...args),
  recordCollectedUsage: (...args) => mockRecordCollectedUsage(...args),
}));

jest.mock('~/app/clients/BaseClient', () => {
  const BaseClient = jest.requireActual('~/app/clients/BaseClient');
  BaseClient.buildUsageCost = (...args) => mockBuildUsageCost(...args);
  return BaseClient;
});

jest.mock('~/models/balanceMethods', () => ({
  ...jest.requireActual('~/models/balanceMethods'),
  checkBalance: (...args) => mockCheckBalance(...args),
}));

jest.mock('~/server/services/ModelBillingService', () => ({
  ...jest.requireActual('~/server/services/ModelBillingService'),
  resolveModelBillingPolicy: (...args) => mockResolveModelBillingPolicy(...args),
}));

jest.mock('~/models', () => ({
  ...jest.requireActual('~/models'),
  spendTokens: (...args) => mockSpendTokens(...args),
  spendStructuredTokens: (...args) => mockSpendStructuredTokens(...args),
}));

const researchRouter = require('./research');
const { checkResearchQuota, createResponseMessage, processResearchUsage } = researchRouter._private;

const billingPolicy = {
  source: 'model_policy',
  policyVersion: 7,
  catalogueVersion: 'catalogue-1',
  assignmentRole: 'deep_research',
  modelId: 'azureOpenAI:gpt-5.4',
  pricing: {
    inputCadPerMillion: 2,
    outputCadPerMillion: 8,
    cachedInputCadPerMillion: 0.2,
  },
  isPtuBacked: false,
  userMultiplier: 1,
  finopsMultiplier: 1,
};

const preparedCall = {
  assignmentKey: 'deep_research',
  deployment: 'gpt-5.4-general',
  request: { input: 'Exact prepared Responses API input' },
  billing: { model: 'gpt-5.4', provider: 'azureOpenAI' },
};

const usageCost = {
  promptTokens: 600,
  cachedInputTokens: 400,
  completionTokens: 300,
  promptCost: 0.0012,
  cachedInputCost: 0.00008,
  completionCost: 0.00272,
  totalCost: 0.004,
  currency: 'CAD',
  isPtuBacked: false,
};

describe('research route token accounting', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCountTokens.mockResolvedValue(321);
    mockGetBalanceConfig.mockReturnValue({ enabled: true });
    mockGetTransactionsConfig.mockReturnValue({ enabled: true });
    mockCheckBalance.mockResolvedValue(true);
    mockResolveModelBillingPolicy.mockResolvedValue(billingPolicy);
    mockRecordCollectedUsage.mockResolvedValue({ input_tokens: 1000, output_tokens: 300 });
    mockBuildUsageCost.mockResolvedValue(usageCost);
  });

  it('checks the exact prepared input with the assignment billing identity', async () => {
    const req = { user: { id: 'user-1' }, config: {} };

    await checkResearchQuota({
      req,
      res: {},
      body: { endpoint: 'agents' },
      preparedCall,
      context: 'deep_research',
    });

    expect(mockCountTokens).toHaveBeenCalledWith('Exact prepared Responses API input');
    expect(mockCheckBalance).toHaveBeenCalledWith({
      req,
      res: {},
      txData: {
        user: 'user-1',
        tokenType: 'prompt',
        amount: 321,
        endpoint: 'agents',
        provider: 'azureOpenAI',
        model: 'gpt-5.4',
        context: 'deep_research',
        assignmentRole: 'deep_research',
      },
    });
  });

  it('stops before the provider when quota preflight rejects the request', async () => {
    const providerCall = jest.fn();
    mockCheckBalance.mockRejectedValue(new Error('{"type":"token_balance"}'));

    await expect(
      (async () => {
        await checkResearchQuota({
          req: { user: { id: 'user-1' }, config: {} },
          res: {},
          body: { endpoint: 'agents' },
          preparedCall,
          context: 'deep_research',
        });
        await providerCall();
      })(),
    ).rejects.toMatchObject({ statusCode: 429 });
    expect(providerCall).not.toHaveBeenCalled();
  });

  it('records authoritative usage once with policy and request attribution', async () => {
    const req = {
      user: { id: 'user-1', tenantId: 'tenant-1' },
      config: { interfaceConfig: { contextCost: true } },
    };
    const response = {
      id: 'response-1',
      status: 'completed',
      usage: {
        input_tokens: 1000,
        output_tokens: 300,
        total_tokens: 1300,
        input_tokens_details: { cached_tokens: 400 },
        output_tokens_details: { reasoning_tokens: 200 },
      },
    };

    const accounting = await processResearchUsage({
      req,
      body: { endpoint: 'agents', agent_id: 'agent-1' },
      response,
      billing: preparedCall.billing,
      assignmentKey: 'deep_research',
      conversationId: 'conversation-1',
      messageId: 'message-1',
      context: 'deep_research',
      runId: 'run-1',
    });

    expect(mockRecordCollectedUsage).toHaveBeenCalledTimes(1);
    expect(mockRecordCollectedUsage).toHaveBeenCalledWith(
      { spendTokens: expect.any(Function), spendStructuredTokens: expect.any(Function) },
      expect.objectContaining({
        user: 'user-1',
        tenantId: 'tenant-1',
        conversationId: 'conversation-1',
        messageId: 'message-1',
        context: 'deep_research',
        endpoint: 'agents',
        provider: 'azureOpenAI',
        agent_id: 'agent-1',
        model: 'gpt-5.4',
        billingPolicy,
        awaitWrites: true,
      }),
    );
    expect(mockBuildUsageCost).toHaveBeenCalledWith(
      expect.objectContaining({
        promptTokens: 600,
        cachedInputTokens: 400,
        completionTokens: 300,
        billingPolicy,
        assignmentRole: 'deep_research',
      }),
    );
    expect(accounting).toMatchObject({
      status: 'recorded',
      summary: { input: 600, output: 300, cacheWrite: 0, cacheRead: 400, cost: 0.004 },
      event: { runId: 'run-1', input_tokens: 1000, output_tokens: 300, cost: 0.004 },
      usageCost,
    });

    const message = createResponseMessage({
      body: { endpoint: 'agents', agent_id: 'agent-1' },
      result: { steps: [], responseTokenCount: 300, usageAccounting: accounting },
      markdown: 'Completed report',
      conversationId: 'conversation-1',
      requestMessageId: 'request-1',
      responseMessageId: 'message-1',
    });
    expect(message.metadata.usage).toEqual(accounting.summary);
    expect(message.metadata.usageCost).toEqual(usageCost);
    expect(message.tokenCount).toBe(300);
  });

  it('records clarification without conversation or response-message attribution', async () => {
    await processResearchUsage({
      req: { user: { id: 'user-1', tenantId: 'tenant-1' }, config: {} },
      body: { endpoint: 'agents', agent_id: 'agent-1' },
      response: {
        id: 'clarification-1',
        status: 'completed',
        usage: { input_tokens: 80, output_tokens: 20, total_tokens: 100 },
      },
      billing: preparedCall.billing,
      assignmentKey: 'deep_research',
      context: 'deep_research_clarification',
    });

    expect(mockRecordCollectedUsage).toHaveBeenCalledTimes(1);
    expect(mockRecordCollectedUsage).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        context: 'deep_research_clarification',
        conversationId: undefined,
        messageId: undefined,
      }),
    );
  });

  it('does not invent charges when usage is absent or policy resolution fails', async () => {
    const request = {
      req: { user: { id: 'user-1' }, config: {} },
      body: { endpoint: 'agents' },
      billing: preparedCall.billing,
      assignmentKey: 'deep_research',
      conversationId: 'conversation-1',
      messageId: 'message-1',
      context: 'deep_research',
    };

    await expect(
      processResearchUsage({
        ...request,
        response: { id: 'missing-usage', status: 'completed' },
      }),
    ).resolves.toEqual({ status: 'missing' });
    expect(mockRecordCollectedUsage).not.toHaveBeenCalled();

    mockResolveModelBillingPolicy.mockRejectedValueOnce(new Error('Policy unavailable'));
    const failed = await processResearchUsage({
      ...request,
      response: {
        id: 'usage-present',
        status: 'completed',
        usage: { input_tokens: 50, output_tokens: 10, total_tokens: 60 },
      },
    });
    expect(failed).toMatchObject({
      status: 'recording_failed',
      summary: { input: 50, output: 10, cacheWrite: 0, cacheRead: 0 },
    });
    expect(mockRecordCollectedUsage).not.toHaveBeenCalled();

    const completedMessage = createResponseMessage({
      body: { endpoint: 'agents' },
      result: { steps: [], responseTokenCount: 10, usageAccounting: failed },
      markdown: 'The completed report is retained.',
      conversationId: 'conversation-1',
      requestMessageId: 'request-1',
      responseMessageId: 'message-1',
    });
    expect(completedMessage).toMatchObject({
      text: 'The completed report is retained.',
      tokenCount: 10,
      metadata: { usage: failed.summary },
    });
  });

  it.each(['cancelled', 'failed', 'incomplete'])(
    'does not charge a %s provider call even when it reports usage',
    async (status) => {
      const accounting = await processResearchUsage({
        req: { user: { id: 'user-1' }, config: {} },
        body: { endpoint: 'agents' },
        response: {
          id: `response-${status}`,
          status,
          usage: { input_tokens: 500, output_tokens: 100, total_tokens: 600 },
        },
        billing: preparedCall.billing,
        assignmentKey: 'deep_research',
        conversationId: 'conversation-1',
        messageId: 'message-1',
        context: 'deep_research',
      });

      expect(accounting).toEqual({ status: 'not_billable' });
      expect(mockResolveModelBillingPolicy).not.toHaveBeenCalled();
      expect(mockRecordCollectedUsage).not.toHaveBeenCalled();
      expect(mockBuildUsageCost).not.toHaveBeenCalled();
    },
  );
});
