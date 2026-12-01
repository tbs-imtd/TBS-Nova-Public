import { useRecoilValue } from 'recoil';
import { QueryKeys, dataService } from 'librechat-data-provider';
import { useQuery } from '@tanstack/react-query';
import type { QueryObserverResult, UseQueryOptions } from '@tanstack/react-query';
import type t from 'librechat-data-provider';
import store from '~/store';

export const useGetModelMetadataQuery = (
  config?: UseQueryOptions<t.TModelMetadataResponse>,
): QueryObserverResult<t.TModelMetadataResponse> => {
  const queriesEnabled = useRecoilValue<boolean>(store.queriesEnabled);

  return useQuery<t.TModelMetadataResponse>(
    [QueryKeys.modelMetadata],
    () => dataService.getModelMetadata(),
    {
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      refetchOnMount: true,
      staleTime: 5 * 60 * 1000, // 5 minutes
      ...config,
      enabled: (config?.enabled ?? true) === true && queriesEnabled,
    },
  );
};
