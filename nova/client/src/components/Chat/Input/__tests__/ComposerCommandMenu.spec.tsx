import React from 'react';
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';

const mockAcknowledgeCoachmark = jest.fn();
const mockActiveCoachmarkId = { current: 'composer-slash' as string | null };

jest.mock('@ariakit/react', () => ({
  usePopoverStore: jest.fn(() => ({})),
  Popover: ({
    children,
    getAnchorRect: _getAnchorRect,
    store: _store,
    ...props
  }: React.HTMLAttributes<HTMLDivElement> & {
    children: React.ReactNode;
    getAnchorRect?: () => DOMRect | null;
    store?: object;
  }) => <div {...props}>{children}</div>,
}));

jest.mock('~/components/Tour', () => ({
  useOnboardingTour: () => ({
    acknowledgeCoachmark: mockAcknowledgeCoachmark,
    activeCoachmarkId: mockActiveCoachmarkId.current,
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

import ComposerCommandMenu from '../ComposerCommandMenu';

const renderMenu = (command = '/') => {
  const textArea = document.createElement('textarea');
  document.body.appendChild(textArea);
  const textAreaRef = { current: textArea };

  const result = render(
    <ComposerCommandMenu
      command={command}
      title="Command title"
      description="Command description"
      textAreaRef={textAreaRef}
    >
      <input aria-label="Command search" />
    </ComposerCommandMenu>,
  );

  return { ...result, textArea };
};

describe('ComposerCommandMenu coachmark', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockActiveCoachmarkId.current = 'composer-slash';
  });

  it('renders a small inline note only for the matching command receipt', () => {
    const { rerender } = renderMenu('/');

    expect(screen.getByRole('note')).toHaveTextContent('com_ui_tour_composer_slash_description');
    expect(screen.getByRole('note')).toHaveAttribute('data-tour-coachmark', 'composer-slash');

    rerender(
      <ComposerCommandMenu
        command="@"
        title="Command title"
        description="Command description"
        textAreaRef={{ current: null }}
      >
        <input aria-label="Command search" />
      </ComposerCommandMenu>,
    );

    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('records Got it as completed without taking pointer focus from command search', () => {
    renderMenu('/');
    const search = screen.getByRole('textbox', { name: 'Command search' });
    const gotIt = screen.getByRole('button', { name: 'com_ui_tour_composer_got_it' });
    search.focus();

    fireEvent.mouseDown(gotIt);
    expect(search).toHaveFocus();
    fireEvent.click(gotIt);

    expect(mockAcknowledgeCoachmark).toHaveBeenCalledWith('composer-slash', 'completed');
  });

  it('records the explicit coachmark close as dismissed', () => {
    renderMenu('/');

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_close' }));

    expect(mockAcknowledgeCoachmark).toHaveBeenCalledWith('composer-slash', 'dismissed');
  });

  it('dismisses an active coachmark when its command menu closes', () => {
    const { unmount } = renderMenu('/');

    unmount();

    expect(mockAcknowledgeCoachmark).toHaveBeenCalledWith('composer-slash', 'dismissed');
  });

  it('does not attach onboarding education to the unrelated plus menu', () => {
    renderMenu('+');

    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });
});
