import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import DashboardHeader from '../DashboardHeader';

jest.mock('~/components/Notifications', () => ({
  NotificationsBell: () => <div data-testid="notifications" />,
}));

jest.mock('~/hooks/useLogoPaths', () => ({
  __esModule: true,
  default: () => ({ logoNavy: '/logo-navy.svg', logoWhite: '/logo-white.svg' }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) =>
    ({
      com_ui_back_to_chat: 'Back to Chat',
      com_ui_brand_name: 'Nova',
      com_ui_home: 'Home',
    })[key] ?? key,
}));

describe('DashboardHeader', () => {
  it('provides a localized accessible name for the Back to Chat button', () => {
    render(
      <RecoilRoot>
        <MemoryRouter>
          <DashboardHeader title="Learning" />
        </MemoryRouter>
      </RecoilRoot>,
    );

    const backButton = screen.getByRole('button', { name: 'Back to Chat' });
    const visibleLabel = screen.getByText('Back to Chat');

    expect(backButton).toHaveAttribute('aria-label', 'Back to Chat');
    expect(visibleLabel).not.toHaveAttribute('aria-hidden');
  });
});
