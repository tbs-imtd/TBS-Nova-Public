import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { RecoilRoot } from 'recoil';
import AccountSettings from '../AccountSettings';

const mockOpenLibrary = jest.fn();
let mockCanReplay = true;
let mockBalanceEnabled = false;
let mockBalanceData: {
  usage: number;
  quota: number;
  remaining: number;
  usagePercentage: number;
  usageResetCount?: number;
  usageResetLimit?: number;
  canResetUsage?: boolean;
} | null = null;
let mockUser = {
  name: 'Nova User',
  email: 'nova@example.gc.ca',
  role: 'USER',
  accountType: 'Plus',
};

jest.mock('@librechat/client', () => ({
  Avatar: () => <span data-testid="avatar" />,
  DropdownMenuSeparator: () => <hr />,
  GearIcon: () => <span />,
}));

jest.mock('~/components/Tour', () => ({
  useOnboardingTour: () => ({
    canReplay: mockCanReplay,
    openLibrary: mockOpenLibrary,
  }),
}));

jest.mock('~/components/Chat/Input/Files/MyFilesModal', () => ({
  MyFilesModal: () => null,
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({
    data: { balance: { enabled: mockBalanceEnabled } },
    isError: false,
    isFetching: false,
    isLoading: false,
  }),
  useGetUserBalance: () => ({
    data: mockBalanceData,
    isError: false,
    isFetching: false,
    isLoading: false,
  }),
}));

jest.mock('~/hooks/AuthContext', () => ({
  useAuthContext: () => ({
    user: mockUser,
    isAuthenticated: true,
    logout: jest.fn(),
  }),
}));

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/utils', () => ({
  cn: (...classes: Array<string | false | undefined>) => classes.filter(Boolean).join(' '),
  formatCredits: (value: number) => String(value),
}));

jest.mock('../Settings', () => () => null);
jest.mock('../UsageLimitAdjustmentDialog', () => ({
  __esModule: true,
  default: ({
    open,
    canResetUsage,
    canUpgradeToPro,
  }: {
    open: boolean;
    canResetUsage: boolean;
    canUpgradeToPro: boolean;
  }) =>
    open ? (
      <div
        role="dialog"
        data-can-reset={String(canResetUsage)}
        data-can-upgrade={String(canUpgradeToPro)}
      />
    ) : null,
}));

function renderAccountSettings() {
  return render(
    <MemoryRouter>
      <RecoilRoot>
        <AccountSettings />
      </RecoilRoot>
    </MemoryRouter>,
  );
}

async function openHelpMenu() {
  fireEvent.click(screen.getByTestId('nav-user'));
  fireEvent.click(await screen.findByRole('menuitem', { name: /com_ui_help/ }));
  return screen.findByRole('menuitem', { name: 'com_ui_tour_library_title' });
}

describe('AccountSettings tour replay', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCanReplay = true;
    mockBalanceEnabled = false;
    mockBalanceData = null;
    mockUser = {
      name: 'Nova User',
      email: 'nova@example.gc.ca',
      role: 'USER',
      accountType: 'Plus',
    };
  });

  it('keeps the account button available for opening the replay menu', () => {
    renderAccountSettings();

    expect(screen.getByTestId('nav-user')).not.toHaveAttribute('data-tour-anchor');
    expect(screen.getByTestId('nav-user')).toHaveAttribute('data-tour', 'account-menu');
  });

  it('opens the guided-tour library from Help and lets the menu hierarchy close', async () => {
    renderAccountSettings();
    const replayItem = await openHelpMenu();

    fireEvent.click(replayItem);

    await waitFor(() => expect(mockOpenLibrary).toHaveBeenCalledWith('help'));
    await waitFor(() =>
      expect(screen.getByTestId('nav-user')).toHaveAttribute('aria-expanded', 'false'),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('menuitem', { name: 'com_ui_tour_library_title' }),
      ).not.toBeInTheDocument(),
    );
  });

  it('omits the replay item when the current tour cannot be replayed', async () => {
    mockCanReplay = false;
    renderAccountSettings();

    fireEvent.click(screen.getByTestId('nav-user'));
    fireEvent.click(await screen.findByRole('menuitem', { name: /com_ui_help/ }));

    expect(
      screen.queryByRole('menuitem', { name: 'com_ui_tour_library_title' }),
    ).not.toBeInTheDocument();
  });
});

describe('AccountSettings usage limit adjustment', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockBalanceEnabled = true;
    mockBalanceData = {
      usage: 25,
      quota: 100,
      remaining: 75,
      usagePercentage: 25,
    };
    mockUser = {
      name: 'Nova User',
      email: 'nova@example.gc.ca',
      role: 'USER',
      accountType: 'Plus',
    };
  });

  it('opens the self-service adjustment dialog from the monthly usage section', async () => {
    renderAccountSettings();

    fireEvent.click(screen.getByTestId('nav-user'));
    const usageLimitAdjustment = await screen.findByRole('menuitem', {
      name: /com_ui_usage_limit_adjustment_action/,
    });

    expect(usageLimitAdjustment).toHaveClass('cursor-pointer');
    fireEvent.click(usageLimitAdjustment);

    expect(await screen.findByRole('dialog')).toHaveAttribute('data-can-upgrade', 'true');
  });

  it('passes exhausted monthly reset availability to the adjustment dialog', async () => {
    mockBalanceData = {
      usage: 25,
      quota: 100,
      remaining: 75,
      usagePercentage: 25,
      usageResetCount: 2,
      usageResetLimit: 2,
      canResetUsage: false,
    };
    renderAccountSettings();

    fireEvent.click(screen.getByTestId('nav-user'));
    fireEvent.click(
      await screen.findByRole('menuitem', { name: /com_ui_usage_limit_adjustment_action/ }),
    );

    expect(await screen.findByRole('dialog')).toHaveAttribute('data-can-reset', 'false');
  });
});
