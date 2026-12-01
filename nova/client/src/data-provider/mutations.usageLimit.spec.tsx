import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { dataService, QueryKeys } from 'librechat-data-provider';
import { useApplyUsageLimitAdjustmentMutation } from './mutations';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      applyUsageLimitAdjustment: jest.fn(),
    },
  };
});

const mockApplyUsageLimitAdjustment = dataService.applyUsageLimitAdjustment as jest.Mock;

describe('useApplyUsageLimitAdjustmentMutation', () => {
  it('updates the balance cache and refreshes balance and user data', async () => {
    const balance = {
      usage: 0,
      quota: 50_000_000,
      remaining: 50_000_000,
      usagePercentage: 0,
    };
    mockApplyUsageLimitAdjustment.mockResolvedValue({
      accountType: 'Pro',
      balance,
    });
    const queryClient = new QueryClient({
      defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
    });
    const invalidateQueries = jest.spyOn(queryClient, 'invalidateQueries');
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useApplyUsageLimitAdjustmentMutation(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({
        resetUsage: true,
        upgradeToPro: true,
        justification: 'Need capacity.',
      });
    });

    expect(queryClient.getQueryData([QueryKeys.balance])).toEqual(balance);
    expect(invalidateQueries).toHaveBeenCalledWith([QueryKeys.balance]);
    expect(invalidateQueries).toHaveBeenCalledWith([QueryKeys.usageBreakdown]);
    expect(invalidateQueries).toHaveBeenCalledWith([QueryKeys.user]);
  });
});
