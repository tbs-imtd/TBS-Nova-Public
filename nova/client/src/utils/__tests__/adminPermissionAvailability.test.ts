import { describe, expect, it } from '@jest/globals';
import { PermissionTypes, Permissions } from 'librechat-data-provider';
import { isAdminPermissionConfigEnabled } from '../adminPermissionAvailability';

describe('isAdminPermissionConfigEnabled', () => {
  it('respects prompt capability flags from interface config', () => {
    const interfaceConfig = {
      prompts: {
        use: true,
        create: false,
        share: false,
        public: false,
      },
    };

    expect(
      isAdminPermissionConfigEnabled(interfaceConfig, PermissionTypes.PROMPTS, Permissions.USE),
    ).toBe(true);
    expect(
      isAdminPermissionConfigEnabled(interfaceConfig, PermissionTypes.PROMPTS, Permissions.CREATE),
    ).toBe(false);
  });

  it('treats memories as unavailable when disabled in interface config', () => {
    const interfaceConfig = {
      memories: false,
    };

    expect(
      isAdminPermissionConfigEnabled(interfaceConfig, PermissionTypes.MEMORIES, Permissions.USE),
    ).toBe(false);
    expect(
      isAdminPermissionConfigEnabled(
        interfaceConfig,
        PermissionTypes.MEMORIES,
        Permissions.OPT_OUT,
      ),
    ).toBe(false);
  });

  it('respects people picker capability flags by permission', () => {
    const interfaceConfig = {
      peoplePicker: {
        users: false,
        groups: true,
        roles: false,
      },
    };

    expect(
      isAdminPermissionConfigEnabled(
        interfaceConfig,
        PermissionTypes.PEOPLE_PICKER,
        Permissions.VIEW_USERS,
      ),
    ).toBe(false);
    expect(
      isAdminPermissionConfigEnabled(
        interfaceConfig,
        PermissionTypes.PEOPLE_PICKER,
        Permissions.VIEW_GROUPS,
      ),
    ).toBe(true);
  });

  it('falls back to default config when interface config is missing', () => {
    expect(
      isAdminPermissionConfigEnabled(undefined, PermissionTypes.MARKETPLACE, Permissions.USE),
    ).toBe(false);
    expect(
      isAdminPermissionConfigEnabled(undefined, PermissionTypes.AGENTS, Permissions.CREATE),
    ).toBe(true);
  });
});
