import { render, screen } from '@testing-library/react';
import DeadlinesWidget from '../DeadlinesWidget';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const customization = {
  editMode: false,
  onRemove: jest.fn(),
  onMoveStart: jest.fn(),
  onResizeStart: jest.fn(),
  onKeyboardMove: jest.fn(),
  onKeyboardResize: jest.fn(),
};

describe('DeadlinesWidget', () => {
  it('shows an empty state when no deadlines are available', () => {
    render(<DeadlinesWidget {...customization} deadlines={[]} french={false} />);

    expect(screen.getByText('com_ui_command_center_no_deadlines')).toBeInTheDocument();
  });
});
