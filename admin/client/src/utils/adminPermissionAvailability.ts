import { getConfigDefaults, PermissionTypes, Permissions } from 'librechat-data-provider';
import type { TInterfaceConfig } from 'librechat-data-provider';

export type SupportedAdminPermissionType =
  | PermissionTypes.PROMPTS
  | PermissionTypes.AGENTS
  | PermissionTypes.MEMORIES
  | PermissionTypes.SKILLS
  | PermissionTypes.PEOPLE_PICKER
  | PermissionTypes.MARKETPLACE
  | PermissionTypes.MCP_SERVERS
  | PermissionTypes.REMOTE_AGENTS;

type ShareablePermissionConfig = {
  use?: boolean;
  create?: boolean;
  share?: boolean;
  public?: boolean;
};

type PeoplePickerPermissionConfig = {
  users?: boolean;
  groups?: boolean;
  roles?: boolean;
};

const defaultInterfaceConfig = getConfigDefaults().interface;

const resolveShareablePermission = (
  config: boolean | ShareablePermissionConfig | undefined,
  defaults: boolean | ShareablePermissionConfig | undefined,
  permission: Permissions,
): boolean => {
  if (typeof config === 'boolean') {
    return config;
  }

  if (typeof defaults === 'boolean') {
    return defaults;
  }

  switch (permission) {
    case Permissions.USE:
      return config?.use ?? defaults?.use ?? true;
    case Permissions.CREATE:
      return config?.create ?? defaults?.create ?? true;
    case Permissions.SHARE:
      return config?.share ?? defaults?.share ?? false;
    case Permissions.SHARE_PUBLIC:
      return config?.public ?? defaults?.public ?? false;
    default:
      return true;
  }
};

const resolvePeoplePickerPermission = (
  config: PeoplePickerPermissionConfig | undefined,
  defaults: PeoplePickerPermissionConfig | undefined,
  permission: Permissions,
): boolean => {
  switch (permission) {
    case Permissions.VIEW_USERS:
      return config?.users ?? defaults?.users ?? true;
    case Permissions.VIEW_GROUPS:
      return config?.groups ?? defaults?.groups ?? true;
    case Permissions.VIEW_ROLES:
      return config?.roles ?? defaults?.roles ?? true;
    default:
      return true;
  }
};

export const isAdminPermissionConfigEnabled = (
  interfaceConfig: Partial<TInterfaceConfig> | undefined,
  permissionType: SupportedAdminPermissionType,
  permission: Permissions,
): boolean => {
  const resolvedInterfaceConfig = interfaceConfig ?? defaultInterfaceConfig;

  switch (permissionType) {
    case PermissionTypes.PROMPTS:
      return resolveShareablePermission(
        resolvedInterfaceConfig.prompts,
        defaultInterfaceConfig.prompts,
        permission,
      );
    case PermissionTypes.AGENTS:
      return resolveShareablePermission(
        resolvedInterfaceConfig.agents,
        defaultInterfaceConfig.agents,
        permission,
      );
    case PermissionTypes.SKILLS:
      return resolveShareablePermission(
        resolvedInterfaceConfig.skills,
        defaultInterfaceConfig.skills,
        permission,
      );
    case PermissionTypes.MEMORIES:
      return resolvedInterfaceConfig.memories ?? defaultInterfaceConfig.memories ?? true;
    case PermissionTypes.PEOPLE_PICKER:
      return resolvePeoplePickerPermission(
        resolvedInterfaceConfig.peoplePicker,
        defaultInterfaceConfig.peoplePicker,
        permission,
      );
    case PermissionTypes.MARKETPLACE:
      return resolveShareablePermission(
        resolvedInterfaceConfig.marketplace,
        defaultInterfaceConfig.marketplace,
        permission,
      );
    case PermissionTypes.MCP_SERVERS:
      return resolveShareablePermission(
        resolvedInterfaceConfig.mcpServers,
        defaultInterfaceConfig.mcpServers,
        permission,
      );
    case PermissionTypes.REMOTE_AGENTS:
      return resolveShareablePermission(
        resolvedInterfaceConfig.remoteAgents,
        defaultInterfaceConfig.remoteAgents,
        permission,
      );
    default:
      return true;
  }
};
