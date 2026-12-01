import { EModelEndpoint, ReasoningEffort } from '../src/schemas';
import { resolveReasoningState } from '../src/reasoning';
import type { TConversation, TEndpointsConfig } from '../src/types';

describe('resolveReasoningState', () => {
  it.each([
    [EModelEndpoint.openAI, 'gpt-6-luna'],
    [EModelEndpoint.openAI, 'gpt-6-sol'],
    [EModelEndpoint.azureOpenAI, 'gpt-6-luna'],
    [EModelEndpoint.azureOpenAI, 'gpt-6-sol'],
    [EModelEndpoint.openAI, 'gpt-6.1-terra'],
    [EModelEndpoint.azureOpenAI, 'gpt-6.1-terra'],
  ])('resolves %s %s without endpoint metadata', (endpoint, model) => {
    const state = resolveReasoningState({ conversation: { endpoint, model } });
    expect(state.isVisible).toBe(true);
    expect(state.effectiveEffort).toBe(ReasoningEffort.medium);
    expect(state.supportedEfforts).toEqual([
      ReasoningEffort.unset,
      ReasoningEffort.none,
      ReasoningEffort.low,
      ReasoningEffort.medium,
      ReasoningEffort.high,
      ReasoningEffort.xhigh,
    ]);
  });
  it.each([
    [EModelEndpoint.openAI, 'gpt-6-astra'],
    [EModelEndpoint.azureOpenAI, 'gpt-6-astra'],
    [EModelEndpoint.openAI, 'gpt-6.1-sol'],
    [EModelEndpoint.azureOpenAI, 'gpt-6.1-sol'],
    [EModelEndpoint.openAI, 'gpt-6.2-sol'],
    [EModelEndpoint.azureOpenAI, 'gpt-6.2-sol'],
  ])('shows reasoning without none and without endpoint metadata for %s %s', (endpoint, model) => {
    const result = resolveReasoningState({
      conversation: { endpoint, model },
    });

    expect(result).toMatchObject({
      isVisible: true,
      isEditable: true,
      effectiveEffort: ReasoningEffort.medium,
      supportedEfforts: [
        ReasoningEffort.unset,
        ReasoningEffort.low,
        ReasoningEffort.medium,
        ReasoningEffort.high,
        ReasoningEffort.xhigh,
      ],
    });
  });

  it('keeps a supported GPT-6.1 Terra none override from the user', () => {
    const result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-6.1-terra',
        reasoning_effort: ReasoningEffort.none,
      },
    });

    expect(result).toMatchObject({
      isVisible: true,
      isEditable: true,
      effectiveEffort: ReasoningEffort.none,
      normalizedFromSaved: false,
    });
  });

  it.each(['gpt-6.1-sol', 'gpt-6.2-sol'])(
    'normalizes an unsupported %s none effort and keeps xhigh overrides',
    (model) => {
      const noneResult = resolveReasoningState({
        conversation: {
          endpoint: EModelEndpoint.azureOpenAI,
          model,
          reasoning_effort: ReasoningEffort.none,
        },
      });
      const xhighResult = resolveReasoningState({
        conversation: {
          endpoint: EModelEndpoint.azureOpenAI,
          model,
          reasoning_effort: ReasoningEffort.xhigh,
        },
      });

      expect(noneResult).toMatchObject({
        effectiveEffort: ReasoningEffort.low,
        normalizedFromSaved: true,
      });
      expect(xhighResult).toMatchObject({
        effectiveEffort: ReasoningEffort.xhigh,
        normalizedFromSaved: false,
      });
    },
  );

  it('shows Astra reasoning for an agent and normalizes unsupported saved effort', () => {
    const result = resolveReasoningState({
      conversation: { endpoint: EModelEndpoint.agents, reasoning_effort: ReasoningEffort.none },
      agentContext: { provider: EModelEndpoint.azureOpenAI, model: 'gpt-6-astra' },
    });

    expect(result).toMatchObject({
      isVisible: true,
      isEditable: true,
      effectiveEffort: ReasoningEffort.low,
      normalizedFromSaved: true,
    });
  });

  const endpointsConfig: TEndpointsConfig = {
    [EModelEndpoint.azureOpenAI]: {
      order: 1,
      reasoningProfiles: {
        alias_gpt5: {
          kind: 'openai',
          supportedEfforts: [
            ReasoningEffort.unset,
            ReasoningEffort.minimal,
            ReasoningEffort.low,
            ReasoningEffort.medium,
            ReasoningEffort.high,
          ],
          defaultBehavior: 'model_default',
          nativeDefaultEffort: ReasoningEffort.medium,
        },
        alias_gpt51: {
          kind: 'openai',
          supportedEfforts: [
            ReasoningEffort.unset,
            ReasoningEffort.none,
            ReasoningEffort.low,
            ReasoningEffort.medium,
            ReasoningEffort.high,
          ],
          defaultBehavior: 'model_default',
          nativeDefaultEffort: ReasoningEffort.none,
          configuredDefaultEffort: ReasoningEffort.high,
        },
      },
    },
  };

  it('treats explicit Auto differently from absent reasoning effort', () => {
    const implicitConversation = {
      endpoint: EModelEndpoint.azureOpenAI,
      model: 'alias_gpt51',
    } as Partial<TConversation>;
    const explicitConversation = {
      endpoint: EModelEndpoint.azureOpenAI,
      model: 'alias_gpt51',
      reasoning_effort: ReasoningEffort.unset,
    } as Partial<TConversation>;

    const implicitResult = resolveReasoningState({
      conversation: implicitConversation,
      endpointsConfig,
    });
    const explicitResult = resolveReasoningState({
      conversation: explicitConversation,
      endpointsConfig,
    });

    expect(implicitResult.hasExplicitUserChoice).toBe(false);
    expect(implicitResult.effectiveEffort).toBe(ReasoningEffort.high);
    expect(explicitResult.hasExplicitUserChoice).toBe(true);
    expect(explicitResult.savedEffort).toBe(ReasoningEffort.unset);
    expect(explicitResult.effectiveEffort).toBe(ReasoningEffort.unset);
  });

  it('normalizes saved effort when the active model does not support it', () => {
    const result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'alias_gpt51',
        reasoning_effort: ReasoningEffort.minimal,
      } as Partial<TConversation>,
      endpointsConfig,
    });

    expect(result.savedEffort).toBe(ReasoningEffort.minimal);
    expect(result.effectiveEffort).toBe(ReasoningEffort.none);
    expect(result.normalizedFromSaved).toBe(true);
  });

  it('supports Azure gpt-5.4 with Auto, Low, Medium, and High', () => {
    const result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.4',
      } as Partial<TConversation>,
      endpointsConfig,
    });

    expect(result.isVisible).toBe(true);
    expect(result.supportedEfforts).toEqual([
      ReasoningEffort.unset,
      ReasoningEffort.low,
      ReasoningEffort.medium,
      ReasoningEffort.high,
    ]);
  });

  it('normalizes Azure gpt-5.4 none to low', () => {
    const result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.4',
        reasoning_effort: ReasoningEffort.none,
      } as Partial<TConversation>,
      endpointsConfig,
    });

    expect(result.savedEffort).toBe(ReasoningEffort.none);
    expect(result.effectiveEffort).toBe(ReasoningEffort.low);
    expect(result.normalizedFromSaved).toBe(true);
  });

  it('supports Azure gpt-5.5 thinking controls through xhigh', () => {
    const result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.5',
      } as Partial<TConversation>,
      endpointsConfig,
    });

    expect(result.isVisible).toBe(true);
    expect(result.isEditable).toBe(true);
    expect(result.supportedEfforts).toEqual([
      ReasoningEffort.unset,
      ReasoningEffort.none,
      ReasoningEffort.low,
      ReasoningEffort.medium,
      ReasoningEffort.high,
      ReasoningEffort.xhigh,
    ]);
    expect(result.displayEffort).toBe(ReasoningEffort.medium);
  });

  it('shows reasoning controls for OpenAI gpt-5.1', () => {
    const result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.openAI,
        model: 'gpt-5.1',
      } as Partial<TConversation>,
      endpointsConfig,
    });

    expect(result.isVisible).toBe(true);
    expect(result.supportedEfforts).toEqual([
      ReasoningEffort.unset,
      ReasoningEffort.none,
      ReasoningEffort.low,
      ReasoningEffort.medium,
      ReasoningEffort.high,
    ]);
    expect(result.displayEffort).toBe(ReasoningEffort.none);
    expect(result.effectiveEffort).toBe(ReasoningEffort.none);
  });

  it('uses the model default when no explicit or configured default exists', () => {
    const result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.openAI,
        model: 'gpt-5',
      } as Partial<TConversation>,
      endpointsConfig,
    });

    expect(result.displayEffort).toBe(ReasoningEffort.medium);
    expect(result.effectiveEffort).toBe(ReasoningEffort.medium);
  });

  it('supports xhigh for OpenAI gpt-5.4', () => {
    const result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.openAI,
        model: 'gpt-5.4',
      } as Partial<TConversation>,
      endpointsConfig,
    });

    expect(result.isVisible).toBe(true);
    expect(result.supportedEfforts).toEqual([
      ReasoningEffort.unset,
      ReasoningEffort.none,
      ReasoningEffort.low,
      ReasoningEffort.medium,
      ReasoningEffort.high,
      ReasoningEffort.xhigh,
    ]);
  });

  it('supports OpenAI gpt-5.5-pro with Medium, High, and XHigh', () => {
    const result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.openAI,
        model: 'gpt-5.5-pro',
      } as Partial<TConversation>,
      endpointsConfig,
    });

    expect(result.isVisible).toBe(true);
    expect(result.isEditable).toBe(true);
    expect(result.supportedEfforts).toEqual([
      ReasoningEffort.unset,
      ReasoningEffort.medium,
      ReasoningEffort.high,
      ReasoningEffort.xhigh,
    ]);
    expect(result.displayEffort).toBe(ReasoningEffort.medium);
  });

  it('preserves the original saved choice when switching back to a compatible model', () => {
    const gpt51Result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'alias_gpt51',
        reasoning_effort: ReasoningEffort.minimal,
      } as Partial<TConversation>,
      endpointsConfig,
    });

    const gpt5Result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'alias_gpt5',
        reasoning_effort: ReasoningEffort.minimal,
      } as Partial<TConversation>,
      endpointsConfig,
    });

    expect(gpt51Result.savedEffort).toBe(ReasoningEffort.minimal);
    expect(gpt51Result.effectiveEffort).toBe(ReasoningEffort.none);
    expect(gpt5Result.savedEffort).toBe(ReasoningEffort.minimal);
    expect(gpt5Result.effectiveEffort).toBe(ReasoningEffort.minimal);
  });

  it('resolves agent-backed Azure models using the provider model profile', () => {
    const result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.agents,
      } as Partial<TConversation>,
      endpointsConfig,
      agentContext: {
        provider: EModelEndpoint.azureOpenAI,
        model: 'alias_gpt51',
        configuredReasoningEffort: ReasoningEffort.high,
      },
    });

    expect(result.isVisible).toBe(true);
    expect(result.effectiveEffort).toBe(ReasoningEffort.high);
    expect(result.supportedEfforts).toEqual([
      ReasoningEffort.unset,
      ReasoningEffort.none,
      ReasoningEffort.low,
      ReasoningEffort.medium,
      ReasoningEffort.high,
    ]);
  });

  it('preserves explicit agent Auto for agent defaults', () => {
    const result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.agents,
      } as Partial<TConversation>,
      endpointsConfig,
      agentContext: {
        provider: EModelEndpoint.azureOpenAI,
        model: 'alias_gpt51',
        hasConfiguredReasoningEffort: true,
        configuredReasoningEffort: ReasoningEffort.unset,
      },
    });

    expect(result.isVisible).toBe(true);
    expect(result.displayEffort).toBe(ReasoningEffort.unset);
    expect(result.effectiveEffort).toBe(ReasoningEffort.unset);
    expect(result.isLocked).toBe(false);
    expect(result.isEditable).toBe(true);
  });

  it('ignores conversation overrides when the agent locks reasoning effort', () => {
    const result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.agents,
        reasoning_effort: ReasoningEffort.low,
      } as Partial<TConversation>,
      endpointsConfig,
      agentContext: {
        provider: EModelEndpoint.azureOpenAI,
        model: 'alias_gpt51',
        hasConfiguredReasoningEffort: true,
        configuredReasoningEffort: ReasoningEffort.high,
        allowReasoningEffortOverride: false,
      },
    });

    expect(result.hasExplicitUserChoice).toBe(false);
    expect(result.effectiveEffort).toBe(ReasoningEffort.high);
    expect(result.isLocked).toBe(true);
    expect(result.isEditable).toBe(false);
  });

  it('defaults missing agent override policy to editable', () => {
    const result = resolveReasoningState({
      conversation: {
        endpoint: EModelEndpoint.agents,
        reasoning_effort: ReasoningEffort.low,
      } as Partial<TConversation>,
      endpointsConfig,
      agentContext: {
        provider: EModelEndpoint.azureOpenAI,
        model: 'alias_gpt51',
        hasConfiguredReasoningEffort: true,
        configuredReasoningEffort: ReasoningEffort.high,
      },
    });

    expect(result.hasExplicitUserChoice).toBe(true);
    expect(result.effectiveEffort).toBe(ReasoningEffort.low);
    expect(result.isLocked).toBe(false);
    expect(result.isEditable).toBe(true);
  });
});
