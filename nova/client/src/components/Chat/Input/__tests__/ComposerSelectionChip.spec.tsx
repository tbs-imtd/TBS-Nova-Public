import React from 'react';
import { Globe } from 'lucide-react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import ComposerSelectionChip from '../ComposerSelectionChip';

describe('ComposerSelectionChip', () => {
  it('renders the selection label and accessible remove action', async () => {
    const user = userEvent.setup();
    const onRemove = jest.fn();

    render(
      <ComposerSelectionChip
        role="listitem"
        tone="intent"
        icon={<Globe aria-hidden="true" />}
        label="Web Search"
        removeLabel="Remove Web Search"
        onRemove={onRemove}
      />,
    );

    expect(screen.getByRole('listitem')).toHaveTextContent('Web Search');
    await user.click(screen.getByRole('button', { name: 'Remove Web Search' }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it('keeps long labels available through the title attribute', () => {
    render(
      <ComposerSelectionChip
        icon={<Globe aria-hidden="true" />}
        label="A very long approved knowledge base name"
        removeLabel="Remove knowledge base"
        onRemove={jest.fn()}
      />,
    );

    expect(screen.getByText('A very long approved knowledge base name')).toHaveAttribute(
      'title',
      'A very long approved knowledge base name',
    );
  });
});
