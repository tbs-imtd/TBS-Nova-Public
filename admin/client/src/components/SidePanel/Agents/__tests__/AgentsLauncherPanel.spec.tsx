/**
 * @jest-environment jsdom
 */
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import {
  ClassificationMode,
  DataClassification,
  EModelEndpoint,
  LocalStorageKeys,
} from 'librechat-data-provider';

import type t from 'librechat-data-provider';

const mockShowToast = jest.fn();
const mockNewConversation = jest.fn();
const mockToggleFavoriteAgent = jest.fn();
const mockTrackAgentUsage = jest.fn();
const mockUseSidebarAgentsQuery = jest.fn();
const mockInvalidateQueries = jest.fn();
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
  DropdownPopup: ({
    trigger,
    items,
  }: {
    trigger: React.ReactNode;
    items: Array<{ label: string; onClick: (e: React.MouseEvent) => void }>;
  }) => (
    <>
      {trigger}
      {items.map((item) => (
        <button key={item.label} type="button" onClick={item.onClick}>
          {item.label}
        </button>
      ))}
    </>
  ),
  Skeleton: ({ className }: { className?: string }) => <div className={className} />,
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
  useAgentCategories: () => ({ categories: [] }),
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

jest.mock('~/utils', () => ({
  cn: (...values: Array<string | false | null | undefined>) => values.filter(Boolean).join(' '),
  isProtectedBAgent: (agent: t.SidebarAgent) => agent.dataClassification === 'protected_b',
  renderAgentAvatar: (agent: t.SidebarAgent) => <span>{(agent.name ?? '').charAt(0)}</span>,
}));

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
});
