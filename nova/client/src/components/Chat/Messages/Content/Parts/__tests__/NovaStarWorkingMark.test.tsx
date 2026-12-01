import React from 'react';
import { render, screen } from '@testing-library/react';
import {
  NOVA_STAR_WORKING_VARIANTS,
  NovaStarWorkingMark,
  pickNovaStarWorkingVariant,
} from '../NovaStarWorkingMark';

describe('pickNovaStarWorkingVariant', () => {
  it('maps a random unit interval onto every variant', () => {
    expect(pickNovaStarWorkingVariant(() => 0)).toBe('switch');
    expect(pickNovaStarWorkingVariant(() => 0.99)).toBe('glyph');
  });
});

describe('NovaStarWorkingMark', () => {
  it('keeps the picked variant across rerenders', () => {
    const randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0);
    const { rerender } = render(<NovaStarWorkingMark />);
    expect(screen.getByTestId('work-process-star')).toHaveAttribute('data-variant', 'switch');

    randomSpy.mockReturnValue(0.99);
    rerender(<NovaStarWorkingMark />);
    expect(screen.getByTestId('work-process-star')).toHaveAttribute('data-variant', 'switch');
    randomSpy.mockRestore();
  });

  it('renders each explicit variant without changing the test id', () => {
    const { rerender } = render(<NovaStarWorkingMark variant="spin" />);
    for (const variant of NOVA_STAR_WORKING_VARIANTS) {
      rerender(<NovaStarWorkingMark variant={variant} />);
      expect(screen.getByTestId('work-process-star')).toHaveAttribute('data-variant', variant);
    }
  });
});
