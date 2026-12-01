import React from 'react';
import { RecoilRoot } from 'recoil';
import '@testing-library/jest-dom/extend-expect';
import { MessagesSquare, NotebookPen } from 'lucide-react';
import { render, fireEvent, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { MutableSnapshot } from 'recoil';
import { ActivePanelProvider, DEFAULT_PANEL } from '~/Providers/ActivePanelContext';

const mockNewConversation = jest.fn();
const mockClearMessagesCache = jest.fn();
const mockNavigate = jest.fn();
let mockPathname = '/c/new';
let mockCommandCenterEnabled: boolean | undefined = true;
jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({ data: { commandCenter: { enabled: mockCommandCenterEnabled } } }),
}));

jest.mock('react-router-dom', () => ({
  useLocation: () => ({ pathname: mockPathname }),
  useNavigate: () => mockNavigate,
}));

jest.mock('~/store', () => {
  const { atom } = jest.requireActual('recoil');
  let counter = 0;
  const switchAtom = atom({
    key: 'mock-newChatSwitchToHistory',
    default: true,
  });
  const customShortcutsAtom = atom({
    key: 'mock-customShortcuts',
    default: {},
  });
  return {
    __esModule: true,
    default: {
      conversationByIndex: () =>
        atom({ key: `mock-conversationByIndex-${counter++}`, default: null }),
      newChatSwitchToHistory: switchAtom,
      customShortcuts: customShortcutsAtom,
    },
  };
});

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useNewConvo: () => ({ newConversation: mockNewConversation }),
}));

jest.mock('~/utils', () => ({
  clearMessagesCache: (...args: unknown[]) => mockClearMessagesCache(...args),
  cn: (...classes: unknown[]) => classes.filter(Boolean).join(' '),
}));

jest.mock('~/components/Chat/Menus/OpenSidebar', () => ({
  CLOSE_SIDEBAR_ID: 'close-sidebar',
  OPEN_SIDEBAR_ID: 'open-sidebar',
}));

jest.mock('~/components/Nav/AccountSettings', () => ({
  __esModule: true,
  default: () => <div data-testid="account-settings" />,
}));

import ExpandedPanel from '../ExpandedPanel';
import store from '~/store';

const createLinks = () => [
  {
    title: 'com_ui_chat_history' as const,
    icon: MessagesSquare,
    id: DEFAULT_PANEL,
  },
  {
    title: 'com_ui_prompts' as const,
    icon: NotebookPen,
    id: 'prompts',
  },
];

const createQueryClient = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

function renderPanel({
  expanded = true,
  onCollapse = jest.fn(),
  onExpand = jest.fn(),
  initialPanel = DEFAULT_PANEL,
  initializeState,
}: {
  expanded?: boolean;
  onCollapse?: jest.Mock;
  onExpand?: jest.Mock;
  initialPanel?: string;
  initializeState?: (snapshot: MutableSnapshot) => void;
} = {}) {
  if (initialPanel !== DEFAULT_PANEL) {
    localStorage.setItem('side:default-history-panel:v1', 'true');
    localStorage.setItem('side:active-panel', initialPanel);
  }

  const result = render(
    <QueryClientProvider client={createQueryClient()}>
      <RecoilRoot initializeState={initializeState}>
        <ActivePanelProvider>
          <ExpandedPanel
            links={createLinks()}
            expanded={expanded}
            onCollapse={onCollapse}
            onExpand={onExpand}
          />
        </ActivePanelProvider>
      </RecoilRoot>
    </QueryClientProvider>,
  );

  return { ...result, onCollapse, onExpand };
}

describe('ExpandedPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCommandCenterEnabled = true;
    mockPathname = '/c/new';
    localStorage.clear();
  });

  it('exposes the persistent navigation rail as a tour anchor', () => {
    const { container } = renderPanel({ expanded: true });

    expect(container.querySelector('[data-tour-anchor="navigation"]')).toBeInTheDocument();
  });

  it('keeps Learn & Support directly above account settings', async () => {
    renderPanel({ expanded: true });

    const learningButton = screen.getByTestId('learning-hub-button');
    const accountSettings = await screen.findByTestId('account-settings');

    expect(learningButton.compareDocumentPosition(accountSettings)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it('opens the Learning Hub from the persistent utility action', () => {
    renderPanel({ expanded: false });

    fireEvent.click(screen.getByTestId('learning-hub-button'));

    expect(mockNavigate).toHaveBeenCalledWith('/d/learn');
  });

  it('opens Command Center with the Chats pane instead of the previous settings pane', () => {
    renderPanel({ initialPanel: 'mcp' });

    fireEvent.click(screen.getByTestId('command-center-button'));

    expect(localStorage.getItem('side:active-panel')).toBe(DEFAULT_PANEL);
    expect(mockNavigate).toHaveBeenCalledWith('/command-center');
  });

  it('marks only Command Center as current on its route', () => {
    mockPathname = '/command-center';

    renderPanel();

    expect(screen.getByTestId('command-center-button')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('button', { name: 'com_ui_chat_history' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  it('marks the learning action as current on learning and FAQ routes', () => {
    mockPathname = '/d/faq';

    renderPanel({ expanded: true });

    expect(screen.getByTestId('learning-hub-button')).toHaveAttribute('aria-current', 'page');
  });

  it('keeps the collapsed top rail actions in order', () => {
    renderPanel({ expanded: false });

    const brandLogo = screen.getByTestId('sidebar-brand-logo');
    const newChatButton = screen.getByTestId('new-chat-button');

    expect(brandLogo).toHaveAttribute('id', 'open-sidebar');
    expect(brandLogo).toHaveAttribute('aria-label', 'com_nav_open_sidebar');
    expect(brandLogo.compareDocumentPosition(newChatButton)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(newChatButton.parentElement).toHaveClass('mt-2');
  });

  it('expands the pane when clicking the collapsed brand logo', () => {
    const { onExpand } = renderPanel({ expanded: false });

    fireEvent.click(screen.getByTestId('sidebar-brand-logo'));

    expect(onExpand).toHaveBeenCalledTimes(1);
    expect(mockNewConversation).not.toHaveBeenCalled();
  });

  it('moves expanded brand and close actions out of the icon rail', () => {
    renderPanel({ expanded: true });

    expect(screen.queryByTestId('sidebar-brand-logo')).not.toBeInTheDocument();
    expect(screen.queryByTestId('close-sidebar-button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('open-sidebar-button')).not.toBeInTheDocument();
    expect(screen.queryByTestId('sidebar-toggle-placeholder')).not.toBeInTheDocument();
    expect(screen.getByTestId('new-chat-button').parentElement).toHaveClass('mt-1');
    expect(screen.getByTestId('new-chat-button').parentElement?.parentElement).toHaveClass('pb-2');
  });

  describe('NavIconButton collapse toggle', () => {
    it('collapses sidebar when clicking the active icon while expanded', () => {
      const { onCollapse } = renderPanel({ expanded: true });
      const activeButton = screen.getByRole('button', { name: 'com_ui_chat_history' });
      fireEvent.click(activeButton);
      expect(onCollapse).toHaveBeenCalledTimes(1);
    });

    it('switches panel when clicking an inactive icon while expanded', () => {
      const { onCollapse } = renderPanel({ expanded: true });
      const inactiveButton = screen.getByRole('button', { name: 'com_ui_prompts' });
      fireEvent.click(inactiveButton);
      expect(onCollapse).not.toHaveBeenCalled();
      expect(localStorage.getItem('side:active-panel')).toBe('prompts');
    });

    it('expands sidebar when clicking any icon while collapsed', () => {
      const { onExpand } = renderPanel({ expanded: false });
      const activeButton = screen.getByRole('button', { name: 'com_ui_chat_history' });
      fireEvent.click(activeButton);
      expect(onExpand).toHaveBeenCalledTimes(1);
    });

    it('sets active panel and expands when clicking an inactive icon while collapsed', () => {
      const { onExpand } = renderPanel({ expanded: false });
      const inactiveButton = screen.getByRole('button', { name: 'com_ui_prompts' });
      fireEvent.click(inactiveButton);
      expect(onExpand).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem('side:active-panel')).toBe('prompts');
    });
  });

  describe('NewChatButton panel switch', () => {
    it('switches to chat history panel on new chat click when setting is enabled', () => {
      renderPanel({ expanded: true, initialPanel: 'prompts' });

      const newChatLink = screen.getByTestId('new-chat-button');
      fireEvent.click(newChatLink);

      expect(mockNewConversation).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem('side:active-panel')).toBe(DEFAULT_PANEL);
    });

    it('does not switch panel on new chat click when setting is disabled', () => {
      renderPanel({
        expanded: true,
        initialPanel: 'prompts',
        initializeState: ({ set }: MutableSnapshot) => {
          set(store.newChatSwitchToHistory, false);
        },
      });

      const newChatLink = screen.getByTestId('new-chat-button');
      fireEvent.click(newChatLink);

      expect(mockNewConversation).toHaveBeenCalledTimes(1);
      expect(localStorage.getItem('side:active-panel')).toBe('prompts');
    });
  });
});

it.each([false, undefined])('hides Command Center when enabled is %s', (enabled) => {
  mockCommandCenterEnabled = enabled;
  renderPanel();
  expect(screen.queryByTestId('command-center-button')).not.toBeInTheDocument();
});
