import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RecoilRoot } from 'recoil';
import { MemoryRouter, useNavigate } from 'react-router-dom';

import { PermissionBits } from 'librechat-data-provider';
import type t from 'librechat-data-provider';

import AgentDetailContent from '../AgentDetailContent';

jest.mock('react-router-dom', () => ({
  ...jest.requireActual('react-router-dom'),
  useNavigate: jest.fn(),
}));

jest.mock('~/hooks', () => ({
  useLocalize: jest.fn(() => (key: string) => key),
  useAuthContext: jest.fn(() => ({
    user: { id: 'user-123', role: 'USER' },
  })),
  useFavorites: jest.fn(() => ({
    isFavoriteAgent: jest.fn(() => false),
    toggleFavoriteAgent: jest.fn(),
  })),
  useAgentCategories: jest.fn(() => ({
    categories: [{ value: 'general', label: 'General' }],
  })),
  useResourcePermissions: jest.fn(() => ({
    hasPermission: jest.fn(() => false),
    hasExplicitPermission: jest.fn(() => false),
    isAuthor: false,
    isLoading: false,
  })),
  useHasAccess: jest.fn(() => false),
  useAuthContext: jest.fn(() => ({
    user: { id: 'user-1', role: 'USER' },
  })),
}));

jest.mock('~/components/Agents/Builder', () => ({
  useAgentBuilderState: jest.fn(() => ({
    openForEdit: jest.fn(),
  })),
}));

jest.mock('~/components/Sharing', () => ({
  GenericGrantAccessDialog: () => null,
}));

jest.mock('../AgentPublicationDialog', () => ({
  __esModule: true,
  default: ({ canRequestPublication }: { canRequestPublication: boolean }) =>
    canRequestPublication ? <button type="button" aria-label="publish-request-action" /> : null,
}));

const mockShowToast = jest.fn();

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | null | undefined>) => classes.filter(Boolean).join(' '),
  renderAgentAvatar: jest.fn(() => <div data-testid="agent-avatar" />),
  getCategoryCardStyles: jest.fn(() => ({
    border: {},
    pill: {},
  })),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  OGDialogContent: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="dialog-content">{children}</div>
  ),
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
  useToastContext: jest.fn(() => ({
    showToast: mockShowToast,
  })),
}));

const mockNavigate = jest.fn();

const renderWithProviders = (ui: React.ReactElement) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <RecoilRoot>
        <MemoryRouter>{ui}</MemoryRouter>
      </RecoilRoot>
    </QueryClientProvider>,
  );
};

describe('AgentDetailContent', () => {
  const mockAgent = {
    _id: 'agent-db-id',
    id: 'agent_seed_006',
    name: 'Leave Policy Advisor',
    description: 'Answers policy questions.',
    created_at: 0,
    avatar: null,
    category: 'general',
    model: 'gpt-4.1',
    provider: 'openAI',
    model_parameters: {
      temperature: null,
      maxContextTokens: null,
      max_context_tokens: null,
      max_output_tokens: null,
      top_p: null,
      frequency_penalty: null,
      presence_penalty: null,
    },
    instructions: 'help',
    tools: [],
  } satisfies t.Agent;

  beforeEach(() => {
    jest.clearAllMocks();
    (useNavigate as jest.Mock).mockReturnValue(mockNavigate);
  });

  it('launches the clicked agent with an explicit fresh-chat URL', async () => {
    const user = userEvent.setup();

    renderWithProviders(<AgentDetailContent agent={mockAgent} />);

    await user.click(screen.getByRole('button', { name: 'com_agents_start_chat' }));

    expect(mockNavigate).toHaveBeenCalledWith('/c/new?agent_id=agent_seed_006');
  });

  it('hides regular edit actions for admins who do not own the agent', () => {
    const hooks = jest.requireMock('~/hooks');
    hooks.useAuthContext.mockReturnValueOnce({
      user: { id: 'admin-123', role: 'ADMIN' },
    });
    hooks.useResourcePermissions.mockReturnValueOnce({
      hasPermission: jest.fn(() => true),
      hasExplicitPermission: jest.fn(() => false),
      isAuthor: false,
      isLoading: false,
    });

    renderWithProviders(
      <AgentDetailContent agent={{ ...mockAgent, author: 'user-123' } as t.Agent} />,
    );

    expect(screen.queryByText('com_agents_builder_edit_button')).not.toBeInTheDocument();
  });

  it('shows regular edit actions for admins explicitly shared with edit access', () => {
    const hooks = jest.requireMock('~/hooks');
    hooks.useAuthContext.mockReturnValueOnce({
      user: { id: 'admin-123', role: 'ADMIN' },
    });
    hooks.useResourcePermissions.mockReturnValueOnce({
      hasPermission: jest.fn(() => true),
      hasExplicitPermission: jest.fn((permission: number) => permission === PermissionBits.EDIT),
      isAuthor: false,
      isLoading: false,
    });

    renderWithProviders(
      <AgentDetailContent agent={{ ...mockAgent, author: 'user-123' } as t.Agent} />,
    );

    expect(screen.getByText('com_agents_builder_edit_button')).toBeInTheDocument();
  });

  it('shows the marketplace publish request action for the agent creator', () => {
    const hooks = jest.requireMock('~/hooks');
    hooks.useResourcePermissions.mockReturnValueOnce({
      hasPermission: jest.fn(() => true),
      hasExplicitPermission: jest.fn(() => false),
      isAuthor: true,
      isLoading: false,
    });

    renderWithProviders(
      <AgentDetailContent
        agent={
          {
            ...mockAgent,
            author: 'user-123',
            name_en: 'Leave Policy Advisor',
            name_fr: 'Conseiller en politiques de conge',
            description_en: 'Answers policy questions.',
            description_fr: 'Repond aux questions sur les politiques.',
          } as t.Agent
        }
      />,
    );

    expect(screen.getByRole('button', { name: 'publish-request-action' })).toBeInTheDocument();
  });

  it('hides the marketplace publish request action without resource share access', () => {
    const hooks = jest.requireMock('~/hooks');
    hooks.useResourcePermissions.mockReturnValueOnce({
      hasPermission: jest.fn(() => false),
      hasExplicitPermission: jest.fn(() => false),
      isAuthor: false,
      isLoading: false,
    });

    renderWithProviders(
      <AgentDetailContent
        agent={
          {
            ...mockAgent,
            author: 'other-user',
            name_en: 'Leave Policy Advisor',
            name_fr: 'Conseiller en politiques de conge',
            description_en: 'Answers policy questions.',
            description_fr: 'Repond aux questions sur les politiques.',
          } as t.Agent
        }
      />,
    );

    expect(
      screen.queryByRole('button', { name: 'publish-request-action' }),
    ).not.toBeInTheDocument();
  });
});
