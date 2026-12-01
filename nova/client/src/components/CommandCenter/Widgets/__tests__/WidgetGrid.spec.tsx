import { act, fireEvent, render, screen } from '@testing-library/react';
import { defaultCommandCenterPreferences } from 'librechat-data-provider';
import type { WidgetCustomizationProps } from '../types';
import WidgetGrid from '../WidgetGrid';
import WidgetShell from '../WidgetShell';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<number, string>) =>
    values ? `${key}:${Object.values(values).join(':')}` : key,
}));

describe('WidgetGrid', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1280 });
    HTMLElement.prototype.setPointerCapture = jest.fn();
  });

  afterEach(() => jest.useRealTimers());

  function renderGrid(onCommit = jest.fn()) {
    render(
      <WidgetGrid
        layout={defaultCommandCenterPreferences.layout}
        editMode
        onCommit={onCommit}
        onRemove={jest.fn()}
        renderWidget={(id, controls: WidgetCustomizationProps) => (
          <WidgetShell id={id} title={id} {...controls}>
            <span data-testid={`content-${id}`} />
          </WidgetShell>
        )}
      />,
    );
    return onCommit;
  }

  function dispatchPointer(
    target: Element,
    type: string,
    values: { pointerId: number; clientX: number; clientY: number },
  ) {
    const event = new Event(type, { bubbles: true });
    Object.defineProperties(event, {
      pointerId: { value: values.pointerId },
      clientX: { value: values.clientX },
      clientY: { value: values.clientY },
    });
    fireEvent(target, event);
  }

  it('snaps keyboard movement to one column and briefly displays the grid', () => {
    const onCommit = renderGrid();
    fireEvent.keyDown(
      screen.getByRole('button', { name: /^com_ui_command_center_move_widget: yesterday$/i }),
      { key: 'ArrowRight' },
    );

    expect(screen.getByTestId('command-center-grid-guide')).toBeInTheDocument();
    expect(onCommit).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ id: 'yesterday', x: 1 })]),
    );
    expect(screen.getByText(/widget_grid_position/)).toHaveTextContent('yesterday:2:1:7:5');

    act(() => jest.advanceTimersByTime(500));
    expect(screen.queryByTestId('command-center-grid-guide')).not.toBeInTheDocument();
  });

  it('reflows to six and one columns at the configured breakpoints', () => {
    renderGrid();
    const grid = screen.getByTestId('content-yesterday').closest('[data-grid-columns]');
    expect(grid).toHaveAttribute('data-grid-columns', '12');

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 800 });
    fireEvent(window, new Event('resize'));
    expect(grid).toHaveAttribute('data-grid-columns', '6');

    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 500 });
    fireEvent(window, new Event('resize'));
    expect(grid).toHaveAttribute('data-grid-columns', '1');
  });

  it('shows a snapped placeholder and saves once when pointer movement finishes', () => {
    const onCommit = renderGrid();
    const moveHandle = screen.getByRole('button', {
      name: /^com_ui_command_center_move_widget: yesterday$/i,
    });
    const grid = screen.getByTestId('content-yesterday').closest('[data-grid-columns]')!;
    grid.getBoundingClientRect = () =>
      ({
        width: 1200,
        height: 1200,
        x: 0,
        y: 0,
        top: 0,
        right: 1200,
        bottom: 1200,
        left: 0,
        toJSON: () => '',
      }) as DOMRect;

    dispatchPointer(moveHandle, 'pointerdown', { pointerId: 1, clientX: 0, clientY: 0 });
    expect(screen.getByTestId('command-center-grid-guide')).toBeInTheDocument();
    expect(screen.getByTestId('command-center-grid-placeholder')).toBeInTheDocument();

    dispatchPointer(grid, 'pointermove', { pointerId: 1, clientX: 105, clientY: 0 });
    dispatchPointer(grid, 'pointerup', { pointerId: 1, clientX: 105, clientY: 0 });

    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith(
      expect.arrayContaining([expect.objectContaining({ id: 'yesterday', x: 1 })]),
    );
    expect(screen.queryByTestId('command-center-grid-guide')).not.toBeInTheDocument();
  });

  it('keeps keyboard order aligned with the visual grid order', () => {
    render(
      <WidgetGrid
        layout={[...defaultCommandCenterPreferences.layout].reverse()}
        editMode={false}
        onCommit={jest.fn()}
        onRemove={jest.fn()}
        renderWidget={(id, controls: WidgetCustomizationProps) => (
          <WidgetShell id={id} title={id} {...controls}>
            <span />
          </WidgetShell>
        )}
      />,
    );

    expect(
      screen.getAllByRole('region').map((region) => region.getAttribute('aria-labelledby')),
    ).toEqual([
      'command-center-yesterday-title',
      'command-center-calendar-title',
      'command-center-actions-title',
      'command-center-inbrief-title',
      'command-center-deadlines-title',
    ]);
  });
});
