const mockCheckUsage = jest.fn();
const mockResolveModelBillingPolicy = jest.fn();
const mockLogViolation = jest.fn();

jest.mock('./MonthlyUsage', () => ({
  checkUsage: (...args) => mockCheckUsage(...args),
}));
jest.mock('~/server/services/ModelBillingService', () => ({
  resolveModelBillingPolicy: (...args) => mockResolveModelBillingPolicy(...args),
}));
jest.mock('~/cache', () => ({
  logViolation: (...args) => mockLogViolation(...args),
}));

const { checkBalance, checkBalanceRecord } = require('./balanceMethods');

describe('checkBalanceRecord model policy pricing', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCheckUsage.mockImplementation(async ({ amount }) => ({
      canSpend: true,
      currentUsage: 100,
      remaining: 1_000,
      quota: 2_000,
      newUsage: 100 + amount,
      envelopeScope: 'plus',
      enforcementMode: 'soft_request_boundary',
      policyVersion: 3,
    }));
  });

  it('uses the published direct-CAD input rate without USD conversion', async () => {
    mockResolveModelBillingPolicy.mockResolvedValue({
      source: 'model_policy',
      pricing: { inputCadPerMillion: 2.25, outputCadPerMillion: 18 },
      userMultiplier: 1,
    });

    await expect(
      checkBalanceRecord({
        req: { config: { config: { modelPolicy: {} } } },
        user: 'user-1',
        model: 'gpt-5.6-sol',
        endpoint: 'azureOpenAI',
        tokenType: 'prompt',
        amount: 1_000,
      }),
    ).resolves.toMatchObject({ tokenCost: 2_250, canSpend: true });
    expect(mockCheckUsage).toHaveBeenCalledWith({
      userId: 'user-1',
      amount: 2_250,
      req: { config: { config: { modelPolicy: {} } } },
    });
  });

  it.each([500_000, undefined, NaN])(
    'preflights a PTU model at zero credits with %s tokens',
    async (amount) => {
      mockResolveModelBillingPolicy.mockResolvedValue({
        source: 'model_policy',
        pricing: { inputCadPerMillion: 2.25, outputCadPerMillion: 18 },
        userMultiplier: 0,
      });

      await expect(
        checkBalanceRecord({
          req: { requestId: 'request-1' },
          user: 'user-1',
          model: 'gpt-5.1',
          endpoint: 'azureOpenAI',
          tokenType: 'prompt',
          amount,
        }),
      ).resolves.toMatchObject({ tokenCost: 0, canSpend: true });
      expect(mockCheckUsage).toHaveBeenCalledWith({
        userId: 'user-1',
        amount: 0,
        req: { requestId: 'request-1' },
      });
    },
  );

  it('resolves Deep Research quota pricing with its assignment role and context', async () => {
    mockResolveModelBillingPolicy.mockResolvedValue({
      source: 'model_policy',
      pricing: { inputCadPerMillion: 2.25, outputCadPerMillion: 18 },
      userMultiplier: 1,
    });
    const req = { config: { config: { modelPolicy: {} } } };

    await checkBalanceRecord({
      req,
      user: 'user-1',
      model: 'gpt-5.4',
      endpoint: 'agents',
      provider: 'azureOpenAI',
      tokenType: 'prompt',
      amount: 100,
      context: 'deep_research',
      assignmentRole: 'protected_b_source_analysis',
    });

    expect(mockResolveModelBillingPolicy).toHaveBeenCalledWith({
      req,
      model: 'gpt-5.4',
      endpoint: 'agents',
      provider: 'azureOpenAI',
      context: 'deep_research',
      assignmentRole: 'protected_b_source_analysis',
    });
  });

  it('freezes the accepted request policy for transaction-time attribution', async () => {
    const billingPolicy = {
      source: 'model_policy',
      policyVersion: 12,
      catalogueVersion: 'b'.repeat(64),
      assignmentRole: 'chat_default',
      modelId: 'azureOpenAI:gpt-5.6-terra',
      pricing: { inputCadPerMillion: 1.5, outputCadPerMillion: 12 },
      isPtuBacked: false,
      userMultiplier: 1,
      finopsMultiplier: 1,
    };
    mockResolveModelBillingPolicy.mockResolvedValue(billingPolicy);
    const req = { config: { config: { modelPolicy: {} } } };

    await expect(
      checkBalance({
        req,
        res: {},
        txData: {
          user: 'user-1',
          model: 'gpt-5.6-terra',
          endpoint: 'azureOpenAI',
          tokenType: 'prompt',
          amount: 100,
        },
      }),
    ).resolves.toBe(true);
    expect(req.modelBillingPolicy).toBe(billingPolicy);
  });

  it('reports the published envelope scope when a billable request is rejected', async () => {
    mockResolveModelBillingPolicy.mockResolvedValue({
      source: 'model_policy',
      pricing: { inputCadPerMillion: 1, outputCadPerMillion: 2 },
      userMultiplier: 1,
    });
    mockCheckUsage.mockResolvedValue({
      canSpend: false,
      currentUsage: 500,
      remaining: 0,
      quota: 1_000,
      limitScope: 'organization',
      envelopeScope: 'pro',
      enforcementMode: 'soft_request_boundary',
      policyVersion: 7,
    });

    await expect(
      checkBalance({
        req: {},
        res: {},
        txData: {
          user: 'user-1',
          model: 'gpt-5.6-sol',
          endpoint: 'azureOpenAI',
          tokenType: 'prompt',
          amount: 100,
        },
      }),
    ).rejects.toThrow(/"limitScope":"organization"/);
    expect(mockLogViolation).toHaveBeenCalledTimes(1);
  });
});
