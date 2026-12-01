import React from 'react';
import { RecoilRoot } from 'recoil';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryKeys } from 'librechat-data-provider';
import { CLOSE_SIDEBAR_ID, OPEN_SIDEBAR_ID } from '~/components/Chat/Menus/OpenSidebar';
import { ActivePanelProvider, DEFAULT_PANEL } from '~/Providers/ActivePanelContext';
import PaneHeader from '../PaneHeader';

const mockNewConversation = jest.fn();
const mockClearMessagesCache = jest.fn();
const mockInvalidateQueries = jest.fn();
const mockQueryClient = {
  invalidateQueries: mockInvalidateQueries,
};

type MockButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  size?: string;
  variant?: string;
};

jest.mock('~/store', () => {
  const { atom } = jest.requireActual('recoil');
  return {
    __esModule: true,
    default: {
      conversationByIndex: () =>
        atom({ key: 'mock-pane-header-conversation', default: { conversationId: 'convo-1' } }),
      newChatSwitchToHistory: atom({ key: 'mock-pane-header-switch-to-history', default: true }),
    },
  };
});

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useLogoPaths: () => ({
    logoNavy: '/logo-navy.svg',
    logoWhite: '/logo-white.svg',
    wordmarkText: '/wordmark-text.svg',
  }),
  useNewConvo: () => ({ newConversation: mockNewConversation }),
}));

jest.mock('~/utils', () => ({
  clearMessagesCache: (...args: unknown[]) => mockClearMessagesCache(...args),
}));

jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual('@tanstack/react-query'),
  useQueryClient: () => mockQueryClient,
}));

jest.mock('@librechat/client', () => ({
  Button: ({ children, size, variant, ...props }: MockButtonProps) => {
    void size;
    void variant;
    return <button {...props}>{children}</button>;
  },
  Sidebar: (props: React.SVGProps<SVGSVGElement>) => <svg {...props} />,
  TooltipAnchor: ({ render }: { render: React.ReactNode }) => <>{render}</>,
}));

function renderHeader(onCollapse = jest.fn()) {
  return render(
    <RecoilRoot>
      <ActivePanelProvider>
        <PaneHeader onCollapse={onCollapse} />
      </ActivePanelProvider>
    </RecoilRoot>,
  );
}

describe('PaneHeader', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.clear();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('renders the wordmark logo and close control', () => {
    renderHeader();

    const header = screen.getByTestId('sidebar-pane-header');
    const brandLogo = screen.getByTestId('sidebar-pane-brand-logo');
    const closeButton = screen.getByTestId('close-sidebar-button');

    expect(screen.getByTestId('sidebar-pane-header')).toBeInTheDocument();
    expect(header).toHaveClass('h-[52px]');
    expect(header).toHaveClass('items-start');
    expect(header).toHaveClass('py-2');
    expect(header).toHaveClass('bg-surface-primary-alt');
    expect(brandLogo).toHaveAttribute('href', '/c/new');
    expect(brandLogo).toHaveAttribute('aria-label', 'com_ui_new_chat');
    expect(brandLogo).toHaveClass('gap-3');
    expect(closeButton).toHaveAttribute('id', CLOSE_SIDEBAR_ID);
    expect(brandLogo.compareDocumentPosition(closeButton)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(header.querySelectorAll('img')).toHaveLength(4);
    expect(brandLogo.querySelector('img[src="/wordmark-text.svg"]')).toHaveClass('h-7');
  });

  it('starts a new chat from the expanded header logo', () => {
    renderHeader();

    fireEvent.click(screen.getByTestId('sidebar-pane-brand-logo'));

    expect(mockClearMessagesCache).toHaveBeenCalledWith(mockQueryClient, 'convo-1');
    expect(mockInvalidateQueries).toHaveBeenCalledWith([QueryKeys.messages]);
    expect(mockNewConversation).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('side:active-panel')).toBe(DEFAULT_PANEL);
  });

  it('collapses the pane and restores focus to the rail open control', () => {
    const onCollapse = jest.fn();
    const openButton = document.createElement('button');
    openButton.id = OPEN_SIDEBAR_ID;
    document.body.appendChild(openButton);

    renderHeader(onCollapse);

    fireEvent.click(screen.getByTestId('close-sidebar-button'));
    jest.advanceTimersByTime(250);

    expect(onCollapse).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(openButton);

    openButton.remove();
  });
});
