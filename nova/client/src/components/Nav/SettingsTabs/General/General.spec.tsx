import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import type { ButtonHTMLAttributes } from 'react';
import General from './General';

const mockOpenLibrary = jest.fn();
let mockCanReplay = true;

jest.mock('@librechat/client', () => ({
  Button: ({
    children,
    variant: _variant,
    ...props
  }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: string }) => (
    <button {...props}>{children}</button>
  ),
  Dropdown: () => <div />,
  ThemeSelector: () => <div />,
  useTheme: () => ({ theme: 'system', setTheme: jest.fn() }),
  useToastContext: () => ({ showToast: jest.fn() }),
}));

jest.mock('~/components/Tour', () => ({
  useOnboardingTour: () => ({
    canReplay: mockCanReplay,
    openLibrary: mockOpenLibrary,
  }),
}));

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: () => ({ data: { modelSpecs: { list: [] } } }),
  useUpdateUserPreferencesMutation: () => ({ mutate: jest.fn(), isLoading: false }),
}));

jest.mock('~/hooks', () => ({
  useAgentsMap: () => ({}),
  useAuthContext: () => ({ user: null, isAuthenticated: true }),
  useLocalize: () => (key: string) => key,
}));

jest.mock('~/Providers', () => ({
  useAgentsMapContext: () => ({}),
  useAssistantsMapContext: () => ({}),
}));

jest.mock('~/utils', () => ({
  getNewChatDefaultLabel: () => 'Default chat',
}));

jest.mock('./ArchivedChats', () => () => <div />);
jest.mock('../ToggleSwitch', () => () => <div />);

describe('General tour replay', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCanReplay = true;
  });

  it('closes Settings before opening the guided-tour library', async () => {
    const onOpenChange = jest.fn();
    render(
      <RecoilRoot>
        <General onOpenChange={onOpenChange} />
      </RecoilRoot>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'com_ui_tour_library_open' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    await waitFor(() => expect(mockOpenLibrary).toHaveBeenCalledWith('settings'));
    expect(onOpenChange.mock.invocationCallOrder[0]).toBeLessThan(
      mockOpenLibrary.mock.invocationCallOrder[0],
    );
  });

  it('hides replay when the current tour cannot be replayed', () => {
    mockCanReplay = false;

    render(
      <RecoilRoot>
        <General onOpenChange={jest.fn()} />
      </RecoilRoot>,
    );

    expect(
      screen.queryByRole('button', { name: 'com_ui_tour_library_open' }),
    ).not.toBeInTheDocument();
  });
});
