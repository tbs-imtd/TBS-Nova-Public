import { useRecoilValue } from 'recoil';
import { useQuery } from '@tanstack/react-query';
import { dataService, QueryKeys } from 'librechat-data-provider';
import type { QueryObserverResult, UseQueryOptions } from '@tanstack/react-query';
import type {
  TLearningProgressResponse,
  TLearningSummaryQuery,
  TLearningSummaryResponse,
} from 'librechat-data-provider';
import store from '~/store';

export const getLearningProgressQueryKey = (userId: string | null) =>
  [QueryKeys.learningProgress, userId] as const;

export const getLearningProgressQueryRetryDelay = (attempt: number): number =>
  Math.min(1_000 * 2 ** Math.max(0, attempt), 30_000);

export const useLearningProgressQuery = (
  userId: string | null,
  config?: UseQueryOptions<TLearningProgressResponse>,
): QueryObserverResult<TLearningProgressResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<TLearningProgressResponse>(
    getLearningProgressQueryKey(userId),
    () => dataService.getLearningProgress(),
    {
      staleTime: 60000,
      refetchOnWindowFocus: false,
      retry: true,
      retryDelay: getLearningProgressQueryRetryDelay,
      ...config,
      enabled: userId != null && (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useLearningSummaryQuery = (
  params: TLearningSummaryQuery = {},
  config?: UseQueryOptions<TLearningSummaryResponse>,
): QueryObserverResult<TLearningSummaryResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<TLearningSummaryResponse>(
    [QueryKeys.learningSummary, params],
    () => dataService.getLearningSummary(params),
    {
      staleTime: 60000,
      refetchOnWindowFocus: true,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};
