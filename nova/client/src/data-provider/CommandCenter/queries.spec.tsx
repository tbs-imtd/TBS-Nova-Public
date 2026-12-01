import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { QueryKeys, dataService, defaultCommandCenterPreferences } from 'librechat-data-provider';
import type { CommandCenterResponse } from 'librechat-data-provider';
import type { ReactNode } from 'react';
import { useCommandCenterQuery, useRefreshCommandCenterCalendarMutation } from './queries';

jest.mock('librechat-data-provider', () => {
  const actual =
    jest.requireActual<typeof import('librechat-data-provider')>('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});

function dashboard(date: string): CommandCenterResponse {
  return {
    date,
    firstName: 'Test',
    connectionState: 'connected',
    connectionReason: null,
    preferences: defaultCommandCenterPreferences,
    yesterday: null,
    yesterdayMetrics: [],
    actions: [],
    calendar: [],
    calendarWorkingHours: null,
    deadlines: [],
    inBrief: [],
    generatedAt: null,
    calendarUpdatedAt: `${date}T12:00:00.000Z`,
    latestDailyJob: null,
  };
}

it('preserves the selected calendar across base-date invalidations and selected-date refetches', async () => {
  const baseDate = '2026-09-02';
  const selectedDate = '2026-09-09';
  const base = dashboard(baseDate);
  const selected = dashboard(selectedDate);
  const refresh = jest
    .spyOn(dataService, 'refreshCommandCenterCalendar')
    .mockResolvedValue(selected);
  const getDashboard = jest
    .spyOn(dataService, 'getCommandCenter')
    .mockImplementation(async (date) => (date === baseDate ? base : selected));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData([QueryKeys.commandCenter, baseDate], base);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result, rerender, unmount } = renderHook(
    ({ date }) => ({
      calendar: useCommandCenterQuery(date),
      refresh: useRefreshCommandCenterCalendarMutation(baseDate),
    }),
    { wrapper, initialProps: { date: baseDate } },
  );
  try {
    await act(async () => {
      await result.current.refresh.mutateAsync(selectedDate);
    });
    expect(refresh).toHaveBeenCalledWith(selectedDate);
    expect(client.getQueryData([QueryKeys.commandCenter, baseDate])).toEqual(base);
    rerender({ date: selectedDate });
    await waitFor(() => expect(result.current.calendar.data).toEqual(selected));
    await act(async () => {
      await client.invalidateQueries([QueryKeys.commandCenter, baseDate]);
    });
    expect(result.current.calendar.data).toEqual(selected);
    await act(async () => {
      await result.current.calendar.refetch();
    });
    expect(getDashboard).toHaveBeenLastCalledWith(selectedDate);
    expect(result.current.calendar.data).toEqual(selected);
  } finally {
    unmount();
    client.clear();
    refresh.mockRestore();
    getDashboard.mockRestore();
  }
});
