import React from 'react';
import '@testing-library/jest-dom';
import { MessagesSquare, NotebookPen } from 'lucide-react';
import { render, screen } from '@testing-library/react';
import type { NavLink } from '~/common';
import { ActivePanelProvider, DEFAULT_PANEL } from '~/Providers/ActivePanelContext';
import ActivePanelContent from '../ActivePanelContent';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

function ConversationsPanel() {
  return <div data-testid="conversations-panel" />;
}

function PromptsPanel() {
  return <div data-testid="prompts-panel" />;
}

const links: NavLink[] = [
  {
    title: 'com_ui_chat_history',
    label: '',
    icon: MessagesSquare,
    id: DEFAULT_PANEL,
    Component: ConversationsPanel,
  },
  {
    title: 'com_ui_prompts',
    label: '',
    icon: NotebookPen,
    id: 'prompts',
    Component: PromptsPanel,
  },
];

function renderContent() {
  return render(
    <ActivePanelProvider>
      <ActivePanelContent links={links} />
    </ActivePanelProvider>,
  );
}

describe('ActivePanelContent', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('renders the active pane title in the shared Skills-style header', () => {
    renderContent();

    const title = screen.getByTestId('active-pane-title');

    expect(title).toHaveTextContent('com_ui_chat_history');
    expect(title).toHaveClass('text-lg', 'font-bold', 'text-text-primary');
    expect(title.parentElement).toHaveClass('px-4', 'py-2');
  });

  it('uses the active link title and preserves a fill-height panel region', () => {
    localStorage.setItem('side:default-history-panel:v1', 'true');
    localStorage.setItem('side:active-panel', 'prompts');

    renderContent();

    expect(screen.getByTestId('active-pane-title')).toHaveTextContent('com_ui_prompts');
    expect(screen.getByTestId('prompts-panel').parentElement).toHaveClass(
      'flex',
      'min-h-0',
      'flex-1',
      'overflow-hidden',
    );
  });
});
