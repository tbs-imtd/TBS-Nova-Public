import { useQuery } from '@tanstack/react-query';
import { QueryKeys, dataService } from 'librechat-data-provider';

import type { UseQueryOptions, UseQueryResult } from '@tanstack/react-query';
import type { TOnboardingToursStateResponse } from 'librechat-data-provider';

export const useOnboardingToursStateQuery = (
  config?: UseQueryOptions<TOnboardingToursStateResponse, Error>,
): UseQueryResult<TOnboardingToursStateResponse, Error> =>
  useQuery<TOnboardingToursStateResponse, Error>(
    [QueryKeys.onboardingTours],
    () => dataService.getOnboardingToursState(),
    {
      retry: false,
      refetchOnMount: 'always',
      refetchOnReconnect: false,
      refetchOnWindowFocus: false,
      ...config,
    },
  );

export const useOnboardingTourStateQuery = useOnboardingToursStateQuery;
