// ThemeSelector.spec.tsx
import 'test/matchMedia.mock';

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/extend-expect';
import { ThemeProvider } from '@librechat/client';
import { ThemeSelector } from './General';
import { RecoilRoot } from 'recoil';

describe('ThemeSelector', () => {
  it('renders a theme selector with dark/light/system options', () => {
    render(
      <RecoilRoot>
        <ThemeProvider initialTheme="system">
          <ThemeSelector theme="system" onChange={jest.fn()} />
        </ThemeProvider>
      </RecoilRoot>,
    );

    expect(screen.getByText('Theme')).toBeInTheDocument();
    fireEvent.click(screen.getByTestId('theme-selector'));

    expect(screen.getByRole('menuitemradio', { name: 'Dark' })).toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: 'Light' })).toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: 'System' })).toBeInTheDocument();
  });
});
