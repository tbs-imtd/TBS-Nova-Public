import React from 'react';
import { RecoilRoot } from 'recoil';
import { EModelEndpoint } from 'librechat-data-provider';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { InteractionMode } from '~/common/interaction';
import AttachFileMenu from '../AttachFileMenu';

jest.mock('../../ComposerActions/useComposerActionItems', () => () => []);
jest.mock('../../useToolsMenuItems', () => ({
  __esModule: true,
  default: (options) => [
    {
      id: 'deep-research-menu-item',
      label: 'Analyse data & create files',
      description: 'Work with spreadsheets, documents, and structured data',
      ariaChecked: true,
      hideOnClick: false,
      onClick: () => options.onResearchSetupTourRequested?.('deep-research-setup'),
    },
  ],
}));

jest.mock('../../KnowledgeBases/KnowledgeBaseButton', () => ({
  __esModule: true,
  default: () => <button type="button" data-testid="knowledge-base-action" />,
  KnowledgeBaseMenuContent: () => <div data-testid="knowledge-base-menu-content" />,
}));

jest.mock('~/hooks', () => ({
  useAgentToolPermissions: jest.fn(),
  useAgentCapabilities: jest.fn(),
  useGetAgentsConfig: jest.fn(),
  useFileHandlingNoChatContext: jest.fn(),
  useInteractionModeSelection: jest.fn(),
  useLocalize: jest.fn(),
}));

jest.mock('~/hooks/Files/useSharePointFileHandling', () => ({
  useSharePointFileHandlingNoChatContext: jest.fn(),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: jest.fn(),
}));

jest.mock('~/components/SharePoint', () => ({
  SharePointPickerDialog: () => null,
}));

jest.mock('@librechat/client', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const R = require('react');
  return {
    FileUpload: R.forwardRef((props, ref) =>
      R.createElement(
        'div',
        null,
        props.children,
        R.createElement('input', {
          ref,
          multiple: true,
          type: 'file',
          'data-testid': 'file-input',
          onChange: props.handleFileChange,
        }),
      ),
    ),
    TooltipAnchor: (props) => props.render,
    DropdownPopup: (props) =>
      R.createElement(
        'div',
        {
          'data-testid': 'dropdown-root',
          'data-modal': String(props.modal),
          'data-portal': String(props.portal),
        },
        R.createElement('div', { onClick: () => props.setIsOpen(!props.isOpen) }, props.trigger),
        props.isOpen &&
          R.createElement(
            'div',
            { 'data-testid': 'dropdown-menu' },
            props.items.map((item, index) => {
              if (item.separate) {
                return R.createElement('hr', { key: index });
              }
              if (item.content) {
                return R.createElement(R.Fragment, { key: index }, item.content);
              }
              return R.createElement(
                'button',
                { key: index, disabled: item.disabled, onClick: item.onClick },
                R.createElement('span', null, item.label),
                item.description && R.createElement('span', null, item.description),
              );
            }),
          ),
      ),
    SharePointIcon: () => R.createElement('span'),
  };
});

jest.mock('@ariakit/react', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const R = require('react');
  return {
    MenuButton: (props) => R.createElement('button', props, props.children),
  };
});

const mockUseAgentToolPermissions = jest.requireMock('~/hooks').useAgentToolPermissions;
const mockUseAgentCapabilities = jest.requireMock('~/hooks').useAgentCapabilities;
const mockUseGetAgentsConfig = jest.requireMock('~/hooks').useGetAgentsConfig;
const mockUseFileHandlingNoChatContext = jest.requireMock('~/hooks').useFileHandlingNoChatContext;
const mockUseInteractionModeSelection = jest.requireMock('~/hooks').useInteractionModeSelection;
const mockUseLocalize = jest.requireMock('~/hooks').useLocalize;
const mockUseSharePointFileHandlingNoChatContext = jest.requireMock(
  '~/hooks/Files/useSharePointFileHandling',
).useSharePointFileHandlingNoChatContext;
const mockUseGetStartupConfig = jest.requireMock('~/data-provider').useGetStartupConfig;

const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const handleFileChange = jest.fn();
const selectInteractionMode = jest.fn();
let mockIsComposerMenuTourOpen = false;
let mockOfferTour = jest.fn(() => true);

jest.mock('~/components/Tour', () => ({
  useOnboardingTour: () => ({
    isComposerMenuTourOpen: mockIsComposerMenuTourOpen,
    offerTour: mockOfferTour,
  }),
}));

function setupMocks() {
  const translations: Record<string, string> = {
    com_files_upload_sharepoint: 'Add from SharePoint',
    com_ui_add_files_more: 'Add files and more',
    com_ui_add_files: 'Add files',
    com_ui_add_files_chat_description: 'Ask questions about documents and images',
    com_ui_add_files_work_description: 'Analyse documents, spreadsheets, and images',
    com_ui_attach_knowledge: 'Attach knowledge',
    com_ui_sharepoint_files_description: 'Choose files from your organization',
    com_ui_analyse_data_create_files: 'Analyse data & create files',
    com_ui_switch_to_work: 'Switch to Work',
    com_ui_switch_to_work_description: 'Use advanced tools for complex work',
  };
  mockUseLocalize.mockReturnValue((key: string) => translations[key] ?? key);
  mockUseAgentCapabilities.mockReturnValue({
    contextEnabled: false,
    fileSearchEnabled: true,
    codeEnabled: true,
  });
  mockUseAgentToolPermissions.mockReturnValue({
    fileSearchAllowedByAgent: true,
    codeAllowedByAgent: true,
  });
  mockUseGetAgentsConfig.mockReturnValue({ agentsConfig: {} });
  mockUseFileHandlingNoChatContext.mockReturnValue({ handleFileChange });
  mockUseInteractionModeSelection.mockReturnValue(selectInteractionMode);
  mockUseSharePointFileHandlingNoChatContext.mockReturnValue({
    handleSharePointFiles: jest.fn(),
    isProcessing: false,
    downloadProgress: 0,
  });
  mockUseGetStartupConfig.mockReturnValue({ data: { sharePointFilePickerEnabled: false } });
}

function createMenu(props: Partial<React.ComponentProps<typeof AttachFileMenu>> = {}) {
  return (
    <QueryClientProvider client={queryClient}>
      <RecoilRoot>
        <AttachFileMenu
          index={0}
          interactionMode={InteractionMode.chat}
          toolsMode="full"
          conversationId="test-convo"
          endpointType={EModelEndpoint.agents}
          files={new Map()}
          setFiles={() => undefined}
          setFilesLoading={() => undefined}
          conversation={null}
          setConversation={() => undefined}
          {...props}
        />
      </RecoilRoot>
    </QueryClientProvider>
  );
}

const renderMenu = (props: Partial<React.ComponentProps<typeof AttachFileMenu>> = {}) =>
  render(createMenu(props));

function openMenu() {
  fireEvent.click(screen.getByRole('button', { name: /add files and more/i }));
}

describe('AttachFileMenu', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    document
      .querySelectorAll('[data-tour-anchor="deep-research-scope"]')
      .forEach((node) => node.remove());
    mockIsComposerMenuTourOpen = false;
    mockOfferTour = jest.fn(() => true);
    setupMocks();
  });

  it('shows the real menu nonmodally while the tour forces it open', () => {
    mockIsComposerMenuTourOpen = true;
    renderMenu();

    expect(screen.getByTestId('dropdown-menu')).toBeInTheDocument();
    expect(screen.getByTestId('dropdown-root')).toHaveAttribute('data-modal', 'false');
    expect(screen.getByTestId('dropdown-root')).toHaveAttribute('data-portal', 'true');
    expect(
      screen.getByRole('button', { name: /add files and more/i }).querySelector('svg'),
    ).toHaveClass('rotate-45');
  });

  it('restores the closed menu after the tour stops forcing it open', () => {
    mockIsComposerMenuTourOpen = true;
    const { rerender } = renderMenu();

    mockIsComposerMenuTourOpen = false;
    rerender(createMenu());

    expect(screen.queryByTestId('dropdown-menu')).not.toBeInTheDocument();
  });

  it('offers a queued research setup tour only after the menu closes and its scope is visible', async () => {
    renderMenu();
    openMenu();

    fireEvent.click(screen.getByRole('button', { name: /analyse data & create files/i }));
    expect(mockOfferTour).not.toHaveBeenCalled();

    const scope = document.createElement('div');
    scope.dataset.tourAnchor = 'deep-research-scope';
    scope.getBoundingClientRect = () =>
      ({
        bottom: 120,
        height: 20,
        left: 20,
        right: 220,
        top: 100,
        width: 200,
        x: 20,
        y: 100,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(scope);

    openMenu();

    await waitFor(() => {
      expect(mockOfferTour).toHaveBeenCalledWith('deep-research-setup');
    });
  });

  it('retains a queued research offer until the coordinator accepts it', async () => {
    const rejectedOffer = jest.fn(() => false);
    mockOfferTour = rejectedOffer;
    const view = renderMenu();
    openMenu();
    fireEvent.click(screen.getByRole('button', { name: /analyse data & create files/i }));

    const scope = document.createElement('div');
    scope.dataset.tourAnchor = 'deep-research-scope';
    scope.getBoundingClientRect = () =>
      ({
        bottom: 120,
        height: 20,
        left: 20,
        right: 220,
        top: 100,
        width: 200,
        x: 20,
        y: 100,
        toJSON: () => ({}),
      }) as DOMRect;
    document.body.appendChild(scope);
    openMenu();

    await waitFor(() => expect(rejectedOffer).toHaveBeenCalledWith('deep-research-setup'));

    mockOfferTour = jest.fn(() => true);
    view.rerender(createMenu());

    await waitFor(() => expect(mockOfferTour).toHaveBeenCalledWith('deep-research-setup'));
  });

  it('preserves a menu the user had already opened across the forced tour state', () => {
    const { rerender } = renderMenu();
    openMenu();
    mockIsComposerMenuTourOpen = true;
    rerender(createMenu());

    openMenu();
    expect(screen.getByTestId('dropdown-menu')).toBeInTheDocument();

    mockIsComposerMenuTourOpen = false;
    rerender(createMenu());

    expect(screen.getByTestId('dropdown-menu')).toBeInTheDocument();
  });

  it('renders the attachment trigger and respects its disabled state', () => {
    const { rerender } = renderMenu();
    expect(screen.getByRole('button', { name: /add files and more/i })).toBeEnabled();

    rerender(
      <QueryClientProvider client={queryClient}>
        <RecoilRoot>
          <AttachFileMenu
            index={0}
            interactionMode={InteractionMode.chat}
            toolsMode="full"
            conversationId="test-convo"
            disabled={true}
            files={new Map()}
            setFiles={() => undefined}
            setFilesLoading={() => undefined}
            conversation={null}
            setConversation={() => undefined}
          />
        </RecoilRoot>
      </QueryClientProvider>,
    );

    expect(screen.getByRole('button', { name: /add files and more/i })).toBeDisabled();
  });

  it('shows one plain-language file action in Chat mode', () => {
    renderMenu();
    openMenu();

    expect(screen.getByText('Add files')).toBeInTheDocument();
    expect(screen.getByText('Ask questions about documents and images')).toBeInTheDocument();
    expect(screen.queryByText(/upload as text/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/file search/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/code environment/i)).not.toBeInTheDocument();
  });

  it('offers Work mode in an existing Chat and routes the selection through the mode hook', () => {
    renderMenu({
      conversation: {
        conversationId: 'test-convo',
        endpoint: EModelEndpoint.azureOpenAI,
        model: 'gpt-5.6-terra',
        interactionMode: InteractionMode.chat,
        messages: [{ messageId: 'message-1' }],
      },
    });
    openMenu();

    fireEvent.click(screen.getByRole('button', { name: /switch to work/i }));

    expect(selectInteractionMode).toHaveBeenCalledWith(InteractionMode.work);
  });

  it('does not offer a mode change while an attachment is pending', () => {
    renderMenu({
      files: new Map([['pending-file', { file_id: 'pending-file', size: 128, progress: 1 }]]),
    });
    openMenu();

    expect(screen.queryByRole('button', { name: /switch to work/i })).not.toBeInTheDocument();
  });

  it('shows Work-specific guidance and the ready analysis capability', () => {
    renderMenu({ interactionMode: InteractionMode.work });
    openMenu();

    expect(screen.getByText('Analyse documents, spreadsheets, and images')).toBeInTheDocument();
    expect(screen.getByText('Analyse data & create files')).toBeInTheDocument();
    expect(
      screen.getByText('Work with spreadsheets, documents, and structured data'),
    ).toBeInTheDocument();
  });

  it.each([
    ['chat', InteractionMode.chat],
    ['work', InteractionMode.work],
  ])('routes file input through the automatic %s policy', (_, interactionMode) => {
    renderMenu({ interactionMode });
    fireEvent.change(screen.getByTestId('file-input'));

    expect(handleFileChange).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        interactionMode,
        fileSearchAvailable: true,
        dataAnalysisAvailable: true,
      }),
    );
  });

  it('passes the same automatic policy to SharePoint downloads', () => {
    renderMenu({ interactionMode: InteractionMode.chat });

    expect(mockUseSharePointFileHandlingNoChatContext).toHaveBeenCalledWith(
      {
        routing: expect.objectContaining({
          interactionMode: InteractionMode.chat,
          fileSearchAvailable: true,
          dataAnalysisAvailable: true,
        }),
      },
      expect.any(Object),
    );
  });

  it('keeps the trigger clickable and shows capability items when uploads are disabled', () => {
    renderMenu({ uploadsDisabled: true });

    expect(screen.getByRole('button', { name: /add files and more/i })).toBeEnabled();

    openMenu();

    expect(screen.queryByText('Add files')).not.toBeInTheDocument();
    expect(screen.getByText('Analyse data & create files')).toBeInTheDocument();
  });

  it('omits the SharePoint source when uploads are disabled', () => {
    mockUseGetStartupConfig.mockReturnValue({ data: { sharePointFilePickerEnabled: true } });
    renderMenu({ uploadsDisabled: true });
    openMenu();

    expect(screen.queryByText('Add from SharePoint')).not.toBeInTheDocument();
    expect(screen.getByText('Analyse data & create files')).toBeInTheDocument();
  });

  it('shows SharePoint as another source while keeping the same plain-language menu', () => {
    mockUseGetStartupConfig.mockReturnValue({ data: { sharePointFilePickerEnabled: true } });
    renderMenu();
    openMenu();

    expect(screen.getByText('Add from SharePoint')).toBeInTheDocument();
    expect(screen.getByText('Choose files from your organization')).toBeInTheDocument();
  });
});
