import { EModelEndpoint } from 'librechat-data-provider';
import type { TStartupConfig } from 'librechat-data-provider';
import {
  isImageHistoryUnsupported,
  resolveConversationVisionSupport,
  resolveConversationImageInputSupport,
} from '../modelVision';

const startupConfig = {
  modelVision: {
    models: {
      azureOpenAI: { 'gpt-6-luna': true, 'cohere-command-a': false },
    },
    protectedBDefaultAgent: false,
  },
  protectedB: { enabled: true, defaultAgentId: 'agent_pb_default' },
  modelSpecs: {
    list: [
      {
        name: 'cohere-command-a',
        label: 'Cohere Command A',
        preset: { endpoint: EModelEndpoint.azureOpenAI, model: 'cohere-command-a' },
      },
      {
        name: 'gpt-6-luna',
        label: 'GPT-6 Luna',
        preset: { endpoint: EModelEndpoint.azureOpenAI, model: 'gpt-6-luna' },
      },
    ],
  },
} as unknown as TStartupConfig;

describe('resolveConversationVisionSupport', () => {
  it('uses the selected spec model rather than a stale conversation model', () => {
    expect(
      resolveConversationVisionSupport({
        startupConfig,
        conversation: {
          endpoint: EModelEndpoint.azureOpenAI,
          spec: 'cohere-command-a',
          model: 'gpt-6-luna',
        },
      }),
    ).toBe(false);
    expect(
      resolveConversationVisionSupport({
        startupConfig,
        conversation: {
          endpoint: EModelEndpoint.azureOpenAI,
          spec: 'gpt-6-luna',
          model: 'cohere-command-a',
        },
      }),
    ).toBe(true);
  });

  it("uses a stored agent's own model and stays unknown until the agent loads", () => {
    const conversation = { endpoint: EModelEndpoint.agents, agent_id: 'agent_custom' };

    expect(
      resolveConversationVisionSupport({
        startupConfig,
        conversation,
        agent: { provider: EModelEndpoint.azureOpenAI, model: 'cohere-command-a' },
      }),
    ).toBe(false);
    expect(resolveConversationVisionSupport({ startupConfig, conversation })).toBeUndefined();
  });

  it('uses the policy-selected model for the Protected B default agent', () => {
    expect(
      resolveConversationVisionSupport({
        startupConfig,
        conversation: { endpoint: EModelEndpoint.agents, agent_id: 'agent_pb_default' },
        agent: { provider: EModelEndpoint.azureOpenAI, model: 'gpt-6-luna' },
      }),
    ).toBe(false);
  });

  it('leaves the decision to the server without a catalogue', () => {
    expect(
      resolveConversationVisionSupport({
        startupConfig: { ...startupConfig, modelVision: undefined },
        conversation: { endpoint: EModelEndpoint.azureOpenAI, spec: 'cohere-command-a' },
      }),
    ).toBeUndefined();
  });
});

describe('historical image input', () => {
  const conversation = { endpoint: EModelEndpoint.azureOpenAI, model: 'cohere-command-a' };
  const support = (resendFiles?: boolean) =>
    resolveConversationImageInputSupport({
      startupConfig,
      conversation: { ...conversation, resendFiles },
    });
  it('allows text follow-ups when the model does not resend earlier images', () => {
    expect(support(false).supportsVision).toBe(false);
    expect(isImageHistoryUnsupported(support(false))).toBe(false);
    expect(isImageHistoryUnsupported(support())).toBe(true);
  });
  it('uses stored agent parameters instead of stale conversation settings', () => {
    const custom = { endpoint: EModelEndpoint.agents, agent_id: 'agent_custom', resendFiles: true };
    const model = resolveConversationImageInputSupport({
      startupConfig,
      conversation: custom,
      agent: {
        provider: EModelEndpoint.azureOpenAI,
        model: 'cohere-command-a',
        model_parameters: { resendFiles: false },
      },
    });
    expect(model.supportsVision).toBe(false);
    expect(isImageHistoryUnsupported(model)).toBe(false);
    expect(
      isImageHistoryUnsupported(
        resolveConversationImageInputSupport({
          startupConfig,
          conversation: { ...custom, resendFiles: false },
          agent: {
            provider: EModelEndpoint.azureOpenAI,
            model: 'cohere-command-a',
            model_parameters: { resendFiles: true },
          },
        }),
      ),
    ).toBe(true);
  });
  it('checks resending independently for every side-by-side model', () => {
    const vision = { supportsVision: true, resendsHistory: true };
    expect(isImageHistoryUnsupported(vision, support(false))).toBe(false);
    expect(isImageHistoryUnsupported(support(false), vision)).toBe(false);
    expect(isImageHistoryUnsupported(support(false), support(true))).toBe(true);
    expect(isImageHistoryUnsupported(support(true), support(false))).toBe(true);
    expect(isImageHistoryUnsupported(support(false), null)).toBe(false);
  });
  it('keeps the Protected B model override and its stored agent history setting', () => {
    const model = resolveConversationImageInputSupport({
      startupConfig,
      conversation: { endpoint: EModelEndpoint.agents, agent_id: 'agent_pb_default' },
      agent: {
        provider: EModelEndpoint.azureOpenAI,
        model: 'gpt-6-luna',
        model_parameters: { resendFiles: false },
      },
    });
    expect(model.supportsVision).toBe(false);
    expect(isImageHistoryUnsupported(model)).toBe(false);
  });
});
