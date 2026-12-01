import React from 'react';
import { renderHook } from '@testing-library/react';
import useLowCreditsCheck from '../useLowCreditsCheck';

jest.mock('~/data-provider', () => ({
  useGetStartupConfig: jest.fn(),
  useGetUserBalance: jest.fn(),
}));

jest.mock('~/hooks/AuthContext', () => ({
  AuthContext: jest.requireActual<typeof import('react')>('react').createContext(undefined),
}));

const mockUseGetStartupConfig = jest.requireMock('~/data-provider').useGetStartupConfig;
const mockUseGetUserBalance = jest.requireMock('~/data-provider').useGetUserBalance;
const mockAuthContext = jest.requireMock('~/hooks/AuthContext').AuthContext as React.Context<
  { isAuthenticated: boolean } | undefined
>;

function createAuthWrapper(isAuthenticated: boolean) {
  const AuthProvider = mockAuthContext.Provider;

  return function AuthWrapper({ children }: { children: React.ReactNode }) {
    return React.createElement(AuthProvider, { value: { isAuthenticated } }, children);
  };
}

describe('useLowCreditsCheck', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockUseGetStartupConfig.mockReturnValue({ data: { balance: { enabled: true } } });
  });

  it('returns defaults when no balance data is available', () => {
    mockUseGetUserBalance.mockReturnValue({ data: undefined });

    const { result } = renderHook(() => useLowCreditsCheck(), {
      wrapper: createAuthWrapper(true),
    });

    expect(result.current.isLowCredits).toBe(false);
    expect(result.current.isVeryLowCredits).toBe(false);
    expect(result.current.usagePercentage).toBe(0);
  });

  it('flags high usage at 80% or more', () => {
    mockUseGetUserBalance.mockReturnValue({
      data: { usage: 800, quota: 1000, usagePercentage: 80 },
    });

    const { result } = renderHook(() => useLowCreditsCheck(), {
      wrapper: createAuthWrapper(true),
    });

    expect(result.current.isLowCredits).toBe(true);
    expect(result.current.isVeryLowCredits).toBe(false);
    expect(result.current.usagePercentage).toBe(80);
  });

  it('flags very high usage at 90% or more when percentage is missing', () => {
    mockUseGetUserBalance.mockReturnValue({
      data: { usage: 9, quota: 10 },
    });

    const { result } = renderHook(() => useLowCreditsCheck(), {
      wrapper: createAuthWrapper(true),
    });

    expect(result.current.isLowCredits).toBe(true);
    expect(result.current.isVeryLowCredits).toBe(true);
    expect(result.current.usagePercentage).toBe(90);
  });

  it('does not fetch user balance when rendered without an auth provider', () => {
    mockUseGetUserBalance.mockReturnValue({ data: undefined });

    const { result } = renderHook(() => useLowCreditsCheck());

    expect(mockUseGetUserBalance).toHaveBeenCalledWith({ enabled: false });
    expect(result.current.isLowCredits).toBe(false);
    expect(result.current.isVeryLowCredits).toBe(false);
    expect(result.current.usagePercentage).toBe(0);
  });
});
