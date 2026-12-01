import MCPServerMenuItem from '~/components/MCP/MCPServerMenuItem';
import MCPConfigDialog from '~/components/MCP/MCPConfigDialog';
import { useBadgeRowContext } from '~/Providers';
import { useLocalize } from '~/hooks';

interface MCPSubMenuProps {
  allowedServerNames?: readonly string[];
}

export default function MCPSubMenu({ allowedServerNames }: MCPSubMenuProps) {
  const localize = useLocalize();
  const context = useBadgeRowContext();
  const { storageContextKey, mcpServerManager } = context ?? {};

  if (!mcpServerManager) {
    return null;
  }

  const {
    mcpValues,
    isInitializing,
    connectionStatus,
    selectableServers,
    getConfigDialogProps,
    toggleServerSelection,
    getServerStatusIconProps,
  } = mcpServerManager;

  const allowedServers = allowedServerNames
    ? selectableServers?.filter((server) => allowedServerNames.includes(server.serverName))
    : selectableServers;

  if (!allowedServers || allowedServers.length === 0) {
    return null;
  }

  const configDialogProps = getConfigDialogProps();

  return (
    <>
      <div
        role="group"
        aria-label={localize('com_ui_mcp_servers')}
        className="flex max-h-[320px] min-w-0 flex-col gap-1 overflow-y-auto"
      >
        {allowedServers.map((server) => (
          <MCPServerMenuItem
            key={server.serverName}
            server={server}
            isSelected={mcpValues?.includes(server.serverName) ?? false}
            connectionStatus={connectionStatus}
            isInitializing={isInitializing}
            statusIconProps={getServerStatusIconProps(server.serverName)}
            onToggle={toggleServerSelection}
          />
        ))}
      </div>
      {configDialogProps && (
        <MCPConfigDialog {...configDialogProps} storageContextKey={storageContextKey} />
      )}
    </>
  );
}
