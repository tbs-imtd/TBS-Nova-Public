import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import Fork from '../Fork';

const mockMutate = jest.fn();

jest.mock('@librechat/client', () => ({
  useToastContext: () => ({ showToast: jest.fn() }),
}));

jest.mock('~/data-provider', () => ({
  useForkConvoMutation: () => ({ mutate: mockMutate }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => {
    const labels: Record<string, string> = {
      com_ui_fork_open_menu: 'Open Fork Menu',
      com_ui_fork_visible: 'Visible messages only',
      com_ui_fork_branches: 'Include related branches',
      com_ui_fork_all_target: 'Include all to/from here',
      com_ui_fork_from_message: 'Select a fork option',
      com_ui_fork_split_target: 'Start fork here',
      com_ui_fork_remember: 'Remember',
    };
    return labels[key] ?? key;
  },
  useNavigateToConvo: () => ({ navigateToConvo: jest.fn() }),
}));

describe('Fork', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('closes the fork popover before starting the fork mutation', async () => {
    render(
      <RecoilRoot>
        <Fork
          messageId="message-1"
          conversationId="conversation-1"
          forkingSupported={true}
          latestMessageId="message-1"
          isLast={true}
        />
      </RecoilRoot>,
    );

    const forkButton = screen.getByRole('button', { name: 'Open Fork Menu' });
    fireEvent.click(forkButton);
    expect(screen.getByRole('dialog')).toBeVisible();

    fireEvent.click(screen.getByRole('button', { name: 'Visible messages only' }));

    expect(mockMutate).toHaveBeenCalledWith({
      messageId: 'message-1',
      conversationId: 'conversation-1',
      option: 'directPath',
      splitAtTarget: false,
      latestMessageId: 'message-1',
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(forkButton).not.toHaveClass('active');
  });
});
