import { fireEvent, render, screen } from '@testing-library/react';
import ActionsWidget from '../ActionsWidget';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<number, string>) =>
    values ? `${key}: ${values[0]}` : key,
}));

const customization = {
  editMode: false,
  onRemove: jest.fn(),
  onMoveStart: jest.fn(),
  onResizeStart: jest.fn(),
  onKeyboardMove: jest.fn(),
  onKeyboardResize: jest.fn(),
};

describe('ActionsWidget accessibility', () => {
  it('shows an empty state when no actions are available', () => {
    render(
      <ActionsWidget
        {...customization}
        actions={[]}
        french={false}
        onCreate={jest.fn()}
        onPatch={jest.fn()}
      />,
    );

    expect(screen.getByText('com_ui_command_center_no_actions')).toBeInTheDocument();
  });

  it('identifies the affected action and announces its completion', () => {
    const onPatch = jest.fn((_id, _patch, onSuccess: () => void) => onSuccess());
    render(
      <ActionsWidget
        {...customization}
        actions={[
          {
            id: 'action-1',
            title: { en: 'Review the brief', fr: 'Examiner le dossier' },
            status: 'open',
            dueAt: null,
            snoozedUntil: null,
            source: 'manual',
            sourceLabel: null,
            createdAt: '2026-09-02T12:00:00.000Z',
          },
        ]}
        french={false}
        onCreate={jest.fn()}
        onPatch={onPatch}
      />,
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'com_ui_command_center_complete_action: Review the brief',
      }),
    );

    expect(onPatch).toHaveBeenCalledWith('action-1', { status: 'completed' }, expect.any(Function));
    expect(
      screen.getByText('com_ui_command_center_action_completed: Review the brief'),
    ).toHaveAttribute('aria-live', 'polite');
    expect(
      screen.getByRole('button', {
        name: 'com_ui_command_center_dismiss_action: Review the brief',
      }),
    ).toBeInTheDocument();
  });
});
