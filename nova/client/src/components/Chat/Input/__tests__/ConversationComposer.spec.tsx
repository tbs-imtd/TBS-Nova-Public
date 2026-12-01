import React from 'react';
import { render, screen } from '@testing-library/react';
import { ConversationComposer } from '../ConversationComposer';

describe('ConversationComposer', () => {
  it('preserves the live composer marker and exposes the tour anchor', () => {
    render(
      <ConversationComposer>
        <span data-testid="composer-content" />
      </ConversationComposer>,
    );

    const composer = screen.getByTestId('composer-content').parentElement;

    expect(composer).toHaveAttribute('data-composer-anchor');
    expect(composer).toHaveAttribute('data-tour-anchor', 'composer');
  });
});
