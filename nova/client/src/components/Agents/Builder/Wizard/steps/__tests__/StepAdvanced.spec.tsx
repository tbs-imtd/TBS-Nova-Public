/**
 * @jest-environment jsdom
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { FormProvider, useForm } from 'react-hook-form';
import { AgentCapabilities } from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import { getDefaultAgentFormValues } from '~/utils';
import StepAdvanced from '../StepAdvanced';

let mockCapabilities: AgentCapabilities[] = [];
let mockMaxRecursionLimit: number | undefined;

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  Button: ({ children, ...props }) => <button {...props}>{children}</button>,
  Switch: ({ checked, onCheckedChange, ...props }) => (
    <button
      type="button"
      aria-pressed={checked === true}
      onClick={() => onCheckedChange?.(checked !== true)}
      {...props}
    />
  ),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key) => key,
}));

jest.mock('~/Providers', () => ({
  useAgentPanelContext: () => ({
    agentsConfig: {
      capabilities: mockCapabilities,
      maxRecursionLimit: mockMaxRecursionLimit,
    },
  }),
}));

jest.mock('~/components/SidePanel/Agents/Advanced/AgentHandoffs', () => () => (
  <div data-testid="agent-handoffs" />
));

jest.mock('~/components/SidePanel/Agents/Advanced/AgentChain', () => () => (
  <div data-testid="agent-chain" />
));

jest.mock('~/components/SidePanel/Agents/Advanced/AgentSubagents', () => () => (
  <div data-testid="agent-subagents" />
));

function renderStepAdvanced(showSubagents = true) {
  function Harness() {
    const methods = useForm<AgentForm>({
      defaultValues: {
        ...getDefaultAgentFormValues(),
        id: 'agent_primary',
      },
    });

    return (
      <FormProvider {...methods}>
        <StepAdvanced showHeader={false} showSubagents={showSubagents} />
        <output data-testid="end-after-tools">{String(methods.watch('end_after_tools'))}</output>
        <output data-testid="hide-sequential-outputs">
          {String(methods.watch('hide_sequential_outputs'))}
        </output>
        <output data-testid="recursion-limit">{String(methods.watch('recursion_limit'))}</output>
        <output data-testid="form-dirty">{String(methods.formState.isDirty)}</output>
      </FormProvider>
    );
  }

  return render(<Harness />);
}

describe('StepAdvanced', () => {
  beforeEach(() => {
    mockCapabilities = [];
    mockMaxRecursionLimit = undefined;
  });

  it('hides subagents when the capability is unavailable', () => {
    renderStepAdvanced();

    expect(screen.queryByTestId('agent-subagents')).not.toBeInTheDocument();
    expect(screen.getByTestId('agent-handoffs')).toBeInTheDocument();
  });

  it('associates advanced field labels and descriptions with their controls', () => {
    renderStepAdvanced();

    const recursionInput = screen.getByLabelText('com_ui_agent_recursion_limit');
    expect(recursionInput).toHaveAttribute(
      'aria-describedby',
      'builder-recursion-limit-description',
    );
    expect(recursionInput).toHaveAccessibleDescription(
      'com_agents_builder_advanced_max_steps_desc',
    );
    expect(screen.getByLabelText('com_agents_builder_advanced_support_name')).toHaveAttribute(
      'id',
      'builder-support-name',
    );
    expect(screen.getByLabelText('com_agents_builder_advanced_support_email')).toHaveAttribute(
      'id',
      'builder-support-email',
    );
  });

  it('renders subagents when the capability is available', () => {
    mockCapabilities = [AgentCapabilities.subagents];

    renderStepAdvanced();

    expect(screen.getByTestId('agent-subagents')).toBeInTheDocument();
  });

  it('can hide subagents even when the capability is available', () => {
    mockCapabilities = [AgentCapabilities.subagents];

    renderStepAdvanced(false);

    expect(screen.queryByTestId('agent-subagents')).not.toBeInTheDocument();
    expect(screen.getByTestId('agent-handoffs')).toBeInTheDocument();
  });

  it('updates the advanced tool response behavior settings', () => {
    mockCapabilities = [
      AgentCapabilities.end_after_tools,
      AgentCapabilities.hide_sequential_outputs,
    ];
    renderStepAdvanced();

    fireEvent.click(screen.getByLabelText('com_agents_builder_advanced_end_after_tools'));
    fireEvent.click(screen.getByLabelText('com_agents_builder_advanced_hide_sequential_outputs'));

    expect(screen.getByTestId('end-after-tools')).toHaveTextContent('true');
    expect(screen.getByTestId('hide-sequential-outputs')).toHaveTextContent('true');
    expect(screen.getByLabelText('com_agents_builder_advanced_end_after_tools')).toHaveAttribute(
      'aria-describedby',
      'builder-end-after-tools-description',
    );
    expect(
      screen.getByLabelText('com_agents_builder_advanced_hide_sequential_outputs'),
    ).toHaveAttribute('aria-describedby', 'builder-hide-sequential-outputs-description');
  });

  it('hides advanced tool response settings that the endpoint does not support', () => {
    renderStepAdvanced();

    expect(
      screen.queryByLabelText('com_agents_builder_advanced_end_after_tools'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText('com_agents_builder_advanced_hide_sequential_outputs'),
    ).not.toBeInTheDocument();
  });

  it('uses the configured recursion maximum and caps entered values', () => {
    mockMaxRecursionLimit = 12;
    renderStepAdvanced();

    const input = screen.getByRole('spinbutton');
    expect(input).toHaveAttribute('max', '12');

    fireEvent.change(input, { target: { value: '13' } });

    expect(screen.getByTestId('recursion-limit')).toHaveTextContent('12');
    expect(screen.getByTestId('form-dirty')).toHaveTextContent('true');
  });

  it('clamps recursion values to the minimum and marks the form dirty', () => {
    renderStepAdvanced();

    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '-4' } });

    expect(screen.getByTestId('recursion-limit')).toHaveTextContent('1');
    expect(screen.getByTestId('form-dirty')).toHaveTextContent('true');
  });

  it('does not exceed the draft schema recursion maximum', () => {
    mockMaxRecursionLimit = 1000;
    renderStepAdvanced();

    expect(screen.getByRole('spinbutton')).toHaveAttribute('max', '500');
  });

  it('allows entering an elevated limit without interrupting editing', () => {
    renderStepAdvanced();
    fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '500' } });

    expect(screen.getByTestId('recursion-limit')).toHaveTextContent('500');
    expect(screen.getByTestId('form-dirty')).toHaveTextContent('true');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
  });
});
