import { renderHook } from '@testing-library/react';
import { Permissions, PermissionTypes } from 'librechat-data-provider';

const mockUseHasAccess = jest.fn();
const mockUseMCPServersQuery = jest.fn();

jest.mock('~/hooks/Roles', () => ({
  useHasAccess: (args: unknown) => mockUseHasAccess(args),
}));

jest.mock('~/data-provider', () => ({
  useMCPServersQuery: (config: unknown) => mockUseMCPServersQuery(config),
}));

import { useMCPIconMap } from '../useMCPIconMap';

describe('useMCPIconMap — MCP permission gating', () => {
  beforeEach(() => {
    mockUseHasAccess.mockReset();
    mockUseMCPServersQuery.mockReset();
    mockUseMCPServersQuery.mockReturnValue({ data: undefined });
  });

  it('checks the MCP_SERVERS.USE permission via useHasAccess', () => {
    mockUseHasAccess.mockReturnValue(false);

    renderHook(() => useMCPIconMap());

    expect(mockUseHasAccess).toHaveBeenCalledWith({
      permissionType: PermissionTypes.MCP_SERVERS,
      permission: Permissions.USE,
    });
  });

  it('suppresses the servers query when user lacks MCP_SERVERS.USE', () => {
    mockUseHasAccess.mockReturnValue(false);

    const { result } = renderHook(() => useMCPIconMap());

    expect(mockUseMCPServersQuery).toHaveBeenCalledWith({ enabled: false });
    expect(result.current.size).toBe(0);
  });

  it('enables the servers query and maps iconPath when permission is granted', () => {
    mockUseHasAccess.mockReturnValue(true);
    mockUseMCPServersQuery.mockReturnValue({
      data: {
        'alpha-server': { iconPath: '/icons/alpha.png' },
        'beta-server': {},
      },
    });

    const { result } = renderHook(() => useMCPIconMap());

    expect(mockUseMCPServersQuery).toHaveBeenCalledWith({ enabled: true });
    expect(result.current.get('alpha-server')).toBe('/icons/alpha.png');
    expect(result.current.has('beta-server')).toBe(false);
  });
});
