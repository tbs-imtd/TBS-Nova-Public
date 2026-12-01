import { useRecoilValue } from 'recoil';
import { useQuery } from '@tanstack/react-query';
import { QueryKeys, dataService } from 'librechat-data-provider';
import type { GuardrailMonitoringParams, GuardrailEventsParams } from 'librechat-data-provider';
import store from '~/store';

export function useGuardrailMonitoringQuery(params: GuardrailMonitoringParams) {
  const enabled = useRecoilValue(store.queriesEnabled);
  return useQuery(
    [QueryKeys.adminGuardrails, params],
    ({ signal }) => dataService.getAdminGuardrails(params, signal),
    {
      enabled,
      staleTime: 30000,
      retry: false,
    },
  );
}

export function useGuardrailEventsQuery(params: GuardrailEventsParams | null) {
  const enabled = useRecoilValue(store.queriesEnabled);
  return useQuery(
    [QueryKeys.adminGuardrailEvents, params],
    ({ signal }) => {
      if (!params) throw new Error('No user selected');
      return dataService.getAdminGuardrailEvents(params, signal);
    },
    { enabled: enabled && params !== null, staleTime: 30000, retry: false },
  );
}
