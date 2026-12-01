import { useMemo } from 'react';
import { Permissions, PermissionTypes } from 'librechat-data-provider';
import { useMCPServersQuery } from '~/data-provider';
import { useHasAccess } from '~/hooks/Roles';

export function useMCPIconMap(): Map<string, string> {
  const canUseMcp = useHasAccess({
    permissionType: PermissionTypes.MCP_SERVERS,
    permission: Permissions.USE,
  });
  const { data: servers } = useMCPServersQuery({ enabled: canUseMcp });

  return useMemo(() => {
    const map = new Map<string, string>();
    if (!servers) {
      return map;
    }
    for (const [serverName, config] of Object.entries(servers)) {
      if (config.iconPath) {
        map.set(serverName, config.iconPath);
      }
    }
    return map;
  }, [servers]);
}
