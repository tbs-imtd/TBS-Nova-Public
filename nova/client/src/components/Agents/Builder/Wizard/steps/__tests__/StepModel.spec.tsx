/**
 * @jest-environment jsdom
 */
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { FormProvider, useForm, useFormState, useWatch } from 'react-hook-form';
import { ReasoningEffort } from 'librechat-data-provider';
import { getDefaultAgentFormValues } from '~/utils';
import StepModel from '../StepModel';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => {
    const translations: Record<string, string> = {
      com_agents_builder_model_heading: 'Model',
      com_agents_builder_model_desc: 'Model description',
      com_agents_builder_model_provider: 'Provider',
      com_agents_builder_model_provider_select: 'Select a provider...',
      com_agents_builder_model_select: 'Select a model...',
      com_agents_builder_model_select_provider_first: 'Select a provider first',
      com_agents_builder_model_max_tokens: 'Max Output Tokens',
      com_agents_builder_model_max_tokens_desc: 'Max output tokens description',
      com_agents_builder_model_default_placeholder: 'Default',
      com_agents_builder_reasoning_default: 'No agent default',
      com_agents_builder_reasoning_override_label: 'End-user control',
      com_agents_builder_reasoning_override_checkbox:
        'Allow users to change reasoning effort in chat',
      com_agents_builder_reasoning_override_description:
        "Turn this off to lock the agent's reasoning effort for everyone using it.",
      com_endpoint_reasoning_effort: 'Reasoning Effort',
      com_endpoint_openai_reasoning_effort: 'Reasoning help',
      com_ui_auto: 'Auto',
      com_ui_none: 'None',
      com_ui_minimal: 'Minimal',
      com_ui_low: 'Low',
      com_ui_medium: 'Medium',
      com_ui_high: 'High',
      com_ui_xhigh: 'XHigh',
    };

    return translations[key] ?? key;
  },
}));

jest.mock('~/data-provider', () => ({
  useGetEndpointsQuery: () => ({
    data: {
      agents: { allowedProviders: ['openAI'] },
      openAI: {},
    },
  }),
  useGetStartupConfig: () => ({ data: {} }),
}));

jest.mock('librechat-data-provider/react-query', () => ({
  useGetModelsQuery: () => ({
    data: {
      openAI: ['gpt-5.4', 'gpt-4o'],
    },
  }),
}));

function WatchValues() {
  const reasoningEffort = useWatch({ name: 'reasoning_effort' });
  const allowOverride = useWatch({ name: 'allow_reasoning_effort_override' });
  const { dirtyFields } = useFormState();

  return (
    <>
      <div data-testid="reasoning-effort">
        {reasoningEffort === undefined ? 'undefined' : String(reasoningEffort)}
      </div>
      <div data-testid="allow-override">{String(allowOverride)}</div>
      <div data-testid="dirty-fields">{JSON.stringify(dirtyFields)}</div>
    </>
  );
}

function TestHarness({ defaultValues }: { defaultValues?: Record<string, unknown> }) {
  const methods = useForm({
    defaultValues: {
      ...getDefaultAgentFormValues(),
      provider: { label: 'openAI', value: 'openAI' },
      model: 'gpt-5.4',
      ...defaultValues,
    },
  });

  return (
    <FormProvider {...methods}>
      <StepModel />
      <WatchValues />
    </FormProvider>
  );
}

describe('StepModel', () => {
  it('renders reasoning controls for supported models', () => {
    render(<TestHarness />);

    expect(screen.getByLabelText('Reasoning Effort')).toBeInTheDocument();
    expect(screen.getByText('Allow users to change reasoning effort in chat')).toBeInTheDocument();
  });

  it('clears reasoning settings when switching to an unsupported model', async () => {
    render(
      <TestHarness
        defaultValues={{
          reasoning_effort: ReasoningEffort.high,
          allow_reasoning_effort_override: false,
        }}
      />,
    );

    fireEvent.change(screen.getByLabelText('Model *'), {
      target: { value: 'gpt-4o' },
    });

    await waitFor(() => {
      expect(screen.queryByLabelText('Reasoning Effort')).not.toBeInTheDocument();
    });

    expect(screen.getByTestId('reasoning-effort')).toHaveTextContent('null');
    expect(screen.getByTestId('allow-override')).toHaveTextContent('true');
  });

  it('marks an existing agent dirty when an invalid provider and model are corrected', async () => {
    render(
      <TestHarness
        defaultValues={{
          id: 'agent-existing',
          provider: { label: 'azureOpenAI', value: 'azureOpenAI' },
          model: 'disallowed-model',
        }}
      />,
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Provider *')).toHaveValue('openAI');
      expect(screen.getByLabelText('Model *')).toHaveValue('gpt-5.4');
    });
    expect(screen.getByTestId('dirty-fields')).toHaveTextContent('provider');
    expect(screen.getByTestId('dirty-fields')).toHaveTextContent('model');
  });
});
