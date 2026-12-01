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
