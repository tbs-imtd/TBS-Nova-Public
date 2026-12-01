import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import Header from '../Header';
import { QueryKeys } from 'librechat-data-provider';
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
let mockIsSmallScreen = false;

type MockConversation = {
  conversationId: string;
  endpoint: string;
  agent_id: string;
  classificationMode: 'unclassified' | 'protected_b';
  classification: 'unclassified' | 'protected_b';
  dataClassification: 'unclassified' | 'protected_b';
  messages?: Array<{ messageId: string }>;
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
jest.mock('../Menus/BookmarkMenu', () => () => <div data-testid="bookmark-menu" />);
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
  useOutletContext: () => ({ navVisible: false, setNavVisible: jest.fn() }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useLogoPaths: () => ({ logoNavy: '/logo.svg', logoWhite: '/logo-dark.svg' }),
  useHasAccess: () => false,
  useNewConvo: () => ({ newConversation: mockNewConversation }),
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
      interface: { modelSelect: true, presets: true },
      protectedB: {
        enabled: mockProtectedBEnabled,
        defaultAgentId: mockProtectedBDefaultAgentId,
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
    setConversation: mockSetConversation,
  }),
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
    mockIsSmallScreen = false;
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

  it('renders the classification toggle, model selector, and presets for new chats', () => {
    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    expect(screen.getByTestId('model-selector')).toBeInTheDocument();
    expect(screen.getByTestId('presets-menu')).toBeInTheDocument();
    expect(mockModeToggle.mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({
        value: 'unclassified',
        disabled: false,
      }),
    );
  });

  it('starts a new conversation when clicking the header logo title', () => {
    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    fireEvent.click(screen.getByTestId('header-logo-new-chat-button'));

    expect(mockClearMessagesCache).toHaveBeenCalledWith(
      mockQueryClient,
      mockConversation.conversationId,
    );
    expect(mockInvalidateQueries).toHaveBeenCalledWith([QueryKeys.messages]);
    expect(mockNewConversation).toHaveBeenCalledTimes(1);
  });

  it('opens a new tab for modifier-click on the header logo title', () => {
    const openSpy = jest.spyOn(window, 'open').mockImplementation(() => null);

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    fireEvent.click(screen.getByTestId('header-logo-new-chat-button'), {
      button: 0,
      ctrlKey: true,
    });

    expect(openSpy).toHaveBeenCalledWith('/c/new', '_blank');
    expect(mockClearMessagesCache).not.toHaveBeenCalled();
    expect(mockInvalidateQueries).not.toHaveBeenCalled();
    expect(mockNewConversation).not.toHaveBeenCalled();

    openSpy.mockRestore();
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

  it('keeps mobile utility controls in a separate reachable row', () => {
    mockIsSmallScreen = true;

    render(
      <RecoilRoot>
        <Header />
      </RecoilRoot>,
    );

    const primaryControls = screen.getByTestId('mobile-header-primary-controls');
    const utilityControls = screen.getByTestId('mobile-header-utility-controls');
    const languageToggle = screen.getByRole('button', {
      name: 'com_nav_language: com_nav_lang_french',
    });

    expect(primaryControls).toContainElement(screen.getByTestId('model-selector'));
    expect(utilityControls).toContainElement(languageToggle);
  });
});
