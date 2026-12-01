import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import Header from '../Header';
import { AGENT_IDS } from '~/constants/agents';

const mockSetConversation = jest.fn();
const mockModeToggle = jest.fn();
const mockResolveNewChatDefault = jest.fn();
const mockApplyModelSpecEffects = jest.fn();
const mockNewConversation = jest.fn();
const mockClearMessagesCache = jest.fn();
const mockInvalidateQueries = jest.fn();
const mockQueryClient = {
  invalidateQueries: mockInvalidateQueries,
};
const mockDefaultAgentId = AGENT_IDS.DEFAULT;
const mockProtectedBDefaultAgentId = AGENT_IDS.PROTECTED_B_DEFAULT;
let mockProtectedBEnabled = true;
let mockCabinetConfidenceCaveatEnabled: boolean | string | undefined;
let mockIsSmallScreen = false;
let mockIsSubmitting = false;
let mockStartupInterface: {
  modelSelect?: boolean;
  presets?: boolean;
  privacyPolicy?: { externalUrl: string };
} = { modelSelect: true, presets: true };

type MockConversation = {
  conversationId: string;
  endpoint: string;
  agent_id: string;
  classificationMode: 'unclassified' | 'protected_b';
  classification: 'unclassified' | 'protected_b';
  dataClassification: 'unclassified' | 'protected_b';
  interactionMode?: 'chat' | 'work';
  messages?: Array<{ messageId: string }>;
  tags?: string[];
};

let mockConversation: MockConversation = {
  conversationId: 'new',
  endpoint: 'agents',
  agent_id: mockDefaultAgentId,
  classificationMode: 'unclassified',
  classification: 'unclassified',
  dataClassification: 'unclassified',
};

let mockFiles = new Map<
  string,
  { attached?: boolean; chatClassification?: 'unclassified' | 'protected_b' }
>();

jest.mock('../Menus', () => ({
  PresetsMenu: () => <div data-testid="presets-menu" />,
  HeaderNewChat: () => <div data-testid="new-chat" />,
  OpenSidebar: () => <div data-testid="open-sidebar" />,
}));

jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual('@tanstack/react-query'),
  useQueryClient: () => mockQueryClient,
}));

jest.mock('~/utils', () => ({
  ...jest.requireActual('~/utils'),
  clearMessagesCache: (...args: unknown[]) => mockClearMessagesCache(...args),
}));

jest.mock('../ExportAndShareMenu', () => () => <div data-testid="share-menu" />);
jest.mock('../Menus/BookmarkMenu', () => () => {
  if (mockConversation.conversationId === 'new') {
    return null;
  }
  return <div data-testid="bookmark-menu" />;
});
jest.mock('../TemporaryChat', () => ({ TemporaryChat: () => <div data-testid="temp-chat" /> }));
jest.mock('../AddMultiConvo', () => () => <div data-testid="multi-convo" />);
jest.mock('../Menus/Endpoints/ModelSelector', () => () => <div data-testid="model-selector" />);
jest.mock('../Menus/ModeToggle', () => ({
  __esModule: true,
  default: (props: {
    value: 'unclassified' | 'protected_b';
    onChange: (value: 'unclassified' | 'protected_b') => void;
    disabled?: boolean;
    disableUnclassifiedOption?: boolean;
    disableProtectedBOption?: boolean;
    showProtectedBCaveats?: boolean;
  }) => {
    mockModeToggle(props);
    return (
      <div>
        <button
          type="button"
          aria-label="select-unclassified"
          data-testid="select-unclassified"
          onClick={() => props.onChange('unclassified')}
        />
        <button
          type="button"
          aria-label="select-protected-b"
          data-testid="select-protected-b"
          onClick={() => props.onChange('protected_b')}
        />
      </div>
    );
  },
}));
jest.mock('~/components/Notifications', () => ({
  NotificationsBell: () => <div data-testid="notifications-bell" />,
}));

jest.mock('react-router-dom', () => ({
  Link: ({ to, children, ...props }: React.ComponentProps<'a'> & { to: string }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
  useOutletContext: () => ({ navVisible: false, setNavVisible: jest.fn() }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useLogoPaths: () => ({ logoNavy: '/logo.svg', logoWhite: '/logo-dark.svg' }),
  useHasAccess: () => true,
  useNewConvo: () => ({ newConversation: mockNewConversation }),
  useInteractionModeSelection:
    ({ setConversation }: { setConversation: typeof mockSetConversation }) =>
    (interactionMode: 'chat' | 'work') =>
      setConversation((current: MockConversation) => ({ ...current, interactionMode })),
}));

jest.mock('~/hooks/Conversations/useResolvedNewChatDefault', () => ({
  __esModule: true,
  default: () => ({
    resolveNewChatDefault: mockResolveNewChatDefault,
  }),
}));

jest.mock('~/hooks/Agents', () => ({
  useApplyModelSpecEffects: () => mockApplyModelSpecEffects,
}));

jest.mock('~/data-provider', () => ({
  useGetAgentByIdQuery: () => ({
    data: undefined,
    isLoading: false,
  }),
  useGetStartupConfig: () => ({
    data: {
      interface: mockStartupInterface,
      protectedB: {
        enabled: mockProtectedBEnabled,
        defaultAgentId: mockProtectedBDefaultAgentId,
        ...(mockCabinetConfidenceCaveatEnabled === undefined
          ? {}
          : { cabinetConfidenceCaveatEnabled: mockCabinetConfidenceCaveatEnabled }),
      },
      classificationPolicies: {
        protected_b: {
          enabled: mockProtectedBEnabled,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: mockProtectedBDefaultAgentId,
        },
        unclassified: {
          enabled: true,
          allowedModels: {},
          allowedTools: [],
          allowActions: false,
          defaultAgentId: null,
        },
      },
    },
  }),
}));

jest.mock('~/Providers', () => ({
  useChatContext: () => ({
    conversation: mockConversation,
    files: mockFiles,
    index: 0,
    isSubmitting: mockIsSubmitting,
    setConversation: mockSetConversation,
  }),
}));

jest.mock('~/Providers/AnnouncerContext', () => ({
  useLiveAnnouncer: () => ({ announcePolite: jest.fn() }),
}));

jest.mock('@librechat/client', () => ({
  useMediaQuery: () => mockIsSmallScreen,
  TooltipAnchor: ({ render }: { render: React.ReactNode }) => <>{render}</>,
}));

describe('Header classification controls', () => {
  beforeEach(() => {
    mockSetConversation.mockClear();
    mockModeToggle.mockClear();
    mockResolveNewChatDefault.mockReset();
    mockResolveNewChatDefault.mockReturnValue({ status: 'none' });
    mockApplyModelSpecEffects.mockReset();
    mockNewConversation.mockReset();
    mockClearMessagesCache.mockReset();
    mockInvalidateQueries.mockReset();
    mockProtectedBEnabled = true;
    mockCabinetConfidenceCaveatEnabled = undefined;
    mockIsSmallScreen = false;
    mockIsSubmitting = false;
    mockStartupInterface = { modelSelect: true, presets: true };
    mockConversation = {
      conversationId: 'new',
      endpoint: 'agents',
      agent_id: mockDefaultAgentId,
      classificationMode: 'unclassified',
      classification: 'unclassified',
      dataClassification: 'unclassified',
    };
    mockFiles = new Map();
  });

  it('renders classification and Chat or Work controls without legacy header controls', () => {
    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    expect(screen.getByRole('group', { name: 'com_ui_interaction_mode' })).toBeInTheDocument();
    expect(document.querySelector('[data-header-controls]')).toHaveClass(
      'grid-cols-[auto_minmax(0,1fr)_auto]',
    );
    expect(document.querySelector('[data-header-controls]')).toHaveAttribute(
      'data-tour-anchor',
      'mode-controls',
    );
    expect(screen.getByText('com_ui_preview')).toBeInTheDocument();
    expect(screen.queryByTestId('model-selector')).not.toBeInTheDocument();
    expect(screen.queryByTestId('presets-menu')).not.toBeInTheDocument();
    expect(screen.queryByTestId('bookmark-menu')).not.toBeInTheDocument();
    expect(screen.queryByTestId('share-menu')).not.toBeInTheDocument();
    expect(mockModeToggle.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({
        value: 'unclassified',
        disabled: false,
      }),
    );
  });

  it('renders the help button before notifications', () => {
    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    const helpButton = screen.getByTestId('help-button');
    const notifications = screen.getByTestId('notifications-bell');

    expect(helpButton.compareDocumentPosition(notifications)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(helpButton).toHaveAttribute('aria-haspopup', 'menu');
    expect(helpButton).toHaveAttribute('aria-expanded', 'false');
    expect(helpButton).toHaveAttribute('data-tour-anchor', 'help');
  });

  it('switches a new conversation into Work mode', () => {
    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_work' }));

    const updateConversation = mockSetConversation.mock.calls.at(-1)?.[0] as (
      conversation: MockConversation,
    ) => MockConversation;
    expect(updateConversation(mockConversation)).toEqual(
      expect.objectContaining({ interactionMode: 'work' }),
    );
  });

  it('keeps Chat or Work mode available after the conversation starts', () => {
    mockConversation = {
      ...mockConversation,
      conversationId: 'convo_123',
      interactionMode: 'work',
      messages: [{ messageId: '1' }],
    };

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    expect(screen.getByRole('button', { name: 'com_ui_chat' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'com_ui_work' })).toBeEnabled();
  });

  it('shows the category control after the conversation starts', () => {
    mockConversation = {
      ...mockConversation,
      conversationId: 'convo_123',
      tags: ['Research'],
      messages: [{ messageId: '1' }],
    };

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    expect(screen.getByTestId('bookmark-menu')).toBeInTheDocument();
  });

  it('keeps Chat or Work mode available while a completed message is being saved', () => {
    mockConversation = {
      ...mockConversation,
      messages: [{ messageId: 'message-1' }],
    };

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    expect(screen.getByRole('button', { name: 'com_ui_chat' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'com_ui_work' })).toBeEnabled();
  });

  it('locks Chat or Work mode while the first message is being submitted', () => {
    mockIsSubmitting = true;

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    expect(screen.getByRole('button', { name: 'com_ui_chat' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'com_ui_work' })).toBeDisabled();
  });

  it('locks Chat or Work mode while an attachment is pending in the composer', () => {
    mockFiles = new Map([['pending-file', { attached: false }]]);

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    expect(screen.getByRole('button', { name: 'com_ui_chat' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'com_ui_work' })).toBeDisabled();
    expect(screen.getByRole('group', { name: 'com_ui_interaction_mode' })).toHaveAttribute(
      'title',
      'com_ui_interaction_mode_files_pending',
    );
  });

  it('uses Protected B styling for the active Chat or Work mode', () => {
    mockConversation = {
      ...mockConversation,
      agent_id: mockProtectedBDefaultAgentId,
      classificationMode: 'protected_b',
      classification: 'protected_b',
      dataClassification: 'protected_b',
    };

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    expect(screen.getByRole('button', { name: 'com_ui_chat' })).toHaveClass('bg-[#8f0f14]');
    expect(screen.getByRole('button', { name: 'com_ui_work' })).not.toHaveClass('bg-[#8f0f14]');
  });

  it('keeps primary controls visible when the startup interface payload is partial', () => {
    mockStartupInterface = {
      privacyPolicy: { externalUrl: 'https://example.com/privacy' },
    };

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    expect(screen.getByRole('group', { name: 'com_ui_interaction_mode' })).toBeInTheDocument();
    expect(mockModeToggle).toHaveBeenCalled();
  });

  it('preserves an explicit model selector disable', () => {
    mockStartupInterface = { modelSelect: false, presets: true };

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    expect(mockModeToggle).not.toHaveBeenCalled();
  });

  it('keeps the collapsed-sidebar logo out of the chat header', () => {
    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    expect(screen.queryByTestId('header-logo-new-chat-button')).not.toBeInTheDocument();
  });

  it('switches a mutable draft to the Protected B default agent', () => {
    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    fireEvent.click(screen.getByTestId('select-protected-b'));

    expect(mockSetConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: 'agents',
        agent_id: mockProtectedBDefaultAgentId,
        model: '',
        classificationMode: 'protected_b',
      }),
    );
  });

  it('restores the saved picker default when switching back to unclassified', () => {
    mockConversation = {
      ...mockConversation,
      classificationMode: 'protected_b',
      classification: 'protected_b',
      dataClassification: 'protected_b',
      agent_id: mockProtectedBDefaultAgentId,
    };
    mockResolveNewChatDefault.mockReturnValue({
      status: 'valid',
      preset: {
        endpoint: 'openAI',
        model: 'gpt-5',
      },
    });

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    fireEvent.click(screen.getByTestId('select-unclassified'));

    expect(mockResolveNewChatDefault).toHaveBeenCalledTimes(1);
    expect(mockSetConversation).toHaveBeenCalledWith(
      expect.objectContaining({
        endpoint: 'openAI',
        agent_id: '',
        model: 'gpt-5',
        assistant_id: '',
        spec: null,
        classificationMode: 'unclassified',
        classification: 'unclassified',
        dataClassification: 'unclassified',
      }),
    );
  });

  it('ignores clicks that re-select the active classification', () => {
    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    fireEvent.click(screen.getByTestId('select-unclassified'));

    expect(mockSetConversation).not.toHaveBeenCalled();
  });

  it('keeps Protected B available for existing unclassified conversations', () => {
    mockConversation = {
      ...mockConversation,
      conversationId: 'convo_123',
      messages: [{ messageId: '1' }],
    };

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    expect(mockModeToggle.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({
        disabled: false,
        disableUnclassifiedOption: false,
      }),
    );
  });

  it('locks classification switching for existing Protected B conversations', () => {
    mockConversation = {
      ...mockConversation,
      conversationId: 'convo_123',
      classificationMode: 'protected_b',
      classification: 'protected_b',
      dataClassification: 'protected_b',
      messages: [{ messageId: '1' }],
    };

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    expect(mockModeToggle.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({
        disabled: true,
        disableUnclassifiedOption: true,
      }),
    );
  });

  it.each([
    ['enabled', true, true],
    ['disabled', false, false],
    ['missing', undefined, false],
    ['not a boolean', 'true', false],
  ] as const)(
    'shows the Protected B caveats tab only when the admin setting is on (%s)',
    (_label, storedValue, expected) => {
      mockCabinetConfidenceCaveatEnabled = storedValue;

      render(
        <RecoilRoot>
          <Header />
        </RecoilRoot>,
      );

      expect(mockModeToggle.mock.calls.at(-1)?.[0]).toEqual(
        expect.objectContaining({ showProtectedBCaveats: expected }),
      );
      const header = document.querySelector('header');
      expect(header?.classList.contains('pb-6')).toBe(expected);
      expect(header?.classList.contains('pb-2')).toBe(!expected);
    },
  );

  it('keeps the toggle visible and disables Protected B when the admin turns it off', () => {
    mockProtectedBEnabled = false;

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    expect(mockModeToggle.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({
        value: 'unclassified',
        disableProtectedBOption: true,
      }),
    );
  });

  it('keeps mobile utility controls reachable alongside the mode control', () => {
    mockIsSmallScreen = true;

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    const languageToggle = screen.getByRole('button', {
      name: 'com_nav_language: com_nav_lang_french',
    });

    expect(screen.getByRole('group', { name: 'com_ui_interaction_mode' })).toBeInTheDocument();
    expect(languageToggle).toBeInTheDocument();
  });
});
