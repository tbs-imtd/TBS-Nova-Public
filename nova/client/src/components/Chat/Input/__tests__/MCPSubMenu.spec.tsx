import React from 'react';
import * as Ariakit from '@ariakit/react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MCPSubMenu from '../MCPSubMenu';

const mockToggleServerSelection = jest.fn();

const defaultMcpServerManager = {
  mcpValues: [] as string[],
  placeholderText: 'MCP Servers',
  selectableServers: [
    { serverName: 'server-a', config: { title: 'Server A' } },
    { serverName: 'server-b', config: { title: 'Server B', description: 'Second server' } },
  ],
  connectionStatus: {},
  isInitializing: () => false,
  getConfigDialogProps: () => null,
  toggleServerSelection: mockToggleServerSelection,
  getServerStatusIconProps: () => null,
};

let mockMcpServerManager = { ...defaultMcpServerManager };

jest.mock('~/Providers', () => ({
  useBadgeRowContext: () => ({
    storageContextKey: undefined,
    mcpServerManager: mockMcpServerManager,
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useHasAccess: () => true,
}));

jest.mock('@librechat/client', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const R = require('react');
  return {
    MCPIcon: ({ className }: { className?: string }) => R.createElement('span', { className }),
    Spinner: ({ className }: { className?: string }) => R.createElement('span', { className }),
  };
});

jest.mock('~/components/MCP/MCPConfigDialog', () => ({
  __esModule: true,
  default: () => null,
}));

function ParentMenu({ children }: { children: React.ReactNode }) {
  return (
    <Ariakit.MenuProvider>
      {/* eslint-disable-next-line i18next/no-literal-string */}
      <Ariakit.MenuButton>Parent</Ariakit.MenuButton>
      <Ariakit.Menu open={true}>{children}</Ariakit.Menu>
    </Ariakit.MenuProvider>
  );
}

function renderSubMenu(allowedServerNames?: readonly string[]) {
  return render(
    <ParentMenu>
      <MCPSubMenu allowedServerNames={allowedServerNames} />
    </ParentMenu>,
  );
}

describe('MCPSubMenu', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockMcpServerManager = { ...defaultMcpServerManager };
  });

  it('renders nothing when selectableServers is empty', () => {
    mockMcpServerManager = { ...defaultMcpServerManager, selectableServers: [] };
    renderSubMenu();
    expect(screen.queryByRole('group', { name: /com_ui_mcp_servers/i })).not.toBeInTheDocument();
  });

  it('renders real server items as inline content', () => {
    renderSubMenu();
    const group = screen.getByRole('group', { name: /com_ui_mcp_servers/i });
    expect(within(group).getByRole('menuitemcheckbox', { name: /Server A/i })).toBeInTheDocument();
    expect(within(group).getByRole('menuitemcheckbox', { name: /Server B/i })).toBeInTheDocument();
  });

  it('renders only explicitly allowed servers', () => {
    renderSubMenu(['server-b']);
    const group = screen.getByRole('group', { name: /com_ui_mcp_servers/i });

    expect(within(group).queryByRole('menuitemcheckbox', { name: /Server A/i })).toBeNull();
    expect(within(group).getByRole('menuitemcheckbox', { name: /Server B/i })).toBeInTheDocument();
  });

  it('reports a selected classified request-scoped server as ready', () => {
    mockMcpServerManager = {
      ...defaultMcpServerManager,
      mcpValues: ['classified-m365'],
      selectableServers: [
        {
          serverName: 'classified-m365',
          config: { title: 'Classified M365', classificationContext: true },
        },
      ],
      connectionStatus: {
        'classified-m365': { connectionState: 'disconnected', requiresOAuth: false },
      },
    };

    renderSubMenu();

    expect(
      screen.getByRole('menuitemcheckbox', {
        name: 'Classified M365, com_nav_mcp_status_ready',
      }),
    ).toBeChecked();
  });

  it('keeps inline content mounted after toggling a server item', async () => {
    const user = userEvent.setup();
    renderSubMenu();

    await user.click(screen.getByRole('menuitemcheckbox', { name: /Server A/i }));

    expect(mockToggleServerSelection).toHaveBeenCalledWith('server-a');
    expect(screen.getByRole('group', { name: /com_ui_mcp_servers/i })).toBeVisible();
  });

  it('does not render a pin affordance', () => {
    renderSubMenu();
    expect(screen.queryByRole('button', { name: /com_ui_pin/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /com_ui_unpin/i })).not.toBeInTheDocument();
  });
});
