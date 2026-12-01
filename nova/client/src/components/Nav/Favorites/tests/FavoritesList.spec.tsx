import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RecoilRoot } from 'recoil';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import { BrowserRouter } from 'react-router-dom';
import { Constants, EModelEndpoint, LocalStorageKeys, dataService } from 'librechat-data-provider';
import type t from 'librechat-data-provider';
import { AGENT_IDS } from '~/constants/agents';

const mockShowToast = jest.fn();

// Mock store before importing FavoritesList
jest.mock('~/store', () => {
  const { atom } = jest.requireActual('recoil');
  return {
    __esModule: true,
    default: {
      lang: atom({
        key: 'mock-lang-atom',
        default: 'en',
      }),
      search: atom({
        key: 'mock-search-atom',
        default: { query: '' },
      }),
      conversationByIndex: (index: number) =>
        atom({
          key: `mock-conversation-atom-${index}`,
          default: null,
        }),
    },
  };
});
import FavoritesList from '../FavoritesList';

type FavoriteItem = {
  agentId?: string;
  model?: string;
  endpoint?: string;
};
type SidebarAgentFixture = {
  _id: string;
  id: string;
  name: string;
  category: string;
  dataClassification?: 'unclassified' | 'protected_b';
  governance: {
    status: string;
    isOfficial: boolean;
  };
  visibility: string;
  ownershipRank: number;
  canEdit: boolean;
  canUse: boolean;
  lastUsedAt?: string;
  isPinned?: boolean;
  pinIndex?: number;
};
type SidebarAgentsQueryMock = {
  data: {
    data: SidebarAgentFixture[];
  };
  isLoading: boolean;
};
type StartupConfigFixture = {
  protectedB?: {
    enabled?: boolean;
  };
  modelSpecs?: {
    interactionModeDefaults?: {
      chat?: string;
      work?: string;
    };
    list?: t.TModelSpec[];
  };
};

// Mock dataService
jest.mock('librechat-data-provider', () => ({
  ...jest.requireActual('librechat-data-provider'),
  dataService: {
    getAgentById: jest.fn(),
  },
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  useToastContext: () => ({
    showToast: mockShowToast,
  }),
}));

// Mock hooks
const mockFavorites: FavoriteItem[] = [];
const mockToggleFavoriteAgent = jest.fn();
const mockUseFavorites = jest.fn(() => ({
  favorites: mockFavorites,
  reorderFavorites: jest.fn(),
  toggleFavoriteAgent: mockToggleFavoriteAgent,
  isLoading: false,
}));
const mockUseHasAccess = jest.fn(
  ({ permission }: { permission: string }) => permission === 'USE' || permission === 'CREATE',
);
const mockUseAgentCategories = jest.fn(() => ({
  categories: [],
  emptyCategory: null,
  isLoading: false,
}));
const mockUseSidebarAgentsQuery = jest.fn<SidebarAgentsQueryMock, []>(() => ({
  data: { data: [] },
  isLoading: false,
}));
const mockUseGetStartupConfig = jest.fn<{ data: StartupConfigFixture }, []>(() => ({
  data: {
    protectedB: {
      enabled: true,
    },
  },
}));
const mockTrackAgentUsageMutate = jest.fn();
const mockNewConversation = jest.fn();
const mockOnSelectEndpoint = jest.fn();

jest.mock('~/hooks', () => ({
  useFavorites: () => mockUseFavorites(),
  useHasAccess: (params: { permission: string }) => mockUseHasAccess(params),
  useLocalize: () => (key: string) => key,
  useShowMarketplace: () => false,
  useAgentCategories: () => mockUseAgentCategories(),
  useAuthContext: () => ({ user: { id: 'user-1', role: 'USER' } }),
  useNewConvo: () => ({ newConversation: mockNewConversation }),
  useGetConversation: () => () => null,
  useAgentCategories: () => ({ categories: [] }),
}));

jest.mock('~/components/Agents/Builder', () => ({
  useAgentBuilderState: () => ({
    openForEdit: jest.fn(),
  }),
}));

jest.mock('~/Providers', () => ({
  useAssistantsMapContext: () => ({}),
}));

jest.mock('~/hooks/Input/useSelectMention', () => () => ({
  onSelectEndpoint: mockOnSelectEndpoint,
}));

jest.mock('~/data-provider', () => ({
  useGetEndpointsQuery: () => ({ data: {} }),
  useGetStartupConfig: () => mockUseGetStartupConfig(),
}));

jest.mock('~/data-provider/Agents', () => ({
  useSidebarAgentsQuery: () => mockUseSidebarAgentsQuery(),
  useTrackAgentUsageMutation: () => ({
    mutate: mockTrackAgentUsageMutate,
  }),
}));

jest.mock('../FavoriteItem', () => ({
  __esModule: true,
  default: ({ item, type }: { item: any; type: string }) => (
    <div data-testid="favorite-item" data-type={type}>
      {type === 'agent' ? item.name : item.model}
    </div>
  ),
}));

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

const renderWithProviders = (ui: React.ReactElement) => {
  const queryClient = createTestQueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <RecoilRoot>
        <BrowserRouter>
          <DndProvider backend={HTML5Backend}>{ui}</DndProvider>
        </BrowserRouter>
      </RecoilRoot>
    </QueryClientProvider>,
  );
};

describe('FavoritesList', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    mockFavorites.length = 0;
    mockToggleFavoriteAgent.mockReset();
    mockNewConversation.mockReset();
    mockOnSelectEndpoint.mockReset();
    mockShowToast.mockReset();
    mockUseGetStartupConfig.mockReset();
    mockUseAgentCategories.mockReset();
    mockUseFavorites.mockImplementation(() => ({
      favorites: mockFavorites,
      reorderFavorites: jest.fn(),
      toggleFavoriteAgent: mockToggleFavoriteAgent,
      isLoading: false,
    }));
    mockUseHasAccess.mockImplementation(
      ({ permission }: { permission: string }) => permission === 'USE' || permission === 'CREATE',
    );
    mockUseSidebarAgentsQuery.mockImplementation(() => ({
      data: { data: [] },
      isLoading: false,
    }));
    mockUseAgentCategories.mockImplementation(() => ({
      categories: [],
      emptyCategory: null,
      isLoading: false,
    }));
    mockUseGetStartupConfig.mockImplementation(() => ({
      data: {
        protectedB: {
          enabled: true,
        },
      },
    }));
  });

  describe('rendering', () => {
    it('should render the agents section when favorites are empty but agent creation is available', () => {
      const { container } = renderWithProviders(<FavoritesList />);
      expect(container.firstChild).not.toBeNull();
    });

    it('should render the agents section when users can create agents without marketplace access', () => {
      const { getByText } = renderWithProviders(<FavoritesList />);

      expect(getByText('com_agents_nav_section')).toBeInTheDocument();
      expect(getByText('com_agents_nav_new_agent')).toBeInTheDocument();
    });

    it('should render sidebar agents from the dedicated sidebar query', () => {
      mockUseSidebarAgentsQuery.mockReturnValueOnce({
        data: {
          data: [
            {
              _id: '507f1f77bcf86cd799439011',
              id: 'agent_sidebar',
              name: 'Sidebar Agent',
              category: 'general',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 0,
              canEdit: true,
              canUse: true,
              lastUsedAt: '2026-04-03T12:00:00.000Z',
            },
          ],
        },
        isLoading: false,
      });

      const { getByText } = renderWithProviders(<FavoritesList />);

      expect(getByText('Sidebar Agent')).toBeInTheDocument();
    });

    it('hides a pinned legacy Nova favorite when Chat has a model-spec default', () => {
      mockFavorites.push(
        { agentId: AGENT_IDS.DEFAULT },
        { agentId: AGENT_IDS.PROTECTED_B_DEFAULT },
      );
      mockUseGetStartupConfig.mockReturnValueOnce({
        data: {
          protectedB: { enabled: true },
          modelSpecs: {
            interactionModeDefaults: { chat: 'tbs-nova-terra', work: 'tbs-nova-sol' },
          },
        },
      });
      mockUseSidebarAgentsQuery.mockReturnValueOnce({
        data: {
          data: [
            {
              _id: '507f1f77bcf86cd799439051',
              id: AGENT_IDS.DEFAULT,
              name: 'Legacy TBS Nova',
              category: 'general',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 0,
              canEdit: false,
              canUse: true,
              isPinned: true,
              pinIndex: 0,
            },
            {
              _id: '507f1f77bcf86cd799439052',
              id: AGENT_IDS.PROTECTED_B_DEFAULT,
              name: 'TBS Nova Protected B',
              category: 'general',
              dataClassification: 'protected_b',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 0,
              canEdit: false,
              canUse: true,
              isPinned: true,
              pinIndex: 1,
            },
          ],
        },
        isLoading: false,
      });

      renderWithProviders(<FavoritesList />);

      expect(screen.queryByText('Legacy TBS Nova')).not.toBeInTheDocument();
      expect(screen.getByText('TBS Nova Protected B')).toBeInTheDocument();
      expect(screen.getAllByTestId('sidebar-agent-item')).toHaveLength(1);
    });

    it('hides a recent legacy Nova agent without hiding other recent agents', () => {
      mockUseGetStartupConfig.mockReturnValueOnce({
        data: {
          protectedB: { enabled: true },
          modelSpecs: { interactionModeDefaults: { chat: 'tbs-nova-terra' } },
        },
      });
      mockUseSidebarAgentsQuery.mockReturnValueOnce({
        data: {
          data: [
            {
              _id: '507f1f77bcf86cd799439053',
              id: AGENT_IDS.DEFAULT,
              name: 'Recent Legacy TBS Nova',
              category: 'general',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 2,
              canEdit: false,
              canUse: true,
              lastUsedAt: '2026-04-03T12:00:00.000Z',
            },
            {
              _id: '507f1f77bcf86cd799439054',
              id: 'agent_recent_custom',
              name: 'Recent Policy Agent',
              category: 'policy',
              governance: { status: 'published', isOfficial: false },
              visibility: 'marketplace',
              ownershipRank: 2,
              canEdit: false,
              canUse: true,
              lastUsedAt: '2026-04-03T11:00:00.000Z',
            },
          ],
        },
        isLoading: false,
      });

      renderWithProviders(<FavoritesList />);

      expect(screen.queryByText('Recent Legacy TBS Nova')).not.toBeInTheDocument();
      expect(screen.getByText('Recent Policy Agent')).toBeInTheDocument();
      expect(screen.getAllByTestId('sidebar-agent-item')).toHaveLength(1);
    });

    it('keeps the legacy Nova agent visible when no Chat model-spec default is configured', () => {
      mockUseSidebarAgentsQuery.mockReturnValueOnce({
        data: {
          data: [
            {
              _id: '507f1f77bcf86cd799439055',
              id: AGENT_IDS.DEFAULT,
              name: 'Legacy TBS Nova',
              category: 'general',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 2,
              canEdit: false,
              canUse: true,
            },
          ],
        },
        isLoading: false,
      });

      renderWithProviders(<FavoritesList />);

      expect(screen.getByText('Legacy TBS Nova')).toBeInTheDocument();
    });

    it('starts a fresh chat when a sidebar agent is clicked', async () => {
      mockUseSidebarAgentsQuery.mockReturnValueOnce({
        data: {
          data: [
            {
              _id: '507f1f77bcf86cd799439011',
              id: 'agent_sidebar',
              name: 'Sidebar Agent',
              category: 'general',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 0,
              canEdit: true,
              canUse: true,
              lastUsedAt: '2026-04-03T12:00:00.000Z',
            },
          ],
        },
        isLoading: false,
      });

      renderWithProviders(<FavoritesList />);

      fireEvent.click(screen.getByText('Sidebar Agent'));

      expect(mockOnSelectEndpoint).not.toHaveBeenCalled();
      expect(mockTrackAgentUsageMutate).not.toHaveBeenCalled();
      expect(localStorage.getItem(`${LocalStorageKeys.AGENT_ID_PREFIX}0`)).toBe('agent_sidebar');
      expect(mockNewConversation).toHaveBeenCalledWith({
        template: expect.objectContaining({
          conversationId: Constants.NEW_CONVO,
          endpoint: EModelEndpoint.agents,
          agent_id: 'agent_sidebar',
          classificationMode: 'unclassified',
          classification: 'unclassified',
          dataClassification: 'unclassified',
        }),
        preset: expect.objectContaining({
          conversationId: Constants.NEW_CONVO,
          endpoint: EModelEndpoint.agents,
          agent_id: 'agent_sidebar',
        }),
      });
    });

    it('starts a Protected B chat when the sidebar row is classified as Protected B', async () => {
      mockUseSidebarAgentsQuery.mockReturnValueOnce({
        data: {
          data: [
            {
              _id: '507f1f77bcf86cd799439013',
              id: 'agent_protected_sidebar',
              name: 'Protected Agent',
              category: 'general',
              dataClassification: 'protected_b',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 0,
              canEdit: true,
              canUse: true,
              lastUsedAt: '2026-04-03T12:00:00.000Z',
            },
          ],
        },
        isLoading: false,
      });

      renderWithProviders(<FavoritesList />);

      fireEvent.click(screen.getByText('Protected Agent'));

      expect(mockNewConversation).toHaveBeenCalledWith({
        template: expect.objectContaining({
          conversationId: Constants.NEW_CONVO,
          endpoint: EModelEndpoint.agents,
          agent_id: 'agent_protected_sidebar',
          classificationMode: 'protected_b',
          classification: 'protected_b',
          dataClassification: 'protected_b',
        }),
        preset: expect.objectContaining({
          conversationId: Constants.NEW_CONVO,
          endpoint: EModelEndpoint.agents,
          agent_id: 'agent_protected_sidebar',
        }),
      });
    });

    it('blocks launching a Protected B sidebar agent when Protected B is disabled', async () => {
      mockUseGetStartupConfig.mockReturnValueOnce({
        data: {
          protectedB: {
            enabled: false,
          },
        },
      });
      mockUseSidebarAgentsQuery.mockReturnValueOnce({
        data: {
          data: [
            {
              _id: '507f1f77bcf86cd799439014',
              id: 'agent_protected_disabled',
              name: 'Disabled Protected Agent',
              category: 'general',
              dataClassification: 'protected_b',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 0,
              canEdit: true,
              canUse: true,
              lastUsedAt: '2026-04-03T12:00:00.000Z',
            },
          ],
        },
        isLoading: false,
      });

      renderWithProviders(<FavoritesList />);

      fireEvent.click(screen.getByText('Disabled Protected Agent'));

      expect(mockNewConversation).not.toHaveBeenCalled();
      expect(mockTrackAgentUsageMutate).not.toHaveBeenCalled();
      expect(mockShowToast).toHaveBeenCalledWith({
        message: 'com_ui_protected_b_disabled_view_only',
        status: 'warning',
      });
    });

    it('should render pinned agents above dynamic agents and keep model favorites in the generic favorites row', async () => {
      mockFavorites.push({ agentId: 'pinned-agent' }, { model: 'gpt-5.4', endpoint: 'openAI' });

      mockUseSidebarAgentsQuery.mockReturnValueOnce({
        data: {
          data: [
            {
              _id: '507f1f77bcf86cd799439021',
              id: 'pinned-agent',
              name: 'Pinned Agent',
              category: 'general',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 0,
              canEdit: true,
              canUse: true,
              lastUsedAt: '2026-04-03T10:00:00.000Z',
              isPinned: true,
              pinIndex: 0,
            },
            {
              _id: '507f1f77bcf86cd799439022',
              id: 'dynamic-agent',
              name: 'Dynamic Agent',
              category: 'general',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 2,
              canEdit: false,
              canUse: true,
              lastUsedAt: '2026-04-03T12:00:00.000Z',
            },
          ],
        },
        isLoading: false,
      });

      renderWithProviders(<FavoritesList />);

      await waitFor(() => {
        expect(screen.getAllByTestId('sidebar-agent-item')).toHaveLength(2);
      });

      const sidebarItems = screen.getAllByTestId('sidebar-agent-item');
      expect(sidebarItems[0]).toHaveTextContent('Pinned Agent');
      expect(sidebarItems[1]).toHaveTextContent('Dynamic Agent');
      expect(screen.getByTestId('sidebar-agent-pin-pinned-agent')).toBeInTheDocument();
      expect(screen.queryByTestId('sidebar-agent-pin-dynamic-agent')).not.toBeInTheDocument();

      const favoriteItems = screen.getAllByTestId('favorite-item');
      expect(favoriteItems).toHaveLength(1);
      expect(favoriteItems[0]).toHaveAttribute('data-type', 'model');
      expect(favoriteItems[0]).toHaveTextContent('gpt-5.4');
      expect(screen.queryByTestId('favorite-item')).not.toHaveTextContent('Pinned Agent');
    });

    it('should cap the combined pinned and recent sidebar agents at five', async () => {
      mockFavorites.push({ agentId: 'pinned-1' }, { agentId: 'pinned-2' }, { agentId: 'pinned-3' });

      mockUseSidebarAgentsQuery.mockReturnValueOnce({
        data: {
          data: [
            ...Array.from({ length: 3 }, (_, index) => ({
              _id: `507f1f77bcf86cd79943903${index}`,
              id: `pinned-${index + 1}`,
              name: `Pinned ${index + 1}`,
              category: 'general',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 0,
              canEdit: true,
              canUse: true,
              lastUsedAt: `2026-04-03T0${index}:00:00.000Z`,
              isPinned: true,
              pinIndex: index,
            })),
            ...Array.from({ length: 4 }, (_, index) => ({
              _id: `507f1f77bcf86cd79943904${index}`,
              id: `dynamic-${index + 1}`,
              name: `Dynamic ${index + 1}`,
              category: 'general',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 2,
              canEdit: false,
              canUse: true,
              lastUsedAt: `2026-04-03T1${index}:00:00.000Z`,
            })),
          ],
        },
        isLoading: false,
      });

      renderWithProviders(<FavoritesList />);

      await waitFor(() => {
        expect(screen.getAllByTestId('sidebar-agent-item')).toHaveLength(5);
      });

      expect(screen.getByText('Pinned 1')).toBeInTheDocument();
      expect(screen.getByText('Pinned 2')).toBeInTheDocument();
      expect(screen.getByText('Pinned 3')).toBeInTheDocument();
      expect(screen.getByText('Dynamic 1')).toBeInTheDocument();
      expect(screen.getByText('Dynamic 2')).toBeInTheDocument();
      expect(screen.queryByText('Dynamic 3')).not.toBeInTheDocument();
      expect(screen.queryByText('Dynamic 4')).not.toBeInTheDocument();
    });

    it('should cap sidebar agents at three in compact height mode', async () => {
      mockFavorites.push({ agentId: 'pinned-1' }, { agentId: 'pinned-2' });

      mockUseSidebarAgentsQuery.mockReturnValueOnce({
        data: {
          data: [
            ...Array.from({ length: 2 }, (_, index) => ({
              _id: `507f1f77bcf86cd79943913${index}`,
              id: `pinned-${index + 1}`,
              name: `Pinned ${index + 1}`,
              category: 'general',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 0,
              canEdit: true,
              canUse: true,
              lastUsedAt: `2026-04-03T0${index}:00:00.000Z`,
              isPinned: true,
              pinIndex: index,
            })),
            ...Array.from({ length: 3 }, (_, index) => ({
              _id: `507f1f77bcf86cd79943914${index}`,
              id: `dynamic-${index + 1}`,
              name: `Dynamic ${index + 1}`,
              category: 'general',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 2,
              canEdit: false,
              canUse: true,
              lastUsedAt: `2026-04-03T1${index}:00:00.000Z`,
            })),
          ],
        },
        isLoading: false,
      });

      renderWithProviders(<FavoritesList isCompactHeight />);

      await waitFor(() => {
        expect(screen.getAllByTestId('sidebar-agent-item')).toHaveLength(3);
      });

      expect(screen.getByText('Pinned 1')).toBeInTheDocument();
      expect(screen.getByText('Pinned 2')).toBeInTheDocument();
      expect(screen.getByText('Dynamic 1')).toBeInTheDocument();
      expect(screen.queryByText('Dynamic 2')).not.toBeInTheDocument();
      expect(screen.queryByText('Dynamic 3')).not.toBeInTheDocument();
    });

    it('should render nothing when favorites and agent actions are both unavailable', () => {
      mockUseHasAccess.mockReturnValue(false);

      const { container } = renderWithProviders(<FavoritesList />);
      expect(container.firstChild).toBeNull();
    });

    it('should render skeleton while loading', () => {
      mockUseFavorites.mockReturnValueOnce({
        favorites: [],
        reorderFavorites: jest.fn(),
        toggleFavoriteAgent: mockToggleFavoriteAgent,
        isLoading: true,
      });

      const { container } = renderWithProviders(<FavoritesList />);
      // Skeletons should be present during loading - container should have children
      expect(container.firstChild).not.toBeNull();
      // When loading, the component renders skeleton placeholders (check for content, not specific CSS)
      expect(container.innerHTML).toContain('div');
    });
  });

  describe('missing agent handling', () => {
    it('should render valid pinned agents from sidebar response and not fetch missing pins', async () => {
      mockFavorites.push({ agentId: 'valid-agent' }, { agentId: 'deleted-agent' });
      mockUseSidebarAgentsQuery.mockReturnValueOnce({
        data: {
          data: [
            {
              _id: '507f1f77bcf86cd799439031',
              id: 'valid-agent',
              name: 'Valid Agent',
              category: 'general',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 0,
              canEdit: true,
              canUse: true,
              isPinned: true,
              pinIndex: 0,
            },
          ],
        },
        isLoading: false,
      });

      renderWithProviders(<FavoritesList />);

      await waitFor(() => {
        expect(screen.getAllByTestId('sidebar-agent-item')).toHaveLength(1);
      });
      const sidebarItems = screen.getAllByTestId('sidebar-agent-item');

      expect(sidebarItems).toHaveLength(1);
      expect(sidebarItems[0]).toHaveTextContent('Valid Agent');
      expect(dataService.getAgentById as jest.Mock).not.toHaveBeenCalled();
    });

    it('should not show infinite loading skeleton when the sidebar response omits missing pins', async () => {
      mockFavorites.push({ agentId: 'deleted-agent' });
      mockUseSidebarAgentsQuery.mockReturnValueOnce({
        data: { data: [] },
        isLoading: false,
      });

      renderWithProviders(<FavoritesList />);

      expect(screen.queryAllByTestId('sidebar-agent-item')).toHaveLength(0);
      expect(dataService.getAgentById as jest.Mock).not.toHaveBeenCalled();
    });

    it('should treat revoked pins as omitted sidebar rows', async () => {
      mockFavorites.push({ agentId: 'valid-agent' }, { agentId: 'revoked-agent' });
      mockUseSidebarAgentsQuery.mockReturnValueOnce({
        data: {
          data: [
            {
              _id: '507f1f77bcf86cd799439032',
              id: 'valid-agent',
              name: 'Valid Agent',
              category: 'general',
              governance: { status: 'draft', isOfficial: false },
              visibility: 'private',
              ownershipRank: 0,
              canEdit: true,
              canUse: true,
              isPinned: true,
              pinIndex: 0,
            },
          ],
        },
        isLoading: false,
      });

      renderWithProviders(<FavoritesList />);

      await waitFor(() => {
        expect(screen.getAllByTestId('sidebar-agent-item')).toHaveLength(1);
      });

      const sidebarItems = screen.getAllByTestId('sidebar-agent-item');
      expect(sidebarItems).toHaveLength(1);
      expect(sidebarItems[0]).toHaveTextContent('Valid Agent');
      expect(dataService.getAgentById as jest.Mock).not.toHaveBeenCalled();
    });
  });
});
