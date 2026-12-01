const mockLoadAgent = jest.fn().mockResolvedValue({ id: 'agent-1' });

jest.mock('~/models/Agent', () => ({
  loadAgent: (...args) => mockLoadAgent(...args),
}));

jest.mock('~/server/services/AgentBuilderConfigService', () => ({
  resolveAgentBuilderRequestConfig: jest.fn(),
}));

const { EModelEndpoint } = require('librechat-data-provider');
const { resolveAgentBuilderRequestConfig } = require('~/server/services/AgentBuilderConfigService');
const { buildOptions } = require('./build');

describe('agent endpoint options', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('keeps interaction mode as conversation metadata', async () => {
    const req = { body: {} };

    const result = await buildOptions(
      req,
      EModelEndpoint.agents,
      {
        agent_id: 'agent-1',
        interactionMode: 'work',
        model: 'gpt-5',
        temperature: 0.5,
      },
      EModelEndpoint.agents,
    );

    expect(result).toEqual(
      expect.objectContaining({
        interactionMode: 'work',
        model_parameters: {
          model: 'gpt-5',
          temperature: 0.5,
        },
      }),
    );
    expect(result.model_parameters).not.toHaveProperty('interactionMode');
  });

  it('uses the server-governed builder model and prompt for Describe requests', async () => {
    resolveAgentBuilderRequestConfig.mockResolvedValue({
      provider: EModelEndpoint.azureOpenAI,
      model: 'gpt-5.4',
      prompt: 'Governed Agent Builder prompt',
      classification: 'protected_b',
      modelParameters: {
        model: 'gpt-5.4',
        reasoning_effort: 'high',
        verbosity: 'low',
      },
    });
    const req = {
      body: {
        builder: true,
        endpoint: EModelEndpoint.openAI,
        model: 'untrusted-model',
        spec: 'untrusted-spec',
        ephemeralAgent: {
          execute_code: true,
          mcp: ['untrusted-server'],
        },
      },
    };

    const result = await buildOptions(
      req,
      EModelEndpoint.openAI,
      {
        model: 'untrusted-model',
      },
      EModelEndpoint.agents,
    );

    expect(resolveAgentBuilderRequestConfig).toHaveBeenCalledWith({
      req,
      requestedProvider: EModelEndpoint.openAI,
      requestedModel: 'untrusted-model',
    });
    expect(req.body).toEqual(
      expect.objectContaining({
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.4',
        promptPrefix: 'Governed Agent Builder prompt',
        dataClassification: 'protected_b',
        classification: 'protected_b',
        classificationMode: 'protected_b',
        reasoning_effort: 'high',
        verbosity: 'low',
      }),
    );
    expect(req.body).not.toHaveProperty('spec');
    expect(req.body).not.toHaveProperty('ephemeralAgent');
    expect(result).not.toHaveProperty('spec');
    expect(result).toEqual(
      expect.objectContaining({
        endpoint: EModelEndpoint.azureOpenAI,
        model_parameters: expect.objectContaining({
          model: 'gpt-5.4',
          promptPrefix: 'Governed Agent Builder prompt',
          reasoning_effort: 'high',
          verbosity: 'low',
        }),
      }),
    );
  });
});
