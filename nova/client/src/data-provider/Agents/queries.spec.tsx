import React from 'react';
import { renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { dataService } from 'librechat-data-provider';
import type t from 'librechat-data-provider';
import { useGetAgentByIdQuery } from './queries';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      getAgentById: jest.fn(),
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
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
};

describe('useGetAgentByIdQuery', () => {
  const getAgentByIdMock = dataService.getAgentById as jest.MockedFunction<
    typeof dataService.getAgentById
  >;

  beforeEach(() => {
    getAgentByIdMock.mockReset();
  });

  it('does not fetch endpoint/model ephemeral agent ids even when callers enable it', async () => {
    renderHook(() => useGetAgentByIdQuery('azureOpenAI__gpt-5.4', { enabled: true }), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(getAgentByIdMock).not.toHaveBeenCalled();
    });
  });

  it('continues to fetch the legacy Nova agent by ID for existing conversations', async () => {
    getAgentByIdMock.mockResolvedValue({ id: 'agent_NOVA_v1_2026' } as t.Agent);

    renderHook(() => useGetAgentByIdQuery('agent_NOVA_v1_2026', { enabled: true }), {
      wrapper: createWrapper(),
    });

    await waitFor(() => {
      expect(getAgentByIdMock).toHaveBeenCalledWith({ agent_id: 'agent_NOVA_v1_2026' });
    });
  });
});
