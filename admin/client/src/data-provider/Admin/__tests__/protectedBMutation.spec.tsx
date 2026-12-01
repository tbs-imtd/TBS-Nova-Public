import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { dataService, QueryKeys } from 'librechat-data-provider';
import type t from 'librechat-data-provider';
import { useAdminUpdateProtectedBMutation } from '../mutations';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: { ...actual.dataService, updateAdminProtectedB: jest.fn() },
  };
});

const saved: t.TAdminClassificationPoliciesResponse = {
  policies: {
    protected_b: {
      enabled: true,
      allowedModels: { azureOpenAI: ['mini'] },
      allowedTools: [],
      allowActions: false,
      defaultAgentId: null,
    },
    unclassified: {
      enabled: true,
      allowedModels: {},
      allowedTools: [],
      allowActions: true,
      defaultAgentId: null,
    },
  },
  cabinetConfidenceCaveatEnabled: false,
  updatedAt: '2026-11-26T12:00:00.000Z',
  updatedBy: 'admin-id',
  updatedByName: 'Admin User',
  updatedByEmail: 'admin@example.com',
  availableModels: {},
  availableTools: [],
};

describe('useAdminUpdateProtectedBMutation', () => {
  it('refreshes reviewer eligibility as soon as a classification policy is saved', async () => {
    const updateMock = dataService.updateAdminProtectedB as jest.MockedFunction<
      typeof dataService.updateAdminProtectedB
    >;
    updateMock.mockResolvedValue(saved);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateQueries = jest.spyOn(queryClient, 'invalidateQueries');
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );

    const { result } = renderHook(() => useAdminUpdateProtectedBMutation(), { wrapper });
    result.current.mutate({ policies: saved.policies });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    // Enabling Protected B or granting a model can change its reviewer picker.
    expect(invalidateQueries).toHaveBeenCalledWith([QueryKeys.adminGuardrailReviewerModels]);
  });
});
