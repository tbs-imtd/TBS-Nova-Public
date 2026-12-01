import React from 'react';
import { render, screen } from '@testing-library/react';
import { useForm, FormProvider } from 'react-hook-form';
import { EModelEndpoint, EToolResources, mergeFileConfig } from 'librechat-data-provider';
import type { TEndpointsConfig } from 'librechat-data-provider';
import type { AgentForm } from '~/common';
import FileContext from '../FileContext';
import FileSearch from '../FileSearch';
import CodeFiles from '../Code/Files';

const mockEndpointsConfig: TEndpointsConfig = {
  [EModelEndpoint.agents]: { userProvide: false, order: 1 },
  Moonshot: { type: EModelEndpoint.custom, userProvide: false, order: 9999 },
};

let mockFileConfig = mergeFileConfig({ endpoints: { default: { fileLimit: 10 } } });

jest.mock('~/data-provider', () => ({
  useGetEndpointsQuery: () => ({ data: mockEndpointsConfig }),
  useGetFileConfig: ({ select }: { select?: (d: unknown) => unknown }) => ({
    data: select != null ? select(mockFileConfig) : mockFileConfig,
  }),
  useGetStartupConfig: () => ({
    data: {
      sharePointFilePickerEnabled: false,
      classificationPolicies: {
        protected_b: {
          enabled: true,
          allowedModels: {},
          allowedTools: ['file_search'],
          allowActions: false,
          defaultAgentId: 'agent_NOVA_PROTECTED_B_v1_2026',
        },
        unclassified: {
          enabled: true,
          allowedModels: {},
          allowedTools: ['file_search'],
          allowActions: false,
          defaultAgentId: null,
        },
      },
    },
  }),
}));

jest.mock('~/hooks', () => ({
  useAgentFileConfig: jest.requireActual('~/hooks/Agents/useAgentFileConfig').default,
  useLocalize: () => (key: string) => key,
  useLazyEffect: () => {},
}));

const mockUseFileHandlingNoChatContext = jest.fn().mockReturnValue({
  abortUpload: jest.fn(),
  handleFileChange: jest.fn(),
});

jest.mock('~/hooks/Files/useFileHandling', () => ({
  useFileHandlingNoChatContext: (...args: unknown[]) => mockUseFileHandlingNoChatContext(...args),
}));

const mockUseSharePointFileHandlingNoChatContext = jest.fn().mockReturnValue({
  handleSharePointFiles: jest.fn(),
  isProcessing: false,
  downloadProgress: 0,
});

jest.mock('~/hooks/Files/useSharePointFileHandling', () => ({
  useSharePointFileHandlingNoChatContext: (...args: unknown[]) =>
    mockUseSharePointFileHandlingNoChatContext(...args),
}));

jest.mock('~/components/SharePoint', () => ({
  SharePointPickerDialog: () => null,
}));

jest.mock('~/components/Chat/Input/Files/FileRow', () => () => null);

jest.mock('@ariakit/react', () => ({
  MenuButton: jest
    .requireActual<typeof import('react')>('react')
    .forwardRef(function MockMenuButton(
      { children, ...props }: { children: React.ReactNode },
      ref: React.Ref<HTMLButtonElement>,
    ) {
      return (
        <button ref={ref} {...props}>
          {children}
        </button>
      );
    }),
}));

jest.mock('@librechat/client', () => ({
  HoverCard: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  DropdownPopup: () => null,
  AttachmentIcon: () => <span />,
  CircleHelpIcon: () => <span />,
  SharePointIcon: () => <span />,
  HoverCardPortal: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  HoverCardContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  HoverCardTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));

function Wrapper({ provider, children }: { provider?: string; children: React.ReactNode }) {
  const methods = useForm<AgentForm>({
    defaultValues: { provider: provider as AgentForm['provider'] },
  });
  return <FormProvider {...methods}>{children}</FormProvider>;
}

type FilePanel = React.ComponentType<{ agent_id: string }>;

/** The three agent file panels share one provider-aware file-config contract. */
const panels: Array<[name: string, Panel: FilePanel, labelKey: string]> = [
  ['Code/Files', CodeFiles, 'com_agents_run_code_files'],
  ['FileSearch', FileSearch, 'com_assistants_file_search'],
  ['FileContext', FileContext, 'com_agents_file_context_label'],
];

/** SharePoint picks must land in the same resource as local uploads from the same panel. */
const sharePointPanels: Array<[name: string, Panel: FilePanel, toolResource: EToolResources]> = [
  ['FileSearch', FileSearch, EToolResources.file_search],
  ['FileContext', FileContext, EToolResources.context],
];

describe.each(sharePointPanels)('%s SharePoint uploads', (_name, Panel, toolResource) => {
  it(`register files under ${toolResource}`, () => {
    render(
      <Wrapper>
        <Panel agent_id="agent-1" />
      </Wrapper>,
    );
    const [sharePointParams] = mockUseSharePointFileHandlingNoChatContext.mock.calls.at(-1) ?? [];
    const [uploadParams] = mockUseFileHandlingNoChatContext.mock.calls.at(-1) ?? [];
    expect(sharePointParams.additionalMetadata).toEqual({
      agent_id: 'agent-1',
      tool_resource: toolResource,
    });
    expect(uploadParams.additionalMetadata.tool_resource).toBe(toolResource);
  });
});

describe.each(panels)('%s', (_name, Panel, labelKey) => {
  const renderPanel = (provider?: string) =>
    render(
      <Wrapper provider={provider}>
        <Panel agent_id="agent-1" />
      </Wrapper>,
    );

  beforeEach(() => {
    mockFileConfig = mergeFileConfig({ endpoints: { default: { fileLimit: 10 } } });
    mockUseFileHandlingNoChatContext.mockClear();
    mockUseSharePointFileHandlingNoChatContext.mockClear();
  });

  it('renders upload UI when file uploads are not disabled', () => {
    renderPanel('Moonshot');
    expect(screen.getByText(labelKey)).toBeInTheDocument();
  });

  it('returns null when file config is disabled for provider', () => {
    mockFileConfig = mergeFileConfig({
      endpoints: { Moonshot: { disabled: true }, default: { fileLimit: 10 } },
    });
    const { container } = renderPanel('Moonshot');
    expect(container.innerHTML).toBe('');
  });

  it('returns null when agents endpoint config is disabled and no provider config', () => {
    mockFileConfig = mergeFileConfig({
      endpoints: { [EModelEndpoint.agents]: { disabled: true }, default: { fileLimit: 10 } },
    });
    const { container } = renderPanel();
    expect(container.innerHTML).toBe('');
  });

  it('passes provider as endpointOverride and resolved type as endpointTypeOverride', () => {
    renderPanel('Moonshot');
    const params = mockUseFileHandlingNoChatContext.mock.calls[0][0];
    expect(params.endpointOverride).toBe('Moonshot');
    expect(params.endpointTypeOverride).toBe(EModelEndpoint.custom);
  });

  it('falls back to agents for endpointOverride when no provider', () => {
    renderPanel();
    const params = mockUseFileHandlingNoChatContext.mock.calls[0][0];
    expect(params.endpointOverride).toBe(EModelEndpoint.agents);
    expect(params.endpointTypeOverride).toBe(EModelEndpoint.agents);
  });

  it('falls back to agents for endpointOverride when provider is empty string', () => {
    renderPanel('');
    const params = mockUseFileHandlingNoChatContext.mock.calls[0][0];
    expect(params.endpointOverride).toBe(EModelEndpoint.agents);
  });

  it('renders when provider has no specific config and agents config is enabled', () => {
    mockFileConfig = mergeFileConfig({
      endpoints: {
        [EModelEndpoint.agents]: { fileLimit: 20 },
        default: { fileLimit: 10 },
      },
    });
    renderPanel('Moonshot');
    expect(screen.getByText(labelKey)).toBeInTheDocument();
  });
});
