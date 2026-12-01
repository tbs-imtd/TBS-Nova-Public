import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient, UseQueryOptions } from '@tanstack/react-query';
import { MutationKeys, QueryKeys, dataService } from 'librechat-data-provider';
import type {
  CommandCenterActionCreate,
  CommandCenterActionPatch,
  CommandCenterCalendarSource,
  CommandCenterPreferences,
  CommandCenterResponse,
} from 'librechat-data-provider';

export function useCommandCenterCalendarSourcesQuery(date: string, enabled: boolean) {
  return useQuery<CommandCenterCalendarSource[]>(
    [QueryKeys.commandCenterCalendarSources, date],
    () => dataService.getCommandCenterCalendarSources(date),
    { enabled, staleTime: 300_000, retry: 1 },
  );
}

export function useCommandCenterQuery(
  date: string,
  options?: UseQueryOptions<CommandCenterResponse>,
) {
  return useQuery<CommandCenterResponse>(
    [QueryKeys.commandCenter, date],
    () => dataService.getCommandCenter(date),
    { staleTime: 60_000, retry: 1, ...options },
  );
}

export function useCommandCenterPreferencesMutation(date: string) {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.updateCommandCenterPreferences],
    (preferences: CommandCenterPreferences) =>
      dataService.updateCommandCenterPreferences(preferences),
    {
      onSuccess: () => queryClient.invalidateQueries([QueryKeys.commandCenter, date]),
    },
  );
}

export function useResetCommandCenterPreferencesMutation(date: string) {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.resetCommandCenterPreferences],
    () => dataService.resetCommandCenterPreferences(),
    {
      onSuccess: () => queryClient.invalidateQueries([QueryKeys.commandCenter, date]),
    },
  );
}

export function useCreateCommandCenterActionMutation(date: string) {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.createCommandCenterAction],
    (action: CommandCenterActionCreate) => dataService.createCommandCenterAction(action),
    {
      onSuccess: () => queryClient.invalidateQueries([QueryKeys.commandCenter, date]),
    },
  );
}

export function useUpdateCommandCenterActionMutation(date: string) {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.updateCommandCenterAction],
    ({ id, patch }: { id: string; patch: CommandCenterActionPatch }) =>
      dataService.updateCommandCenterAction(id, patch),
    {
      onSuccess: () => queryClient.invalidateQueries([QueryKeys.commandCenter, date]),
    },
  );
}

function pollCommandCenterJob(
  id: string,
  date: string,
  queryClient: QueryClient,
  remaining = 40,
  publishDailyStatus = false,
): void {
  window.setTimeout(async () => {
    const job = await dataService.getCommandCenterJob(id).catch(() => null);
    if (!job) return;
    if (publishDailyStatus) {
      queryClient.setQueryData<CommandCenterResponse>([QueryKeys.commandCenter, date], (current) =>
        current ? { ...current, latestDailyJob: job } : current,
      );
    }
    if (job.status === 'succeeded') {
      await queryClient.invalidateQueries([QueryKeys.commandCenter, date]);
      return;
    }
    if (remaining > 0 && !['dead_letter', 'cancelled'].includes(job.status)) {
      pollCommandCenterJob(id, date, queryClient, remaining - 1, publishDailyStatus);
    }
  }, 1500);
}

export function useRefreshCommandCenterDailyMutation(date: string) {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.refreshCommandCenterDaily],
    () => dataService.refreshCommandCenterDaily(date),
    {
      onSuccess: async ({ id }) => {
        await queryClient.invalidateQueries([QueryKeys.commandCenter, date]);
        pollCommandCenterJob(id, date, queryClient, 120, true);
      },
    },
  );
}

export function useRefreshCommandCenterCalendarMutation(date: string) {
  const queryClient = useQueryClient();
  return useMutation(
    [MutationKeys.refreshCommandCenterCalendar],
    (calendarDate: string = date) => dataService.refreshCommandCenterCalendar(calendarDate),
    {
      onSuccess: async (calendar, calendarDate = date) => {
        const queryKey = [QueryKeys.commandCenter, calendarDate];
        await queryClient.cancelQueries(queryKey);
        queryClient.setQueryData<CommandCenterResponse>(queryKey, (current) =>
          current
            ? {
                ...current,
                calendar: calendar.calendar,
                calendarWorkingHours: calendar.calendarWorkingHours,
                calendarUpdatedAt: calendar.calendarUpdatedAt,
              }
            : calendar,
        );
      },
    },
  );
}
