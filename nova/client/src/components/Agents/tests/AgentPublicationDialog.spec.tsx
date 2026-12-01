import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useUpdateResourcePermissionsMutation } from 'librechat-data-provider/react-query';
import { AccessRoleIds, ResourceType } from 'librechat-data-provider';
import type t from 'librechat-data-provider';
import AgentPublicationDialog from '../AgentPublicationDialog';
import { useGetAgentByIdQuery, useUnpublishAgentMutation } from '~/data-provider/Agents';

jest.mock('~/hooks', () => ({
  useLocalize: jest.fn(
    () => (key: string, values?: Record<string, string>) =>
      values?.name ? `${key}: ${values.name}` : key,
  ),
}));

jest.mock('@librechat/client', () => ({
  Button: ({
    children,
    onClick,
    disabled,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" onClick={onClick} disabled={disabled} {...props}>
      {children}
    </button>
  ),
  Input: (props: React.InputHTMLAttributes<HTMLInputElement>) => <input {...props} />,
  OGDialog: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  OGDialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  OGDialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
  useToastContext: jest.fn(() => ({
    showToast: jest.fn(),
  })),
}));

jest.mock('librechat-data-provider/react-query', () => ({
  useUpdateResourcePermissionsMutation: jest.fn(),
}));

jest.mock('~/data-provider/Agents', () => ({
  useGetAgentByIdQuery: jest.fn(),
  useUnpublishAgentMutation: jest.fn(),
}));

const mockPublishMutateAsync = jest.fn();
const mockUnpublishMutateAsync = jest.fn();
const mockEditAgent = jest.fn();

const renderWithClient = (ui: React.ReactElement) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(<QueryClientProvider client={queryClient}>{ui}</QueryClientProvider>);
};

const baseAgent = {
  _id: 'agent-db-id',
  id: 'agent_123',
  name: 'Policy Agent',
  name_en: 'Policy Agent',
  name_fr: 'Agent de politiques',
  description_en: 'Answers policy questions.',
  description_fr: 'Répond aux questions sur les politiques.',
  provider: 'openAI',
  model: 'gpt-4.1',
  tools: [],
  governance: { status: 'draft', isOfficial: false },
  visibility: 'private',
} as t.Agent;

describe('AgentPublicationDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (useUpdateResourcePermissionsMutation as jest.Mock).mockReturnValue({
      mutateAsync: mockPublishMutateAsync.mockResolvedValue({}),
      isLoading: false,
    });
    (useUnpublishAgentMutation as jest.Mock).mockReturnValue({
      mutateAsync: mockUnpublishMutateAsync.mockResolvedValue({}),
      isLoading: false,
    });
    (useGetAgentByIdQuery as jest.Mock).mockReturnValue({ data: undefined });
  });

  it('blocks publication when bilingual metadata is missing', () => {
    renderWithClient(
      <AgentPublicationDialog
        agent={{ ...baseAgent, name_fr: '', description_fr: '   ' }}
        localizedName="Policy Agent"
        canRequestPublication={true}
        canUnpublish={false}
        onEditAgent={mockEditAgent}
      />,
    );

    expect(screen.getByText('com_agents_publish_requirement_name_en_met')).toBeInTheDocument();
    expect(screen.getByText('com_agents_publish_requirement_name_fr_missing')).toBeInTheDocument();
    expect(screen.getByText('com_agents_publish_missing_requirements')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'com_agents_publish_submit_request' }),
    ).toBeDisabled();
  });

  it('refreshes publish requirements from the latest agent metadata', () => {
    (useGetAgentByIdQuery as jest.Mock).mockReturnValue({
      data: { ...baseAgent, description_fr: 'Description française à jour.' },
    });

    renderWithClient(
      <AgentPublicationDialog
        agent={{ ...baseAgent, description_fr: '' }}
        localizedName="Policy Agent"
        canRequestPublication={true}
        canUnpublish={false}
        onEditAgent={mockEditAgent}
      />,
    );

    expect(
      screen.getByText('com_agents_publish_requirement_description_fr_met'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'com_agents_publish_submit_request' }),
    ).not.toBeDisabled();
  });

  it('submits a public agent viewer publication request when requirements pass', async () => {
    const user = userEvent.setup();

    renderWithClient(
      <AgentPublicationDialog
        agent={baseAgent}
        localizedName="Policy Agent"
        canRequestPublication={true}
        canUnpublish={false}
        onEditAgent={mockEditAgent}
      />,
    );

    await user.click(screen.getByRole('button', { name: 'com_agents_publish_submit_request' }));

    expect(mockPublishMutateAsync).toHaveBeenCalledWith({
      resourceType: ResourceType.AGENT,
      resourceId: 'agent-db-id',
      data: {
        updated: [],
        removed: [],
        public: true,
        publicAccessRoleId: AccessRoleIds.AGENT_VIEWER,
      },
    });
  });

  it('requires the visible agent name before unpublishing', async () => {
    const user = userEvent.setup();

    renderWithClient(
      <AgentPublicationDialog
        agent={{
          ...baseAgent,
          visibility: 'marketplace',
          governance: { status: 'published', isOfficial: false },
        }}
        localizedName="Policy Agent"
        canRequestPublication={false}
        canUnpublish={true}
        onEditAgent={mockEditAgent}
      />,
    );

    const unpublishButton = screen.getByRole('button', { name: 'com_agents_unpublish_submit' });
    expect(unpublishButton).toBeDisabled();

    await user.type(screen.getByLabelText('com_agents_unpublish_confirm_aria'), 'Policy Agent');
    expect(unpublishButton).toBeEnabled();

    await user.click(unpublishButton);
    expect(mockUnpublishMutateAsync).toHaveBeenCalledWith({
      agent_id: 'agent_123',
      confirmationName: 'Policy Agent',
    });
  });
});
