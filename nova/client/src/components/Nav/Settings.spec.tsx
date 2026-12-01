import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RecoilRoot } from 'recoil';
import Settings from './LegacySettings';

const mockUseGetStartupConfig = jest.fn();

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => mockUseGetStartupConfig(),
  useGetEndpointsQuery: () => ({ data: {} }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
  useAuthContext: () => ({ user: { role: 'USER' } }),
  useGetAgentsConfig: () => ({ agentsConfig: undefined }),
  useAgentCapabilities: () => ({ skillsEnabled: false }),
  useHasAccess: () => false,
}));

jest.mock('~/hooks/usePersonalizationAccess', () => ({
  __esModule: true,
  default: () => ({
    hasMemoryOptOut: false,
    hasAnyPersonalizationFeature: false,
  }),
}));

jest.mock('@librechat/client', () => ({
  ...jest.requireActual('@librechat/client'),
  GearIcon: () => <span aria-hidden="true" />,
  DataIcon: () => <span aria-hidden="true" />,
  UserIcon: () => <span aria-hidden="true" />,
  SpeechIcon: () => <span aria-hidden="true" />,
  PersonalizationIcon: () => <span aria-hidden="true" />,
  useMediaQuery: () => false,
}));

jest.mock('./SettingsTabs', () => ({
  General: () => <div data-testid="general-panel" />,
  Chat: () => <div data-testid="chat-panel" />,
  Commands: () => <div data-testid="commands-panel" />,
  Speech: () => <div data-testid="speech-panel" />,
  Personalization: () => <div data-testid="personalization-panel" />,
  Data: () => <div data-testid="data-panel" />,
  Balance: () => <div data-testid="balance-panel" />,
  Admin: () => <div data-testid="admin-panel" />,
  Account: () => <div data-testid="account-panel" />,
  About: () => <div data-testid="about-panel" />,
}));

function renderSettings() {
  return render(
    <RecoilRoot>
      <Settings open={true} onOpenChange={jest.fn()} />
    </RecoilRoot>,
  );
}

beforeEach(() => {
  mockUseGetStartupConfig.mockReturnValue({ data: {} });
});

describe('Settings', () => {
  it('shows the About tab while startup config is loading', () => {
    mockUseGetStartupConfig.mockReturnValue({ data: undefined });

    renderSettings();

    expect(screen.getByText('com_nav_setting_about')).toBeInTheDocument();
  });

  it('hides the About tab only when buildInfo is explicitly disabled', () => {
    mockUseGetStartupConfig.mockReturnValue({ data: { interface: { buildInfo: false } } });

    renderSettings();

    expect(screen.queryByText('com_nav_setting_about')).not.toBeInTheDocument();
  });

  it('resets the active tab when loaded config disables About', async () => {
    const user = userEvent.setup();
    const { rerender } = renderSettings();

    const aboutTab = screen.getByRole('tab', { name: 'com_nav_setting_about' });
    await user.click(aboutTab);
    expect(aboutTab).toHaveAttribute('aria-selected', 'true');

    mockUseGetStartupConfig.mockReturnValue({ data: { interface: { buildInfo: false } } });
    rerender(
      <RecoilRoot>
        <Settings open={true} onOpenChange={jest.fn()} />
      </RecoilRoot>,
    );

    await waitFor(() => {
      expect(screen.queryByRole('tab', { name: 'com_nav_setting_about' })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: 'com_nav_setting_general' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});
