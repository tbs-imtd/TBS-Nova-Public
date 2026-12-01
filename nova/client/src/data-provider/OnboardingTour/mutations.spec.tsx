import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { QueryKeys, dataService } from 'librechat-data-provider';

import type { ReactNode } from 'react';
import type { TOnboardingToursStateResponse } from 'librechat-data-provider';
import { useAcknowledgeOnboardingTourMutation } from './mutations';

jest.mock('librechat-data-provider', () => {
  const actual = jest.requireActual('librechat-data-provider');
  return {
    ...actual,
    dataService: {
      ...actual.dataService,
      acknowledgeOnboardingTour: jest.fn(),
    },
  };
});

const rollout = (tourId: string) => ({
  tourId,
  version: '2026-08-v1',
  autoStart: true,
  allowReplay: true,
});

describe('useAcknowledgeOnboardingTourMutation', () => {
  const acknowledgeMock = dataService.acknowledgeOnboardingTour as jest.MockedFunction<
    typeof dataService.acknowledgeOnboardingTour
  >;

  beforeEach(() => {
    acknowledgeMock.mockReset();
  });

  it('updates only the acknowledged rollout in the plural state cache', async () => {
    const queryClient = new QueryClient();
    const state: TOnboardingToursStateResponse = {
      tours: [
        { config: rollout('nova-primary'), receipt: null, shouldAutoStart: true },
        { config: rollout('skills-library'), receipt: null, shouldAutoStart: true },
      ],
    };
    const receipt = {
      tourId: 'skills-library',
      version: '2026-08-v1',
      outcome: 'dismissed' as const,
      acknowledgedAt: '2026-08-11T12:00:00.000Z',
    };
    queryClient.setQueryData([QueryKeys.onboardingTours], state);
    acknowledgeMock.mockResolvedValue({ receipt });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useAcknowledgeOnboardingTourMutation(), { wrapper });

    act(() => {
      result.current.mutate({
        tourId: receipt.tourId,
        version: receipt.version,
        outcome: receipt.outcome,
      });
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(
      queryClient.getQueryData<TOnboardingToursStateResponse>([QueryKeys.onboardingTours]),
    ).toEqual({
      tours: [
        state.tours[0],
        {
          ...state.tours[1],
          receipt,
          shouldAutoStart: false,
        },
      ],
    });
  });
});
