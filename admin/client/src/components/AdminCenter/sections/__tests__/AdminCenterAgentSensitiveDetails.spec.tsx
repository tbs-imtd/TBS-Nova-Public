import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import AgentSensitiveDetailsPanel from '../agents/AgentSensitiveDetailsPanel';

const loadingLabel = 'Loading';
const mockUseGetAdminAgentSensitiveDetailsQuery = jest.fn();
const mockRefetch = jest.fn();

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  children: React.ReactNode;
  variant?: string;
  size?: string;
};

jest.mock('@librechat/client', () => ({
  Button: ({ children, ...props }: ButtonProps) => <button {...props}>{children}</button>,
  Spinner: () => <span>{loadingLabel}</span>,
}));

jest.mock('~/data-provider', () => ({
  useGetAdminAgentSensitiveDetailsQuery: (...args: unknown[]) =>
    mockUseGetAdminAgentSensitiveDetailsQuery(...args),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<string, string | number>) => {
    const labels: Record<string, string> = {
      com_ui_admin_agents_revision_history: 'Revision history',
      com_ui_admin_agents_version_history_empty: 'No historical versions are available.',
      com_ui_admin_agents_version_heading: `Version ${values?.version ?? ''}`.trim(),
      com_ui_admin_agents_name_en: 'Name (English)',
      com_ui_admin_agents_name_fr: 'Name (French)',
      com_ui_admin_agents_description_en: 'Description (English)',
      com_ui_admin_agents_description_fr: 'Description (French)',
      com_ui_admin_agents_model: 'Model',
      com_ui_admin_agents_instructions: 'Instructions',
      com_ui_admin_agents_empty_value: 'No value available.',
      com_ui_admin_agents_sensitive_details_load_error: 'Failed to load sensitive agent details.',
      com_ui_retry: 'Retry',
    };

    return labels[key] ?? key;
  },
}));

describe('AgentSensitiveDetailsPanel', () => {
  beforeEach(() => {
    mockRefetch.mockReset();
    mockUseGetAdminAgentSensitiveDetailsQuery.mockReset();
    mockUseGetAdminAgentSensitiveDetailsQuery.mockImplementation(
      (_agentId: string, config?: { enabled?: boolean }) => ({
        data: config?.enabled
          ? {
              id: 'agent_sensitive_test',
              versions: [
                {
                  versionNumber: 2,
                  name: 'Sensitive Agent',
                  name_en: 'Sensitive Agent',
                  name_fr: 'Agent sensible',
                  description: 'Sensitive description',
                  description_en: 'Sensitive description',
                  description_fr: 'Description sensible',
                  instructions: 'Raw system prompt',
                  provider: 'openAI',
                  model: 'gpt-4o',
                  createdAt: '2026-04-13T10:00:00.000Z',
                  updatedAt: '2026-04-13T10:00:00.000Z',
                },
                {
                  versionNumber: 1,
                  name: 'Sensitive Agent',
                  name_en: 'Sensitive Agent',
                  name_fr: null,
                  description: 'Sensitive description',
                  description_en: 'Sensitive description',
                  description_fr: null,
                  instructions: 'Initial prompt',
                  provider: 'openAI',
                  model: 'gpt-4o-mini',
                  createdAt: '2026-04-10T10:00:00.000Z',
                  updatedAt: '2026-04-10T10:00:00.000Z',
                },
              ],
            }
          : undefined,
        isLoading: false,
        isError: false,
        refetch: mockRefetch,
      }),
    );
  });

  it('does not load revision details until the section is revealed', () => {
    render(<AgentSensitiveDetailsPanel agentId="agent_sensitive_test" />);

    expect(screen.getByText('Revision history')).toBeInTheDocument();
    expect(screen.queryByText('Raw system prompt')).not.toBeInTheDocument();
    expect(mockUseGetAdminAgentSensitiveDetailsQuery).toHaveBeenCalledWith(
      'agent_sensitive_test',
      expect.objectContaining({ enabled: false }),
    );
  });

  it('loads and expands revision history after reveal', () => {
    render(<AgentSensitiveDetailsPanel agentId="agent_sensitive_test" />);

    fireEvent.click(screen.getByRole('button', { name: 'Revision history' }));
    fireEvent.click(screen.getByRole('button', { name: /Version 1/ }));

    expect(mockUseGetAdminAgentSensitiveDetailsQuery).toHaveBeenLastCalledWith(
      'agent_sensitive_test',
      expect.objectContaining({ enabled: true }),
    );
    expect(screen.getByText('Initial prompt')).toBeInTheDocument();
    expect(screen.getByText('gpt-4o-mini')).toBeInTheDocument();
  });

  it('shows an inline error state and retry action when sensitive details fail to load', () => {
    mockUseGetAdminAgentSensitiveDetailsQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: mockRefetch,
    });

    render(<AgentSensitiveDetailsPanel agentId="agent_sensitive_test" />);

    fireEvent.click(screen.getByRole('button', { name: 'Revision history' }));

    expect(screen.getByText('Failed to load sensitive agent details.')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));

    expect(mockRefetch).toHaveBeenCalledTimes(1);
  });
});
