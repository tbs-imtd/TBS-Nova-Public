import React from 'react';
import { render, screen } from '@testing-library/react';
import NovaIntro, { IntroShell } from '../NovaIntro';

const mockSelectInteractionMode = jest.fn(() => true);
const mockPrefillComposer = jest.fn();
let mockFiles = new Map<string, { file_id: string; size: number; progress: number }>();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  usePrefillComposer: () => mockPrefillComposer,
  useInteractionModeSelection: () => mockSelectInteractionMode,
}));

jest.mock('~/Providers', () => ({
  useChatContext: () => ({
    conversation: { conversationId: 'new', interactionMode: 'chat' },
    files: mockFiles,
    index: 0,
    setConversation: jest.fn(),
  }),
}));

describe('IntroShell', () => {
  beforeEach(() => {
    mockFiles = new Map();
    mockPrefillComposer.mockClear();
    mockSelectInteractionMode.mockClear();
  });

  it('uses the standard Nova styling for the default Get started action', () => {
    render(
      <IntroShell heading="Heading" subheading="Subheading" note={null} onDismiss={jest.fn()}>
        <div />
      </IntroShell>,
    );

    expect(screen.getByRole('button', { name: 'com_ui_intro_get_started' })).toHaveClass(
      'bg-gc-navy',
    );
  });

  it('uses Protected B styling for the Protected B Get started action', () => {
    render(
      <IntroShell
        heading="Heading"
        subheading="Subheading"
        note={null}
        onDismiss={jest.fn()}
        isProtectedB
      >
        <div />
      </IntroShell>,
    );

    expect(screen.getByRole('button', { name: 'com_ui_intro_get_started' })).toHaveClass(
      'bg-[#8f0f14]',
    );
  });

  it('keeps current-mode examples available and disables examples that require a mode change', () => {
    mockFiles = new Map([['pending-file', { file_id: 'pending-file', size: 128, progress: 1 }]]);

    render(<NovaIntro onDismiss={jest.fn()} />);

    expect(screen.getByText('com_ui_chat_starter_summarize').closest('button')).toBeEnabled();
    expect(screen.getByText('com_ui_work_starter_brief').closest('button')).toBeDisabled();
    expect(screen.getByText('com_ui_work_starter_brief').closest('button')).toHaveAttribute(
      'title',
      'com_ui_interaction_mode_files_pending',
    );
  });
});
