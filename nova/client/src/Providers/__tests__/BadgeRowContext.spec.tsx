import { RecoilRoot, useRecoilValue } from 'recoil';
import { render, screen, waitFor } from '@testing-library/react';
import { EModelEndpoint, LocalStorageKeys } from 'librechat-data-provider';
import type { TEphemeralAgent, TModelSpec, TStartupConfig } from 'librechat-data-provider';
import { InteractionMode } from '~/common/interaction';
import { ephemeralAgentByConvoId } from '~/store';
import BadgeRowProvider from '../BadgeRowContext';

const mockSetIsDialogOpen = jest.fn();
const mockSetMCPValues = jest.fn();
const mockInitializeServer = jest.fn();
let mockStartupConfig: TStartupConfig | undefined;
let mockMCPServerManager: {
  selectableServers: Array<{ serverName: string }>;
  mcpValues: string[];
  connectionStatus?: Record<
    string,
    { connectionState: 'connected' | 'connecting' | 'disconnected' | 'error' }
  >;
  setMCPValues: typeof mockSetMCPValues;
  initializeServer: typeof mockInitializeServer;
  isInitializing: () => boolean;
};

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: jest.fn(() => ({ data: mockStartupConfig })),
}));

jest.mock('~/hooks', () => ({
  useGetAgentsConfig: jest.fn(() => ({ agentsConfig: null })),
  useMCPServerManager: jest.fn(() => mockMCPServerManager),
  useSearchApiKeyForm: jest.fn(() => ({ setIsDialogOpen: mockSetIsDialogOpen })),
  useToolToggle: jest.fn(() => ({})),
}));

function AgentState({ conversationId }: { conversationId: string }) {
  const agent = useRecoilValue(ephemeralAgentByConvoId(conversationId));
  return <output data-testid="agent-state">{JSON.stringify(agent)}</output>;
}

describe('BadgeRowProvider', () => {
  beforeEach(() => {
    localStorage.clear();
    jest.clearAllMocks();
    mockMCPServerManager = {
      selectableServers: [],
      mcpValues: [],
      connectionStatus: {},
      setMCPValues: mockSetMCPValues,
      initializeServer: mockInitializeServer,
      isInitializing: () => false,
    };
    mockStartupConfig = {
      modelSpecs: {
        list: [
          {
            name: 'tbs-nova-sol',
            label: 'TBS Nova · Sol',
            executeCode: true,
            artifacts: true,
            preset: {
              endpoint: EModelEndpoint.agents,
              model: 'gpt-5.6-sol',
            },
          } as TModelSpec,
        ],
      },
    } as TStartupConfig;
  });

  it('restores Work capabilities when config becomes available after mount', async () => {
    const conversationId = 'existing-work-conversation';
    const storageKey = `${LocalStorageKeys.LAST_CODE_TOGGLE_}${conversationId}`;
    const startupConfig = mockStartupConfig;
    mockStartupConfig = undefined;
    localStorage.setItem(storageKey, JSON.stringify(false));
    localStorage.setItem(`${storageKey}_TIMESTAMP`, Date.now().toString());

    const renderProvider = () => (
      <RecoilRoot>
        <BadgeRowProvider
          conversationId={conversationId}
          specName="tbs-nova-sol"
          interactionMode={InteractionMode.work}
        >
          <AgentState conversationId={conversationId} />
        </BadgeRowProvider>
      </RecoilRoot>
    );
    const { rerender } = render(renderProvider());

    mockStartupConfig = startupConfig;
    rerender(renderProvider());

    await waitFor(() => {
      const agent = JSON.parse(
        screen.getByTestId('agent-state').textContent ?? 'null',
      ) as TEphemeralAgent | null;
      expect(agent?.execute_code).toBe(true);
      expect(agent?.artifacts).toBe('default');
    });
  });

  it('preserves only classified M365 when enforcing Protected B capabilities', async () => {
    const conversationId = 'protected-b-conversation';

    render(
      <RecoilRoot
        initializeState={({ set }) =>
          set(ephemeralAgentByConvoId(conversationId), {
            mcp: ['classified-m365', 'unsafe-server'],
            web_search: true,
          })
        }
      >
        <BadgeRowProvider conversationId={conversationId} isProtectedB={true}>
          <AgentState conversationId={conversationId} />
        </BadgeRowProvider>
      </RecoilRoot>,
    );

    await waitFor(() => {
      const agent = JSON.parse(
        screen.getByTestId('agent-state').textContent ?? 'null',
      ) as TEphemeralAgent | null;
      expect(agent?.mcp).toEqual(['classified-m365']);
      expect(agent?.web_search).toBe(false);
    });
  });

  it('does not create an empty MCP selection while initializing a Protected B chat', async () => {
    const conversationId = 'protected-b-restored-conversation';

    render(
      <RecoilRoot>
        <BadgeRowProvider conversationId={conversationId} isProtectedB={true}>
          <AgentState conversationId={conversationId} />
        </BadgeRowProvider>
      </RecoilRoot>,
    );

    await waitFor(() => {
      const agent = JSON.parse(
        screen.getByTestId('agent-state').textContent ?? 'null',
      ) as TEphemeralAgent | null;
      expect(agent?.web_search).toBe(false);
      expect(agent?.mcp).toBeUndefined();
    });
  });

  it('selects and initializes classified M365 by default in a Protected B chat', async () => {
    const conversationId = 'protected-b-m365-conversation';
    mockMCPServerManager = {
      ...mockMCPServerManager,
      selectableServers: [{ serverName: 'classified-m365' }],
      connectionStatus: {
        'classified-m365': { connectionState: 'disconnected' },
      },
    };

    render(
      <RecoilRoot>
        <BadgeRowProvider conversationId={conversationId} isProtectedB={true}>
          <AgentState conversationId={conversationId} />
        </BadgeRowProvider>
      </RecoilRoot>,
    );

    await waitFor(() => {
      expect(mockSetMCPValues).toHaveBeenCalledWith(['classified-m365']);
      expect(mockInitializeServer).toHaveBeenCalledWith('classified-m365', false);
    });
  });

  it('selects and initializes classified M365 by default in an Unclassified chat', async () => {
    const conversationId = 'unclassified-m365-conversation';
    mockMCPServerManager = {
      ...mockMCPServerManager,
      selectableServers: [{ serverName: 'classified-m365' }],
      connectionStatus: {
        'classified-m365': { connectionState: 'disconnected' },
      },
    };

    render(
      <RecoilRoot>
        <BadgeRowProvider conversationId={conversationId}>
          <AgentState conversationId={conversationId} />
        </BadgeRowProvider>
      </RecoilRoot>,
    );

    await waitFor(() => {
      expect(mockSetMCPValues).toHaveBeenCalledWith(['classified-m365']);
      expect(mockInitializeServer).toHaveBeenCalledWith('classified-m365', false);
    });
  });

  it('preserves other selected MCP servers when enabling classified M365 in Unclassified', async () => {
    const conversationId = 'unclassified-m365-with-other-tools';
    mockMCPServerManager = {
      ...mockMCPServerManager,
      selectableServers: [{ serverName: 'classified-m365' }, { serverName: 'other-server' }],
      mcpValues: ['other-server'],
      connectionStatus: {
        'classified-m365': { connectionState: 'disconnected' },
      },
    };

    render(
      <RecoilRoot>
        <BadgeRowProvider conversationId={conversationId}>
          <AgentState conversationId={conversationId} />
        </BadgeRowProvider>
      </RecoilRoot>,
    );

    await waitFor(() => {
      expect(mockSetMCPValues).toHaveBeenCalledWith(['other-server', 'classified-m365']);
    });
  });

  it('does not reselect classified M365 after an Unclassified user deselects it', async () => {
    const conversationId = 'unclassified-m365-deselected';
    mockMCPServerManager = {
      ...mockMCPServerManager,
      selectableServers: [{ serverName: 'classified-m365' }],
      connectionStatus: {
        'classified-m365': { connectionState: 'connected' },
      },
    };
    const provider = () => (
      <RecoilRoot>
        <BadgeRowProvider conversationId={conversationId}>
          <AgentState conversationId={conversationId} />
        </BadgeRowProvider>
      </RecoilRoot>
    );
    const { rerender } = render(provider());

    await waitFor(() => {
      expect(mockSetMCPValues).toHaveBeenCalledWith(['classified-m365']);
    });

    mockSetMCPValues.mockClear();
    mockMCPServerManager = { ...mockMCPServerManager, mcpValues: [] };
    rerender(provider());

    expect(mockSetMCPValues).not.toHaveBeenCalled();
  });
});
