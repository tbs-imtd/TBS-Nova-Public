import React from 'react';
import { RecoilRoot, useSetRecoilState } from 'recoil';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { dataService } from 'librechat-data-provider';
import type t from 'librechat-data-provider';
import { useGetBannerQuery } from './Misc/queries';
import { useGetEndpointsQuery } from './Endpoints/queries';
import store from '~/store';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getBanner: jest.fn(),
      getAIEndpoints: jest.fn(),
    },
  };
});

const createWrapper = () => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <QueryClientProvider client={queryClient}>
        <RecoilRoot>{children}</RecoilRoot>
      </QueryClientProvider>
    );
  };
};

describe('authentication query gating', () => {
  const getBannerMock = dataService.getBanner as jest.MockedFunction<typeof dataService.getBanner>;
  const getAIEndpointsMock = dataService.getAIEndpoints as jest.MockedFunction<
    typeof dataService.getAIEndpoints
  >;

  beforeEach(() => {
    getBannerMock.mockReset();
    getAIEndpointsMock.mockReset();
  });

  it('does not request protected endpoints before authentication hydration', async () => {
    renderHook(() => useGetEndpointsQuery(), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(getAIEndpointsMock).not.toHaveBeenCalled();
    });
  });

  it('continues to request the public banner before authentication', async () => {
    getBannerMock.mockResolvedValue({} as t.TBannerResponse);

    renderHook(() => useGetBannerQuery(), { wrapper: createWrapper() });

    await waitFor(() => {
      expect(getBannerMock).toHaveBeenCalledTimes(1);
    });
  });

  it('fetches the authenticated banner under a separate cache key', async () => {
    getBannerMock.mockResolvedValue({} as t.TBannerResponse);

    const { result } = renderHook(
      () => {
        useGetBannerQuery();
        return useSetRecoilState(store.queriesEnabled);
      },
      { wrapper: createWrapper() },
    );

    await waitFor(() => {
      expect(getBannerMock).toHaveBeenCalledTimes(1);
    });

    act(() => {
      result.current(true);
    });

    await waitFor(() => {
      expect(getBannerMock).toHaveBeenCalledTimes(2);
    });
  });
});
