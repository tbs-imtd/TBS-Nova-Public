import { useMutation, useQueryClient } from '@tanstack/react-query';
import { dataService, QueryKeys } from 'librechat-data-provider';
import type { UseMutationResult } from '@tanstack/react-query';
import type t from 'librechat-data-provider';

export const useMarkNotificationReadMutation = (): UseMutationResult<
  t.TMarkNotificationReadResponse,
  unknown,
  string,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation((notificationId: string) => dataService.markNotificationRead(notificationId), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.notifications]);
      queryClient.invalidateQueries([QueryKeys.notificationUnreadCount]);
    },
  });
};

export const useMarkAllNotificationsReadMutation = (): UseMutationResult<
  t.TMarkAllNotificationsReadResponse,
  unknown,
  void,
  unknown
> => {
  const queryClient = useQueryClient();

  return useMutation(() => dataService.markAllNotificationsRead(), {
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.notifications]);
      queryClient.invalidateQueries([QueryKeys.notificationUnreadCount]);
    },
  });
};

export function useClaimAutomaticReleaseMutation() {
  return useMutation(dataService.claimAutomaticRelease);
}
export function useRenewAutomaticReleaseMutation() {
  return useMutation(dataService.renewAutomaticRelease);
}
export function useReleaseAutomaticReleaseMutation() {
  return useMutation(dataService.releaseAutomaticRelease);
}
export function useAcknowledgeReleaseMutation() {
  const queryClient = useQueryClient();
  return useMutation(dataService.acknowledgeRelease, {
    retry: 2,
    onSuccess: () => {
      queryClient.invalidateQueries([QueryKeys.automaticRelease]);
    },
  });
}
