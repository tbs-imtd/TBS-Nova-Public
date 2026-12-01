import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { useForm, useWatch } from 'react-hook-form';
import SendButton from '../SendButton';

jest.mock('react-hook-form', () => {
  const actual = jest.requireActual('react-hook-form');
  return {
    ...actual,
    useWatch: jest.fn(),
  };
});

jest.mock('@librechat/client', () => ({
  SendIcon: ({ size }: { size?: number }) => <svg data-size={size} data-testid="send-icon" />,
  TooltipAnchor: ({ render }: { render: React.ReactNode }) => <>{render}</>,
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => {
    const translations: Record<string, string> = {
      com_nav_send_message: 'Send message',
      com_ui_send_button: 'Send',
      com_ui_classification_send_options: 'Send classification options',
      com_ui_classification_protected_b: 'Protected B',
      com_ui_classification_unclassified: 'Unclassified',
      com_ui_protected_b_disabled_by_admin: 'Protected B is coming soon.',
      com_ui_send_disabled_empty: 'Enter a message to enable send.',
      com_ui_send_disabled_files_loading: 'Files are still loading. Wait for uploads to finish.',
      com_ui_send_disabled_submitting:
        'A response is in progress. Wait before sending another message.',
    };
    return translations[key] ?? key;
  },
}));

function SendButtonHarness({
  text = '',
  disabled = false,
  disabledReason = null,
  onSubmit = () => {},
  showClassificationMenu = false,
  classificationMode = 'unclassified',
  disableProtectedBOption = false,
}: {
  text?: string;
  disabled?: boolean;
  disabledReason?: string | null;
  onSubmit?: (data: { text: string }) => void;
  showClassificationMenu?: boolean;
  classificationMode?: 'unclassified' | 'protected_b';
  disableProtectedBOption?: boolean;
}) {
  const methods = useForm<{ text: string }>({
    defaultValues: { text },
  });

  return (
    <form onSubmit={methods.handleSubmit(onSubmit)}>
      {/* Keep the test harness close to real usage: send is rendered inside a submit form. */}
      <SendButton
        control={methods.control}
        disabled={disabled}
        disabledReason={disabledReason}
        showClassificationMenu={showClassificationMenu}
        classificationMode={classificationMode}
        disableProtectedBOption={disableProtectedBOption}
        onClassificationSelect={jest.fn()}
      />
    </form>
  );
}

describe('SendButton accessibility', () => {
  const mockUseWatch = useWatch as jest.Mock;

  beforeEach(() => {
    mockUseWatch.mockReset();
    mockUseWatch.mockReturnValue({ text: '' });
  });

  it('keeps the control focusable when inactive due to empty input', () => {
    render(<SendButtonHarness text="" />);
    const sendButton = screen.getByTestId('send-button');

    sendButton.focus();

    expect(sendButton).toHaveFocus();
    expect(sendButton).toHaveAttribute('aria-disabled', 'true');
    expect(sendButton).not.toHaveAttribute('disabled');
  });

  it('prevents click submission while aria-disabled', () => {
    const handleSubmit = jest.fn();
    render(<SendButtonHarness text="" onSubmit={handleSubmit} />);
    const sendButton = screen.getByTestId('send-button');

    fireEvent.click(sendButton);

    expect(handleSubmit).not.toHaveBeenCalled();
  });

  it('uses the provided disabled reason for ARIA messaging', () => {
    const reason = 'Set your Key in the Header menu to chat.';
    mockUseWatch.mockReturnValue({ text: 'Hello' });
    render(<SendButtonHarness text="Hello" disabled={true} disabledReason={reason} />);
    const sendButton = screen.getByTestId('send-button');
    const disabledReasonNode = screen.getByText(reason);
    const describedById = sendButton.getAttribute('aria-describedby');

    expect(sendButton).toHaveAttribute('aria-disabled', 'true');
    // Keep the action label stable and expose dynamic disabled context through aria-describedby.
    expect(sendButton).toHaveAttribute('aria-label', 'Send message');
    expect(describedById).toBeTruthy();
    expect(disabledReasonNode).toHaveAttribute('id', describedById ?? '');
  });

  it('keeps the control active when message text is present', () => {
    mockUseWatch.mockReturnValue({ text: 'Hello world' });
    render(<SendButtonHarness text="Hello world" />);
    const sendButton = screen.getByTestId('send-button');

    expect(sendButton).toHaveAttribute('aria-disabled', 'false');
    expect(fireEvent.click(sendButton)).toBe(true);
  });

  it('keeps the classification menu visible when Protected B is disabled', () => {
    mockUseWatch.mockReturnValue({ text: 'Hello world' });
    render(
      <SendButtonHarness
        text="Hello world"
        showClassificationMenu={true}
        disableProtectedBOption={true}
      />,
    );

    expect(screen.getByRole('button', { name: 'Send classification options' })).toBeInTheDocument();
  });
});
