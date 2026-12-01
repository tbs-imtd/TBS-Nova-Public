import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import TourWelcomeDialog from '../TourWelcomeDialog';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

describe('TourWelcomeDialog', () => {
  it('moves focus into the modal before the app is hidden from assistive technology', async () => {
    const prompt = document.createElement('textarea');
    document.body.append(prompt);
    prompt.focus();

    render(<TourWelcomeDialog onDismiss={jest.fn()} onStart={jest.fn()} />);

    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
    expect(prompt).not.toHaveFocus();
    expect(dialog).toHaveAttribute('aria-modal', 'true');
  });
});
