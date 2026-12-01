import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PanelPagination from '../PanelPagination';

jest.mock('@librechat/client', () => ({
  Button: ({
    children,
    ...props
  }: { children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('PanelPagination', () => {
  it.each([0, 1])('does not render when totalPages is %i', (totalPages) => {
    render(<PanelPagination pageIndex={0} totalPages={totalPages} onPageChange={jest.fn()} />);

    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });

  it('renders compact controls and changes pages', () => {
    const onPageChange = jest.fn();
    render(<PanelPagination pageIndex={1} totalPages={3} onPageChange={onPageChange} />);

    expect(screen.getByText('2 / 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_previous_page' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_next_page' }));

    expect(onPageChange).toHaveBeenNthCalledWith(1, 0);
    expect(onPageChange).toHaveBeenNthCalledWith(2, 2);
  });

  it('clamps the page when the result set shrinks', async () => {
    const onPageChange = jest.fn();
    const { rerender } = render(
      <PanelPagination pageIndex={2} totalPages={3} onPageChange={onPageChange} />,
    );

    rerender(<PanelPagination pageIndex={2} totalPages={1} onPageChange={onPageChange} />);

    await waitFor(() => expect(onPageChange).toHaveBeenCalledWith(0));
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
  });
});
