import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';

import type { ButtonHTMLAttributes } from 'react';
import type { GuidedTourCatalogItem } from '../registry';
import { learningHubTour } from '../registry/learningHub';
import GuidedTourInvitation from '../GuidedTourInvitation';

jest.mock('@librechat/client', () => ({
  Button: ({
    children,
    variant: _variant,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string }) => (
    <button {...props}>{children}</button>
  ),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

const invitationItem: GuidedTourCatalogItem = {
  definition: learningHubTour,
  availability: { available: true },
  completed: false,
  dismissed: false,
  enabled: true,
  replayAllowed: true,
  version: '2026-08-v1',
};

describe('GuidedTourInvitation', () => {
  it('announces the invitation and exposes the tour copy through accessible controls', () => {
    render(
      <GuidedTourInvitation item={invitationItem} onDismiss={jest.fn()} onStart={jest.fn()} />,
    );

    expect(
      screen.getByRole('status', { name: 'com_ui_tour_invitation_label' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: learningHubTour.titleKey }),
    ).toBeInTheDocument();
    expect(screen.getByText('com_ui_tour_invitation_eyebrow')).toBeInTheDocument();
    expect(screen.getByText(learningHubTour.descriptionKey)).toBeInTheDocument();
    expect(screen.getByText(learningHubTour.durationKey)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'com_ui_close' })).toHaveAttribute('type', 'button');
    expect(screen.getByRole('button', { name: 'com_ui_tour_invitation_explore' })).toHaveAttribute(
      'type',
      'button',
    );
    expect(screen.getByRole('button', { name: 'com_ui_tour_invitation_start' })).toHaveAttribute(
      'type',
      'button',
    );
  });

  it('routes close and Explore to dismissal and starts only from the primary action', () => {
    const onDismiss = jest.fn();
    const onStart = jest.fn();
    render(<GuidedTourInvitation item={invitationItem} onDismiss={onDismiss} onStart={onStart} />);

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_close' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tour_invitation_explore' }));
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tour_invitation_start' }));

    expect(onDismiss).toHaveBeenCalledTimes(2);
    expect(onStart).toHaveBeenCalledTimes(1);
  });
});
