/**
 * @jest-environment jsdom
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { FormProvider, useForm } from 'react-hook-form';
import { AgentCapabilities } from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import { getDefaultAgentFormValues } from '~/utils';
import StepAdvanced from '../StepAdvanced';

let mockCapabilities: AgentCapabilities[] = [];

jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }) => <button {...props}>{children}</button>,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key) => key,
}));

jest.mock('~/Providers', () => ({
  useAgentPanelContext: () => ({
    agentsConfig: { capabilities: mockCapabilities },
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
      </FormProvider>
    );
  }

  return render(<Harness />);
}

describe('StepAdvanced', () => {
  beforeEach(() => {
    mockCapabilities = [];
  });

  it('hides subagents when the capability is unavailable', () => {
    renderStepAdvanced();

    expect(screen.queryByTestId('agent-subagents')).not.toBeInTheDocument();
    expect(screen.getByTestId('agent-handoffs')).toBeInTheDocument();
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
});
