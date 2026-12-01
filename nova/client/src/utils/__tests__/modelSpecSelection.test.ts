import { EModelEndpoint, ReasoningEffort } from 'librechat-data-provider';
import type { TModelSpec } from 'librechat-data-provider';
import {
  getCanonicalModelSpec,
  getResponseDisplayLabel,
  getResponseSenderOption,
  isModelSelectionActive,
} from '../modelSpecSelection';

const terra: TModelSpec = {
  name: 'tbs-nova-terra',
  label: 'TBS Nova · Terra',
  preset: {
    endpoint: EModelEndpoint.azureOpenAI,
    model: 'gpt-5.6-terra',
    reasoning_effort: ReasoningEffort.high,
  },
};

const novaTerra: TModelSpec = {
  ...terra,
  promptProfile: 'tbs-nova',
};

const sol: TModelSpec = {
  name: 'tbs-nova-sol',
  label: 'TBS Nova · Sol',
  preset: {
    endpoint: EModelEndpoint.azureOpenAI,
    model: 'gpt-5.6-sol',
    reasoning_effort: ReasoningEffort.medium,
  },
};

describe('canonical model spec selection', () => {
  it('resolves one exact endpoint and model match to its governed spec', () => {
    expect(
      getCanonicalModelSpec({
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.6-terra',
        modelSpecs: [terra, sol],
      }),
    ).toBe(terra);
  });

  it('does not canonicalize a model across endpoint boundaries', () => {
    expect(
      getCanonicalModelSpec({
        endpoint: EModelEndpoint.openAI,
        model: 'gpt-5.6-terra',
        modelSpecs: [terra],
      }),
    ).toBeUndefined();
  });

  it('does not choose between ambiguous specs for the same endpoint and model', () => {
    expect(
      getCanonicalModelSpec({
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.6-terra',
        modelSpecs: [{ ...terra, name: 'terra-alternate' }, terra],
      }),
    ).toBeUndefined();
  });

  it('does not canonicalize agent rows from their underlying model', () => {
    const agentSpec: TModelSpec = {
      name: 'governed-agent',
      label: 'Governed agent',
      preset: {
        endpoint: EModelEndpoint.agents,
        agent_id: 'agent-1',
        model: 'agent-1',
      },
    };

    expect(
      getCanonicalModelSpec({
        endpoint: EModelEndpoint.agents,
        model: 'agent-1',
        modelSpecs: [agentSpec],
      }),
    ).toBeUndefined();
  });

  it('treats the equivalent raw model row as active for a canonical spec selection', () => {
    expect(
      isModelSelectionActive({
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.6-terra',
        modelSpecs: [terra, sol],
        selectedValues: {
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.6-terra',
          modelSpec: terra.name,
        },
      }),
    ).toBe(true);
  });

  it('does not mark a raw model row active for a different selected spec', () => {
    expect(
      isModelSelectionActive({
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.6-terra',
        modelSpecs: [terra, sol],
        selectedValues: {
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.6-terra',
          modelSpec: sol.name,
        },
      }),
    ).toBe(false);
  });

  it('uses the technical model name for Nova response headers', () => {
    expect(
      getResponseSenderOption({
        endpointOption: {
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.6-terra',
          spec: novaTerra.name,
          modelLabel: 'TBS Nova · Terra',
        },
        modelSpecs: [novaTerra],
      }),
    ).toEqual({
      endpoint: EModelEndpoint.azureOpenAI,
      model: 'gpt-5.6-terra',
      spec: novaTerra.name,
      modelLabel: null,
      chatGptLabel: null,
    });
  });

  it('preserves administrator labels for non-Nova response headers', () => {
    const endpointOption = {
      endpoint: EModelEndpoint.azureOpenAI,
      model: 'gpt-5.6-terra',
      spec: terra.name,
      modelLabel: 'Administrator label',
    };

    expect(getResponseSenderOption({ endpointOption, modelSpecs: [terra] })).toBe(endpointOption);
  });

  it('uses the technical model name after a Nova response is persisted', () => {
    expect(
      getResponseDisplayLabel({
        conversation: {
          conversationId: 'conversation-1',
          title: 'Test conversation',
          createdAt: '2026-09-24T00:00:00Z',
          updatedAt: '2026-09-24T00:00:00Z',
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.6-sol',
          spec: 'tbs-nova-sol',
        },
        message: {
          messageId: 'message-1',
          conversationId: 'conversation-1',
          sender: 'TBS Nova · Sol',
          isCreatedByUser: false,
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.6-sol',
          parentMessageId: 'prompt-1',
          text: 'Response',
        },
        modelSpecs: [
          {
            ...sol,
            promptProfile: 'tbs-nova',
          },
        ],
      }),
    ).toBe('GPT-5.6 Sol');
  });

  it.each([
    ['gpt-5.6-terra', 'GPT-5.6', 'GPT-5.6 Terra'],
    ['gpt-6-sol', 'GPT-6', 'GPT-6 Sol'],
  ])('recovers the full name from a persisted %s message', (model, sender, expected) => {
    expect(
      getResponseDisplayLabel({
        conversation: {
          conversationId: 'conversation-1',
          title: 'Test conversation',
          createdAt: '2026-09-24T00:00:00Z',
          updatedAt: '2026-09-24T00:00:00Z',
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-6-luna',
        },
        message: {
          messageId: 'message-1',
          conversationId: 'conversation-1',
          sender,
          model,
          endpoint: EModelEndpoint.azureOpenAI,
          isCreatedByUser: false,
          parentMessageId: 'prompt-1',
          text: 'Response',
        },
        modelSpecs: [],
      }),
    ).toBe(expected);
  });

  it('preserves persisted response labels outside Nova model specs', () => {
    expect(
      getResponseDisplayLabel({
        conversation: {
          conversationId: 'conversation-1',
          title: 'Test conversation',
          createdAt: '2026-09-24T00:00:00Z',
          updatedAt: '2026-09-24T00:00:00Z',
          endpoint: EModelEndpoint.azureOpenAI,
          model: 'gpt-5.6-terra',
          spec: terra.name,
        },
        message: {
          messageId: 'message-1',
          conversationId: 'conversation-1',
          sender: 'Administrator label',
          isCreatedByUser: false,
          parentMessageId: 'prompt-1',
          text: 'Response',
        },
        modelSpecs: [terra],
      }),
    ).toBe('Administrator label');
  });
});
