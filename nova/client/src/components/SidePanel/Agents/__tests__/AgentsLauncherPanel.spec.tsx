/**
 * @jest-environment jsdom
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import * as t from 'librechat-data-provider';
import {
  ClassificationMode,
  DataClassification,
  EModelEndpoint,
  LocalStorageKeys,
} from 'librechat-data-provider';

const mockShowToast = jest.fn();
const mockNewConversation = jest.fn();
const mockToggleFavoriteAgent = jest.fn();
const mockTrackAgentUsage = jest.fn();
const mockUseSidebarAgentsQuery = jest.fn();
const mockUseAgentCategories = jest.fn();
const mockInvalidateQueries = jest.fn();
const mockOpenForEdit = jest.fn();
const mockFavorites: Array<{ agentId: string }> = [];

jest.mock('@tanstack/react-query', () => {
  const actual = jest.requireActual('@tanstack/react-query');
  return {
    ...actual,
    useQueryClient: () => ({
      invalidateQueries: mockInvalidateQueries,
    }),
  };
});

jest.mock('@ariakit/react/menu', () => ({
  MenuButton: ({ children, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button type="button" {...props}>
      {children}
    </button>
  ),
}));

jest.mock('@librechat/client', () => ({
  Button: ({
    children,
    variant: _variant,
    size: _size,
    ...props
  }: React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: string;
    size?: string;
  }) => <button {...props}>{children}</button>,
  Dropdown: ({
    value,
    onChange,
    options,
    ariaLabel,
  }: {
    value: string;
    onChange: (value: string) => void;
    options: Array<{ label: string; value: string }>;
    ariaLabel: string;
  }) => (
    <select aria-label={ariaLabel} value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
  DropdownPopup: ({
    trigger,
    items,
  }: {
    trigger: React.ReactNode;
    items: Array<{ label: string; onClick: (e: React.MouseEvent) => void; show?: boolean }>;
  }) => (
    <>
      {trigger}
      {items
        .filter((item) => item.show !== false)
        .map((item) => (
          <button key={item.label} type="button" onClick={item.onClick}>
            {item.label}
          </button>
        ))}
    </>
  ),
  FilterInput: ({
    inputId,
    label,
    value,
    onChange,
  }: {
    inputId: string;
    label: string;
    value: string;
    onChange: (event: React.ChangeEvent<HTMLInputElement>) => void;
  }) => <input id={inputId} aria-label={label} value={value} onChange={onChange} />,
  Skeleton: ({ className }: { className?: string }) => <div className={className} />,
  TooltipAnchor: ({ render }: { render: React.ReactNode }) => <>{render}</>,
  useToastContext: () => ({
    showToast: mockShowToast,
  }),
}));

jest.mock('recoil', () => ({
  ...jest.requireActual('recoil'),
  useRecoilValue: () => 'en',
}));

jest.mock('~/store', () => ({
  __esModule: true,
  default: {
    lang: Symbol('lang'),
  },
}));

jest.mock('~/hooks', () => ({
  useAgentCategories: () => mockUseAgentCategories(),
  useAuthContext: () => ({
    user: { id: 'user-1', role: 'USER' },
  }),
  useFavorites: () => ({
    favorites: mockFavorites,
    toggleFavoriteAgent: mockToggleFavoriteAgent,
  }),
  useHasAccess: () => true,
  useLocalize: () => (key: string) => key,
  useNewConvo: () => ({
    newConversation: mockNewConversation,
  }),
  useShowMarketplace: () => true,
}));

jest.mock('~/components/Agents/Builder', () => ({
  useAgentBuilderState: () => ({
    openForEdit: mockOpenForEdit,
  }),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({
    data: {
      protectedB: {
        enabled: true,
      },
    },
  }),
}));

jest.mock('~/data-provider/Agents', () => ({
  useSidebarAgentsQuery: () => mockUseSidebarAgentsQuery(),
  useTrackAgentUsageMutation: () => ({
    mutate: mockTrackAgentUsage,
  }),
}));

jest.mock('~/utils', () => {
  const actual = jest.requireActual('~/utils');
  return {
    ...actual,
    cn: (...values: Array<string | false | null | undefined>) => values.filter(Boolean).join(' '),
    isProtectedBAgent: (agent: t.SidebarAgent) => agent.dataClassification === 'protected_b',
    renderAgentAvatar: (agent: t.SidebarAgent) => <span>{(agent.name ?? '').charAt(0)}</span>,
  };
});

import AgentsLauncherPanel from '../AgentsLauncherPanel';

const createAgent = (id: string, overrides: Partial<t.SidebarAgent> = {}): t.SidebarAgent => ({
  _id: id,
  id,
  category: '',
  governance: {
    status: 'published',
    isOfficial: false,
  },
  visibility: 'private',
  ownershipRank: 1,
  canEdit: true,
  canUse: true,
  lastUsedAt: null,
  isPinned: false,
  pinIndex: null,
  ...overrides,
  name: overrides.name ?? id,
  avatar: overrides.avatar ?? null,
});

const renderPanel = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/c/new']}>
        <AgentsLauncherPanel />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe('AgentsLauncherPanel', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    mockFavorites.length = 0;
    mockUseAgentCategories.mockReturnValue({ categories: [] });
    mockUseSidebarAgentsQuery.mockReturnValue({
      data: { data: [] },
      isLoading: false,
    });
  });

  it('starts a Protected B chat when a Protected B sidebar agent is selected', () => {
    const agent = createAgent('protected-agent', {
      name: 'Protected Agent',
      dataClassification: DataClassification.protected_b,
    });
    mockUseSidebarAgentsQuery.mockReturnValue({
      data: { data: [agent] },
      isLoading: false,
    });

    renderPanel();
    fireEvent.click(screen.getByText('Protected Agent'));

    expect(mockNewConversation).toHaveBeenCalledWith({
      template: expect.objectContaining({
        agent_id: 'protected-agent',
        endpoint: EModelEndpoint.agents,
        classification: DataClassification.protected_b,
        dataClassification: DataClassification.protected_b,
        classificationMode: ClassificationMode.protected_b,
      }),
      preset: expect.objectContaining({
        agent_id: 'protected-agent',
        dataClassification: DataClassification.protected_b,
      }),
    });
    expect(localStorage.getItem(`${LocalStorageKeys.AGENT_ID_PREFIX}0`)).toBe('protected-agent');
    expect(mockTrackAgentUsage).not.toHaveBeenCalled();
  });

  it('toggles the favorite pin state from the row action menu', () => {
    mockUseSidebarAgentsQuery.mockReturnValue({
      data: { data: [createAgent('agent-1', { name: 'Agent One' })] },
      isLoading: false,
    });

    renderPanel();
    fireEvent.click(screen.getByTestId('launcher-agent-options-agent-1'));
    fireEvent.click(screen.getByText('com_ui_pin'));

    expect(mockToggleFavoriteAgent).toHaveBeenCalledWith('agent-1');
    expect(mockInvalidateQueries).toHaveBeenCalled();
    expect(mockNewConversation).not.toHaveBeenCalled();
  });

  it('opens the agent builder from the row action menu when the agent is editable', () => {
    mockUseSidebarAgentsQuery.mockReturnValue({
      data: { data: [createAgent('agent-1', { name: 'Agent One', canEdit: true })] },
      isLoading: false,
    });

    renderPanel();
    fireEvent.click(screen.getByTestId('launcher-agent-options-agent-1'));
    fireEvent.click(screen.getByText('com_agents_builder_edit_button'));

    expect(mockOpenForEdit).toHaveBeenCalledWith('agent-1');
    expect(mockNewConversation).not.toHaveBeenCalled();
    expect(mockToggleFavoriteAgent).not.toHaveBeenCalled();
  });

  it('hides the edit action when the agent is not editable', () => {
    mockUseSidebarAgentsQuery.mockReturnValue({
      data: { data: [createAgent('agent-1', { name: 'Agent One', canEdit: false })] },
      isLoading: false,
    });

    renderPanel();
    fireEvent.click(screen.getByTestId('launcher-agent-options-agent-1'));

    expect(screen.queryByText('com_agents_builder_edit_button')).not.toBeInTheDocument();
    expect(screen.getByText('com_ui_pin')).toBeInTheDocument();
  });

  it('hides the edit action for official agents when the user is not an admin', () => {
    mockUseSidebarAgentsQuery.mockReturnValue({
      data: {
        data: [
          createAgent('agent-1', {
            name: 'Official Agent',
            canEdit: true,
            governance: { status: 'published', isOfficial: true },
          }),
        ],
      },
      isLoading: false,
    });

    renderPanel();
    fireEvent.click(screen.getByTestId('launcher-agent-options-agent-1'));

    expect(screen.queryByText('com_agents_builder_edit_button')).not.toBeInTheDocument();
  });

  it('renders every sidebar agent returned by the API', () => {
    mockUseSidebarAgentsQuery.mockReturnValue({
      data: {
        data: Array.from({ length: 9 }, (_, index) =>
          createAgent(`agent-${index}`, { name: `Agent ${index}` }),
        ),
      },
      isLoading: false,
    });

    renderPanel();

    expect(screen.getAllByTestId('launcher-agent-item')).toHaveLength(9);
  });

  it('places the icon-only new agent action in the filter toolbar', () => {
    renderPanel();

    const newAgentButton = screen.getByRole('button', { name: 'com_agents_nav_new_agent' });
    expect(screen.getByRole('search')).toContainElement(newAgentButton);
    expect(newAgentButton).toHaveClass('size-9');
  });

  it('uses chat list density for agent rows', () => {
    mockUseSidebarAgentsQuery.mockReturnValue({
      data: {
        data: [
          createAgent('pinned-agent', { name: 'Pinned Agent', isPinned: true }),
          createAgent('recent-agent', { name: 'Recent Agent' }),
        ],
      },
      isLoading: false,
    });

    renderPanel();

    const pinnedHeading = screen.getByText('com_agents_nav_pinned');
    const recentHeading = screen.getByText('com_agents_nav_recent');

    expect(pinnedHeading.parentElement).not.toHaveClass('gap-1');
    expect(recentHeading.parentElement).not.toHaveClass('gap-1');
    expect(pinnedHeading).toHaveClass('pb-1', 'pt-2');
    expect(recentHeading).toHaveClass('mt-2', 'border-t', 'pb-1', 'pt-2');
    screen.getAllByTestId('launcher-agent-item').forEach((row) => expect(row).toHaveClass('h-9'));
  });

  it('filters sidebar agents by their category and localized name', () => {
    mockUseAgentCategories.mockReturnValue({
      categories: [
        { label: 'Policy', value: 'policy' },
        { label: 'Research', value: 'research' },
      ],
    });
    mockUseSidebarAgentsQuery.mockReturnValue({
      data: {
        data: [
          createAgent('policy-agent', { name: 'Policy Advisor', category: 'policy' }),
          createAgent('research-agent', { name: 'Research Analyst', category: 'research' }),
        ],
      },
      isLoading: false,
    });

    renderPanel();

    fireEvent.change(screen.getByRole('combobox', { name: 'com_agents_filters_title' }), {
      target: { value: 'policy' },
    });
    expect(screen.getByText('Policy Advisor')).toBeInTheDocument();
    expect(screen.queryByText('Research Analyst')).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox', { name: 'com_agents_filters_title' }), {
      target: { value: 'all' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'com_agents_search_name' }), {
      target: { value: 'analyst' },
    });
    expect(screen.queryByText('Policy Advisor')).not.toBeInTheDocument();
    expect(screen.getByText('Research Analyst')).toBeInTheDocument();
  });
});
