import { renderHook } from '@testing-library/react';
import useSideNavLinks from '../useSideNavLinks';

const mockBookmarkPermissionType = 'BOOKMARKS';

jest.mock('~/hooks', () => ({
  useHasAccess: ({ permissionType }: { permissionType: string }) =>
    permissionType === mockBookmarkPermissionType,
  useMCPServerManager: () => ({ availableMCPServers: [] }),
  useGetAgentsConfig: () => ({ agentsConfig: undefined }),
  useAgentCapabilities: () => ({ skillsEnabled: false }),
}));

jest.mock('~/components/Skills', () => ({
  SkillsAccordion: () => null,
}));

describe('useSideNavLinks', () => {
  it('does not expose a chat categories entry in the right-side panel links', () => {
    const { result } = renderHook(() =>
      useSideNavLinks({
        hidePanel: jest.fn(),
        keyProvided: false,
        endpoint: null,
        endpointType: null,
        interfaceConfig: {
          parameters: false,
          knowledgeBases: false,
        },
        endpointsConfig: {} as never,
      }),
    );

    expect(result.current.some((link) => link.id === 'categories')).toBe(false);
  });
});
