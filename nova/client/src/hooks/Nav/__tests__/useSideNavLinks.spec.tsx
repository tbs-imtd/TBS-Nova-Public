import { readFileSync } from 'fs';
import { resolve } from 'path';
import { load } from 'js-yaml';
import { renderHook } from '@testing-library/react';
import { configSchema, EModelEndpoint } from 'librechat-data-provider';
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
  it.each(['dev', 'prd'])(
    'hides chat parameters using the %s deployment configuration',
    (environment) => {
      const template = readFileSync(
        resolve(
          __dirname,
          '../../../../../pipeline/librechat',
          environment,
          'librechat.yaml.template',
        ),
        'utf8',
      );
      const { interface: interfaceConfig } = configSchema
        .pick({ interface: true })
        .parse(load(template));
      const { result, rerender } = renderHook(
        ({ parameters }) =>
          useSideNavLinks({
            hidePanel: jest.fn(),
            keyProvided: true,
            endpoint: EModelEndpoint.openAI,
            endpointType: null,
            interfaceConfig: { ...interfaceConfig, parameters },
            endpointsConfig: { [EModelEndpoint.openAI]: { userProvide: false, order: 0 } },
          }),
        { initialProps: { parameters: true } },
      );
      expect(result.current.some((link) => link.id === 'parameters')).toBe(true);
      rerender({ parameters: interfaceConfig.parameters ?? false });
      expect(result.current.some((link) => link.id === 'parameters')).toBe(false);
    },
  );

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
