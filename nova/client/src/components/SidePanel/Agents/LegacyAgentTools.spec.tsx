import { fireEvent, render, screen } from '@testing-library/react';
import { FormProvider, useForm, useWatch } from 'react-hook-form';
import { AgentCapabilities } from 'librechat-data-provider';

import type { TPlugin } from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import LegacyAgentTools, { getLegacyAgentToolIds } from './LegacyAgentTools';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<number, string>) =>
    key === 'com_agents_builder_remove_legacy_tool' ? `Remove ${values?.[0]}` : key,
}));

const initialTools = [
  'calculator',
  'orphaned-tool',
  AgentCapabilities.web_search,
  'notify_action_example',
  'lookup_mcp_policy-server',
  'unavailable-mcp-server',
];
const regularTools = [{ pluginKey: 'calculator', name: 'Calculator' }] as TPlugin[];

function TestHarness() {
  const methods = useForm<AgentForm>({
    defaultValues: {
      tools: initialTools,
    },
  });
  const tools = useWatch({ control: methods.control, name: 'tools' });
  const legacyToolIds = getLegacyAgentToolIds(tools, regularTools);

  return (
    <FormProvider {...methods}>
      <LegacyAgentTools toolIds={legacyToolIds} regularTools={regularTools} />
      <output data-testid="selected-tools">{JSON.stringify(tools)}</output>
    </FormProvider>
  );
}

describe('LegacyAgentTools', () => {
  it('shows only positively identified retired built-in selections', () => {
    render(<TestHarness />);

    expect(screen.getByText('Calculator')).toBeInTheDocument();
    expect(screen.queryByText('orphaned-tool')).not.toBeInTheDocument();
    expect(screen.queryByText(AgentCapabilities.web_search)).not.toBeInTheDocument();
    expect(screen.queryByText('notify_action_example')).not.toBeInTheDocument();
    expect(screen.queryByText('lookup_mcp_policy-server')).not.toBeInTheDocument();
    expect(screen.queryByText('unavailable-mcp-server')).not.toBeInTheDocument();
  });

  it('removes a legacy selection from the agent form without uninstalling a user integration', () => {
    render(<TestHarness />);

    fireEvent.click(screen.getByRole('button', { name: 'Remove Calculator' }));

    expect(screen.queryByText('Calculator')).not.toBeInTheDocument();
    expect(screen.getByTestId('selected-tools')).toHaveTextContent(
      JSON.stringify(initialTools.filter((toolId) => toolId !== 'calculator')),
    );
  });
});
