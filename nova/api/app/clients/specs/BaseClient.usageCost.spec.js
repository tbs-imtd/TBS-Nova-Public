const mockResolveModelBillingPolicy = jest.fn();

jest.mock('~/models/tx', () => ({
  getCadMultiplier: jest.fn(() => 1),
  getCadCacheMultiplier: jest.fn(() => 0.1),
}));
jest.mock('~/server/services/ModelBillingService', () => ({
  normalizeBillingEndpoint: jest.fn(({ endpoint }) => endpoint),
  resolveModelBillingPolicy: mockResolveModelBillingPolicy,
}));

const { buildUsageCost } = require('../BaseClient');

describe('buildUsageCost', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('uses aggregated standard, cached, and output rates in the displayed total', async () => {
    mockResolveModelBillingPolicy.mockResolvedValue({
      source: 'model_policy',
      pricing: {
        inputCadPerMillion: 3,
        cachedInputCadPerMillion: 0.3,
        outputCadPerMillion: 12,
      },
      userMultiplier: 1,
      finopsMultiplier: 1,
      isPtuBacked: false,
    });

    await expect(
      buildUsageCost({
        req: {},
        promptTokens: 100,
        cachedInputTokens: 80,
        completionTokens: 20,
        model: 'gpt-5.6-sol',
        endpoint: 'azureOpenAI',
      }),
    ).resolves.toEqual({
      promptTokens: 100,
      cachedInputTokens: 80,
      completionTokens: 20,
      promptCost: 300,
      cachedInputCost: 24,
      completionCost: 240,
      totalCost: 564,
      currency: 'CAD',
      isPtuBacked: false,
    });
  });

  it('keeps every displayed cost at zero for the active PTU model', async () => {
    mockResolveModelBillingPolicy.mockResolvedValue({
      source: 'model_policy',
      pricing: { inputCadPerMillion: 3, outputCadPerMillion: 12 },
      userMultiplier: 0,
      finopsMultiplier: 0,
      isPtuBacked: true,
    });

    const result = await buildUsageCost({
      req: {},
      promptTokens: 100,
      cachedInputTokens: 80,
      completionTokens: 20,
      model: 'gpt-5.1',
      endpoint: 'azureOpenAI',
    });

    expect(result).toEqual(expect.objectContaining({ totalCost: 0, isPtuBacked: true }));
  });

  it('reuses a preflight billing policy for assignment-specific display cost', async () => {
    const billingPolicy = {
      source: 'model_policy',
      pricing: {
        inputCadPerMillion: 2,
        cachedInputCadPerMillion: 0.2,
        outputCadPerMillion: 8,
      },
      userMultiplier: 1,
      finopsMultiplier: 1,
      isPtuBacked: false,
    };

    const result = await buildUsageCost({
      req: {},
      promptTokens: 600,
      cachedInputTokens: 400,
      completionTokens: 300,
      model: 'gpt-5.4',
      endpoint: 'agents',
      provider: 'azureOpenAI',
      context: 'deep_research',
      assignmentRole: 'deep_research',
      billingPolicy,
    });

    expect(mockResolveModelBillingPolicy).not.toHaveBeenCalled();
    expect(result).toMatchObject({ totalCost: 3680, isPtuBacked: false });
  });
});
