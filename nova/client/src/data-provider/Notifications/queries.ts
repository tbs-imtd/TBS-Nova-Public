import { useRecoilValue } from 'recoil';
import { QueryKeys, dataService } from 'librechat-data-provider';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type {
  QueryObserverResult,
  UseInfiniteQueryOptions,
  UseQueryOptions,
} from '@tanstack/react-query';
import type t from 'librechat-data-provider';
import store from '~/store';

export const useNotificationsQuery = (
  params: t.NotificationsQueryParams = {},
  config?: UseQueryOptions<t.TNotificationsResponse>,
): QueryObserverResult<t.TNotificationsResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TNotificationsResponse>(
    [QueryKeys.notifications, params],
    () => dataService.getNotifications(params),
    {
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 30000,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export const useNotificationsInfiniteQuery = (
  params: Omit<t.NotificationsQueryParams, 'cursor'> = {},
  config?: UseInfiniteQueryOptions<t.TNotificationsResponse, unknown>,
) => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useInfiniteQuery<t.TNotificationsResponse>({
    queryKey: [QueryKeys.notifications, params],
    queryFn: ({ pageParam }) =>
      dataService.getNotifications({
        ...params,
        cursor: pageParam?.toString(),
      }),
    getNextPageParam: (lastPage) => lastPage?.nextCursor ?? undefined,
    staleTime: 30000,
    keepPreviousData: true,
    ...config,
    enabled: (config?.enabled ?? true) === true && queriesEnabled,
  });
};

export const useNotificationUnreadCountQuery = (
  config?: UseQueryOptions<t.TNotificationUnreadCountResponse>,
): QueryObserverResult<t.TNotificationUnreadCountResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TNotificationUnreadCountResponse>(
    [QueryKeys.notificationUnreadCount],
    () => dataService.getNotificationUnreadCount(),
    {
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 30000,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

export function useNotificationMediaSession(enabled: boolean) {
  const user = useRecoilValue(store.user);
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);
  return useQuery(
    [QueryKeys.notificationMediaSession, user?.id],
    dataService.prepareNotificationMedia,
    {
      enabled: enabled && queriesEnabled,
      staleTime: 60000,
      refetchInterval: 120000,
      retry: 1,
    },
  );
}

export function useNotificationCapabilitiesQuery() {
  return useQuery([QueryKeys.notificationCapabilities], dataService.getNotificationCapabilities, {
    staleTime: 60000,
    retry: false,
  });
}

export function useAutomaticReleaseQuery(userId: string, authenticated: boolean) {
  return useQuery([QueryKeys.automaticRelease, userId], dataService.getAutomaticRelease, {
    enabled: authenticated && !!userId,
    staleTime: Infinity,
    cacheTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
  });
}
