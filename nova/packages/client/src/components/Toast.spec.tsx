import React from 'react';
import * as RadixToast from '@radix-ui/react-toast';
import { fireEvent, render, screen } from '@testing-library/react';
import { NotificationSeverity } from '~/common';
import { useToast } from '~/hooks';
import { Toast } from './Toast';

jest.mock('~/hooks', () => ({
  useToast: jest.fn(),
}));

describe('Toast', () => {
  it('renders and invokes an accessible action', () => {
    const onClick = jest.fn();
    (useToast as jest.Mock).mockReturnValue({
      toast: {
        open: true,
        message: 'A new version is available.',
        severity: NotificationSeverity.INFO,
        showIcon: true,
        duration: 60_000,
        action: { label: 'Refresh now', onClick },
      },
      onOpenChange: jest.fn(),
    });

    render(
      <RadixToast.Provider>
        <Toast />
        <RadixToast.Viewport />
      </RadixToast.Provider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Refresh now' }));

    expect(onClick).toHaveBeenCalledTimes(1);
  });
});
