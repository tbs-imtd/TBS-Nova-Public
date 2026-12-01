import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import Sidebar from '../Sidebar';

let mockResize: React.Dispatch<React.SetStateAction<number>>;
jest.mock('~/hooks', () => {
  const mockReact: typeof React = jest.requireActual('react');
  return {
    useLocalize: () => (key: string) => key,
    useElementSize: () => {
      const [width, setWidth] = mockReact.useState(360);
      mockResize = setWidth;
      return { ref: jest.fn(), width, height: 600 };
    },
  };
});
jest.mock('../ExpandedPanel', () => () => null);
jest.mock('../ActivePanelContent', () => () => null);
jest.mock('../PaneHeader', () => () => null);

describe('Sidebar resize accessibility', () => {
  const resize = jest.fn();
  const props = {
    links: [],
    expanded: true,
    minimumWidth: 360,
    onCollapse: jest.fn(),
    onExpand: jest.fn(),
    onResizeStart: jest.fn(),
    onResizeKeyboard: resize,
  };

  beforeEach(() => {
    resize.mockClear();
  });

  it('exposes the measured width and updates it after a resize', () => {
    render(<Sidebar {...props} />);
    const separator = screen.getByRole('separator', { name: 'com_ui_resize_sidebar' });
    expect(separator).toHaveAttribute('aria-valuenow', '360');
    expect(separator).toHaveAttribute('aria-valuemin', '360');
    expect(Number(separator.getAttribute('aria-valuemax'))).toBeGreaterThanOrEqual(360);
    act(() => mockResize(380));
    expect(separator).toHaveAttribute('aria-valuenow', '380');
  });

  it('supports keyboard resizing without scrolling the page', () => {
    render(<Sidebar {...props} />);
    const separator = screen.getByRole('separator');
    expect(separator).toHaveAttribute('tabindex', '0');
    expect(fireEvent.keyDown(separator, { key: 'ArrowLeft', cancelable: true })).toBe(false);
    expect(resize).toHaveBeenLastCalledWith('shrink');
    expect(fireEvent.keyDown(separator, { key: 'ArrowRight', cancelable: true })).toBe(false);
    expect(resize).toHaveBeenLastCalledWith('grow');
  });

  it('removes the collapsed resize control from navigation and the accessibility tree', () => {
    const { container } = render(<Sidebar {...props} expanded={false} />);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    expect(container.querySelector('[role="separator"]')).toHaveAttribute('tabindex', '-1');
  });
});
