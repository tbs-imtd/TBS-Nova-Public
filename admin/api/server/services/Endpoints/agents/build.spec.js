const mockLoadAgent = jest.fn();
const mockResolveAgentBuilderRequestConfig = jest.fn();

jest.mock('~/models/Agent', () => ({
  loadAgent: (...args) => mockLoadAgent(...args),
}));

jest.mock('~/server/services/AgentBuilderConfigService', () => ({
  resolveAgentBuilderRequestConfig: (...args) => mockResolveAgentBuilderRequestConfig(...args),
}));

const { buildOptions } = require('./build');

describe('agent builder endpoint options', () => {
  beforeEach(() => {
    mockLoadAgent.mockReset();
    mockResolveAgentBuilderRequestConfig.mockReset();
    mockLoadAgent.mockResolvedValue({ id: 'ephemeral-agent' });
  });

  test('applies explicit None reasoning from the Describe assignment', async () => {
    mockResolveAgentBuilderRequestConfig.mockResolvedValue({
      provider: 'azureOpenAI',
      model: 'gpt-5.4',
      prompt: 'Governed prompt',
      defaults: { builderReasoningEffort: 'none' },
    });
    const req = {
      body: { builder: true },
    };

    const result = await buildOptions(req, 'openAI', { model: 'gpt-4.1' }, 'standard');

    expect(result.model_parameters).toMatchObject({
      model: 'gpt-5.4',
      reasoning_effort: 'none',
    });
    expect(req.body.reasoning_effort).toBe('none');
  });

  test('inherits provider reasoning when the Describe assignment uses Auto', async () => {
    mockResolveAgentBuilderRequestConfig.mockResolvedValue({
      provider: 'azureOpenAI',
      model: 'gpt-5.4',
      prompt: 'Governed prompt',
      defaults: { builderReasoningEffort: 'auto' },
    });

    const result = await buildOptions(
      { body: { builder: true } },
      'openAI',
      { model: 'gpt-4.1', reasoning_effort: 'high' },
      'standard',
    );

    expect(result.model_parameters).not.toHaveProperty('reasoning_effort');
  });
});
