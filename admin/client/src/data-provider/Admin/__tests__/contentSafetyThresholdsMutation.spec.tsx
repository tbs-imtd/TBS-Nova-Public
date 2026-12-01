import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { dataService, QueryKeys } from 'librechat-data-provider';
import type t from 'librechat-data-provider';
import { useAdminUpdateContentSafetyThresholdsMutation } from '../mutations';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getAdminContentSafetyThresholds: jest.fn(),
      updateAdminContentSafetyThresholds: jest.fn(),
    },
  };
});

const allMedium = {
  hate: 'medium',
  sexual: 'medium',
  violence: 'medium',
  selfHarm: 'medium',
} as const;
const previous: t.TAdminContentSafetyThresholdsResponse = {
  thresholds: { unclassified: allMedium, protected_b: allMedium },
  updatedAt: null,
  updatedBy: null,
  updatedByName: null,
  updatedByEmail: null,
};
const saved: t.TAdminContentSafetyThresholdsResponse = {
  thresholds: { unclassified: { ...allMedium, hate: 'low' }, protected_b: allMedium },
  updatedAt: '2026-11-16T12:00:00.000Z',
  updatedBy: 'admin-id',
  updatedByName: 'Admin User',
  updatedByEmail: 'admin@example.com',
};

describe('useAdminUpdateContentSafetyThresholdsMutation', () => {
  const updateMock = dataService.updateAdminContentSafetyThresholds as jest.MockedFunction<
    typeof dataService.updateAdminContentSafetyThresholds
  >;
  const getMock = dataService.getAdminContentSafetyThresholds as jest.MockedFunction<
    typeof dataService.getAdminContentSafetyThresholds
  >;

  it('caches the saved response without refetching the thresholds', async () => {
    updateMock.mockResolvedValue(saved);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData([QueryKeys.adminContentSafetyThresholds], previous);
    const invalidateQueries = jest.spyOn(queryClient, 'invalidateQueries');
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useAdminUpdateContentSafetyThresholdsMutation(), {
      wrapper,
    });
    result.current.mutate({ thresholds: saved.thresholds, expectedUpdatedAt: null });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(updateMock).toHaveBeenCalledWith({
      thresholds: saved.thresholds,
      expectedUpdatedAt: null,
    });
    expect(queryClient.getQueryData([QueryKeys.adminContentSafetyThresholds])).toEqual(saved);
    expect(invalidateQueries).not.toHaveBeenCalled();
    expect(getMock).not.toHaveBeenCalled();
  });
});
