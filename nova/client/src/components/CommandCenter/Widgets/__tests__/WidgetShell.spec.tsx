import { fireEvent, render, screen } from '@testing-library/react';
import WidgetShell from '../WidgetShell';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('WidgetShell', () => {
  it('provides the shared widget structure and customization controls', () => {
    const onKeyboardMove = jest.fn();
    const onKeyboardResize = jest.fn();
    const onRemove = jest.fn();
    render(
      <WidgetShell
        id="yesterday"
        title="Yesterday"
        editMode
        onRemove={onRemove}
        onMoveStart={jest.fn()}
        onResizeStart={jest.fn()}
        onKeyboardMove={onKeyboardMove}
        onKeyboardResize={onKeyboardResize}
      >
        <p data-testid="widget-content" />
      </WidgetShell>,
    );

    expect(screen.getByRole('region', { name: 'Yesterday' })).toBeInTheDocument();
    expect(screen.getByTestId('widget-content')).toBeInTheDocument();

    const moveHandle = screen.getByRole('button', {
      name: /^com_ui_command_center_move_widget.*Yesterday/,
    });
    expect(moveHandle).toHaveAccessibleDescription(/move_widget_instructions/);
    fireEvent.keyDown(moveHandle, { key: 'ArrowDown' });
    fireEvent.keyDown(moveHandle, { key: 'ArrowRight' });
    fireEvent.click(screen.getByRole('button', { name: /remove_widget.*Yesterday/ }));
    const resizeHandle = screen.getByRole('button', { name: /resize_widget.*Yesterday/ });
    expect(resizeHandle).toHaveAccessibleDescription(/resize_widget_instructions/);
    fireEvent.keyDown(resizeHandle, { key: 'ArrowLeft' });
    fireEvent.keyDown(resizeHandle, { key: 'ArrowDown' });

    expect(onKeyboardMove).toHaveBeenNthCalledWith(1, 0, 1);
    expect(onKeyboardMove).toHaveBeenNthCalledWith(2, 1, 0);
    expect(onKeyboardResize).toHaveBeenNthCalledWith(1, -1, 0);
    expect(onKeyboardResize).toHaveBeenNthCalledWith(2, 0, 1);
    expect(onRemove).toHaveBeenCalledTimes(1);
    expect(resizeHandle).toBeInTheDocument();
  });
});
