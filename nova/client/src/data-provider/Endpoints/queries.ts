import { useRecoilValue } from 'recoil';
import { QueryKeys, dataService } from 'librechat-data-provider';
import { useQuery } from '@tanstack/react-query';
import type {
  QueryClient,
  QueryKey,
  QueryObserverResult,
  UseQueryOptions,
} from '@tanstack/react-query';
import type t from 'librechat-data-provider';
import store from '~/store';

export const useGetEndpointsQuery = <TData = t.TEndpointsConfig>(
  config?: UseQueryOptions<t.TEndpointsConfig, unknown, TData>,
): QueryObserverResult<TData> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);
  return useQuery<t.TEndpointsConfig, unknown, TData>(
    [QueryKeys.endpoints],
    () => dataService.getAIEndpoints(),
    {
      staleTime: Infinity,
      refetchOnWindowFocus: 'always',
      refetchOnReconnect: 'always',
      refetchOnMount: false,
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};

/**
 * Auth-aware query key so unauthenticated (login page) and authenticated
 * (chat page) configs are cached independently, preventing stale
 * unauthenticated config from persisting after login.
 */
export const startupConfigKey = (isAuthenticated: boolean, context?: t.StartupConfigContext) =>
  [QueryKeys.startupConfig, isAuthenticated, context ?? 'default'] as const;

const startupConfigContextMatches = (
  queryKey: QueryKey,
  context: t.StartupConfigContext | 'default',
): boolean =>
  Array.isArray(queryKey) &&
  queryKey[0] === QueryKeys.startupConfig &&
  (queryKey[2] == null || queryKey[2] === context);

export const getStartupConfigQueryData = (
  queryClient: QueryClient,
  options?: { context?: t.StartupConfigContext; isAuthenticated?: boolean },
): t.TStartupConfig | undefined => {
  const context = options?.context ?? 'default';

  if (options?.isAuthenticated != null) {
    const keyedConfig = queryClient.getQueryData<t.TStartupConfig>(
      startupConfigKey(options.isAuthenticated, options.context),
    );
    if (keyedConfig != null) {
      return keyedConfig;
    }
  }

  const authenticatedConfig = queryClient.getQueryData<t.TStartupConfig>(
    startupConfigKey(true, options?.context),
  );
  if (authenticatedConfig != null) {
    return authenticatedConfig;
  }

  const cachedConfigs = queryClient.getQueriesData<t.TStartupConfig>({
    queryKey: [QueryKeys.startupConfig],
  });
  const authenticatedEntry = cachedConfigs.find(
    ([queryKey, data]) =>
      data != null && startupConfigContextMatches(queryKey, context) && queryKey[1] === true,
  );
  if (authenticatedEntry?.[1] != null) {
    return authenticatedEntry[1];
  }

  return cachedConfigs.find(
    ([queryKey, data]) => data != null && startupConfigContextMatches(queryKey, context),
  )?.[1];
};

export const useGetStartupConfig = (
  config?: UseQueryOptions<t.TStartupConfig>,
  options?: {
    context?: t.StartupConfigContext;
    bypassQueryGate?: boolean;
    isAuthenticated?: boolean;
  },
): QueryObserverResult<t.TStartupConfig> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);
  const user = useRecoilValue<t.TUser | undefined>(store.user);
  const isAuthenticated = options?.isAuthenticated ?? !!user;
  return useQuery<t.TStartupConfig>(
    startupConfigKey(isAuthenticated, options?.context),
    () => dataService.getStartupConfig({ context: options?.context }),
    {
      staleTime: Infinity,
      refetchOnWindowFocus: 'always',
      refetchOnReconnect: 'always',
      refetchOnMount: false,
      ...config,
      enabled:
        (config?.enabled ?? true) === true && (queriesEnabled || options?.bypassQueryGate === true),
    },
  );
};

export const useGetSharedStartupConfig = (
  shareId?: string,
  config?: UseQueryOptions<t.TSharedLinkStartupConfig>,
): QueryObserverResult<t.TSharedLinkStartupConfig> => {
  return useQuery<t.TSharedLinkStartupConfig>(
    [QueryKeys.sharedStartupConfig, shareId],
    () => dataService.getSharedStartupConfig(shareId ?? ''),
    {
      staleTime: Infinity,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: false,
      ...config,
      enabled: Boolean(shareId) && (config?.enabled ?? true) === true,
    },
  );
};

export const useTokenConfigQuery = (
  config?: UseQueryOptions<t.TTokenConfigMap>,
): QueryObserverResult<t.TTokenConfigMap> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);
  return useQuery<t.TTokenConfigMap>([QueryKeys.tokenConfig], () => dataService.getTokenConfig(), {
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    refetchOnMount: false,
    ...config,
    enabled: (config?.enabled ?? true) === true && queriesEnabled,
  });
};

export const useContextProjectionQuery = (
  params: t.TContextProjectionRequest | null,
  config?: UseQueryOptions<t.TContextUsageEvent | null>,
): QueryObserverResult<t.TContextUsageEvent | null> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);
  return useQuery<t.TContextUsageEvent | null>(
    [
      QueryKeys.contextProjection,
      params?.conversationId,
      params?.messageId,
      params?.endpoint,
      params?.model,
      params?.agentId,
      params?.maxContextTokens,
      params?.revision,
    ],
    () => dataService.getContextProjection(params as t.TContextProjectionRequest),
    {
      staleTime: 30 * 1000,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      refetchOnMount: true,
      ...config,
      enabled: params != null && (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};
