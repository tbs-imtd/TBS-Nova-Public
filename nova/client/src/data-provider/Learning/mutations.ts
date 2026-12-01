import { useMutation, useQueryClient } from '@tanstack/react-query';
import { dataService, MutationKeys, QueryKeys } from 'librechat-data-provider';
import type { UseMutationResult } from '@tanstack/react-query';
import type {
  TApplyLearningProgressOperationsRequest,
  TLearningEventRequest,
  TLearningEventResponse,
  TLearningProgressResponse,
  TMigrateLearningProgressV1Request,
  TResetLearningProgressRequest,
} from 'librechat-data-provider';
import { getLearningProgressQueryKey } from './queries';

export const useRecordLearningEventMutation = (): UseMutationResult<
  TLearningEventResponse,
  unknown,
  TLearningEventRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation([MutationKeys.recordLearningEvent], {
    mutationFn: (payload: TLearningEventRequest) => dataService.recordLearningEvent(payload),
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.learningSummary]);
    },
  });
};

export const useApplyLearningProgressOperationsMutation = (
  userId: string | null,
): UseMutationResult<
  TLearningProgressResponse,
  unknown,
  TApplyLearningProgressOperationsRequest,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation([MutationKeys.syncLearningProgress, userId], {
    mutationFn: (payload: TApplyLearningProgressOperationsRequest) =>
      dataService.applyLearningProgressOperations(payload),
    onSuccess: (data) => {
      queryClient.setQueryData(getLearningProgressQueryKey(userId), data);
    },
  });
};

export const useResetLearningProgressMutation = (userId: string | null) => {
  const queryClient = useQueryClient();
  return useMutation<TLearningProgressResponse, unknown, TResetLearningProgressRequest>({
    mutationFn: dataService.resetLearningProgress,
    onSuccess: (data) => queryClient.setQueryData(getLearningProgressQueryKey(userId), data),
  });
};

export const useMigrateLearningProgressV1Mutation = (userId: string | null) => {
  const queryClient = useQueryClient();
  return useMutation<TLearningProgressResponse, unknown, TMigrateLearningProgressV1Request>({
    mutationFn: dataService.migrateLearningProgressV1,
    onSuccess: (data) => queryClient.setQueryData(getLearningProgressQueryKey(userId), data),
  });
};
