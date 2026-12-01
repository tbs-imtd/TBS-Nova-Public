import React from 'react';
import { dataService, defaultCommandCenterPreferences } from 'librechat-data-provider';
import type {
  CommandCenterResponse,
  CommandCenterJobStatus,
  CommandCenterPreferences,
  CommandCenterJobResponse,
} from 'librechat-data-provider';
import type { ComponentProps, PropsWithChildren } from 'react';
import { act, cleanup, fireEvent, render, screen } from 'test/layout-test-utils';
import type WidgetRenderer from '../Widgets/WidgetRenderer';
import type WidgetGrid from '../Widgets/WidgetGrid';
import CommandCenterPage from '../CommandCenterPage';

let mockJobStatus: CommandCenterJobStatus | null = null;
let mockResponseStatus: CommandCenterJobStatus = 'queued';

function job(status: CommandCenterJobStatus): CommandCenterJobResponse {
  return {
    id: 'job-1',
    type: 'daily_refresh',
    status,
    attempts: 1,
    failureCode: null,
    availableAt: '2026-11-09T12:00:00Z',
    completedAt: status === 'succeeded' ? '2026-11-09T13:00:00Z' : null,
  };
}

const mockDashboard = jest.fn(
  (date: string): { data: CommandCenterResponse; isLoading: false } => ({
    isLoading: false,
    data: {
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
      calendarUpdatedAt: null,
      latestDailyJob: mockJobStatus && date === '2026-11-09' ? job(mockJobStatus) : null,
    },
  }),
);
const mockRunDaily = jest.fn(
  (_date: string, options?: { onSuccess?: (result: CommandCenterJobResponse) => void }) =>
    options?.onSuccess?.(job(mockResponseStatus)),
);

jest.mock('librechat-data-provider', () => {
  const actual =
    jest.requireActual<typeof import('librechat-data-provider')>('librechat-data-provider');
  return { ...actual, dataService: { ...actual.dataService } };
});

jest.mock('~/hooks/AuthContext', () => ({
  AuthContextProvider: ({ children }: PropsWithChildren) => children,
}));
jest.mock('~/hooks', () => ({ useLocalize: () => (key: string) => key }));
jest.mock('~/Providers', () => ({ DEFAULT_PANEL: 'default', requestActivePanel: jest.fn() }));
jest.mock('~/data-provider', () => ({
  useCommandCenterQuery: (date: string) => mockDashboard(date),
  useCommandCenterPreferencesMutation: () => ({ mutate: jest.fn() }),
  useResetCommandCenterPreferencesMutation: () => ({ mutate: jest.fn() }),
  useCreateCommandCenterActionMutation: () => ({ mutate: jest.fn() }),
  useUpdateCommandCenterActionMutation: () => ({ mutate: jest.fn() }),
  useRefreshCommandCenterDailyMutation: (date: string) => ({
    isLoading: false,
    mutate: (_input: undefined, options: Parameters<typeof mockRunDaily>[1]) =>
      mockRunDaily(date, options),
  }),
  useRefreshCommandCenterCalendarMutation: () => ({
    isLoading: false,
    mutate: jest.fn(),
    mutateAsync: jest.fn().mockResolvedValue(undefined),
  }),
}));
jest.mock('../Widgets', () => ({
  resolveGridLayout: (layout: CommandCenterPreferences['layout']) => layout,
  WidgetGallery: () => null,
  WidgetGrid: ({ renderWidget }: Pick<ComponentProps<typeof WidgetGrid>, 'renderWidget'>) =>
    renderWidget('calendar', {
      editMode: false,
      onRemove: jest.fn(),
      onMoveStart: jest.fn(),
      onResizeStart: jest.fn(),
      onKeyboardMove: jest.fn(),
      onKeyboardResize: jest.fn(),
    }),
  WidgetRenderer: ({
    date,
    onCalendarRefresh,
  }: Pick<ComponentProps<typeof WidgetRenderer>, 'date' | 'onCalendarRefresh'>) => (
    <>
      <div data-testid="calendar-date">{date}</div>
      <button onClick={() => onCalendarRefresh('2026-11-12')}>{'Choose another day'}</button>
    </>
  ),
}));

beforeEach(() => {
  jest.useFakeTimers().setSystemTime(new Date('2026-11-10T04:59:30Z'));
  jest.clearAllMocks();
  mockJobStatus = null;
  mockResponseStatus = 'queued';
});

afterEach(() => {
  cleanup();
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it.each([
  ['2026-11-10T04:59:30Z', '2026-11-09', '2026-11-10'],
  ['2026-07-10T03:59:30Z', '2026-07-09', '2026-07-10'],
])('advances Toronto dashboard and calendar dates after midnight at %s', (now, before, after) => {
  jest.setSystemTime(new Date(now));
  render(<CommandCenterPage />);
  expect(screen.getByTestId('calendar-date')).toHaveTextContent(before);

  act(() => jest.advanceTimersByTime(60_000));

  expect(mockDashboard).toHaveBeenCalledWith(after);
  expect(screen.getByTestId('calendar-date')).toHaveTextContent(after);
  fireEvent.click(screen.getByRole('button', { name: 'com_ui_command_center_run_daily_refresh' }));
  expect(mockRunDaily).toHaveBeenCalledWith(after, expect.any(Object));
});

it('uses the new Toronto date for the displayed date and briefing request', async () => {
  const brief = jest.spyOn(dataService, 'getCommandCenterBrief').mockResolvedValue({
    endpoint: 'agents',
    agentId: 'agent-1',
    prompt: 'Fixture briefing',
  });
  render(<CommandCenterPage />);
  act(() => jest.advanceTimersByTime(60_000));
  expect(screen.getByText('Tuesday, November 10, 2026')).toBeInTheDocument();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'com_ui_command_center_brief_me' }));
  });
  expect(brief).toHaveBeenCalledWith('2026-11-10', 'en');
});

it('does not advance the Toronto date at UTC midnight', () => {
  jest.setSystemTime(new Date('2026-11-09T23:59:30Z'));
  render(<CommandCenterPage />);
  act(() => jest.advanceTimersByTime(60_000));
  expect(screen.getByTestId('calendar-date')).toHaveTextContent('2026-11-09');
  expect(mockDashboard).not.toHaveBeenCalledWith('2026-11-10');
});

it('preserves a separately selected calendar day across midnight', async () => {
  render(<CommandCenterPage />);
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Choose another day' }));
  });
  act(() => jest.advanceTimersByTime(60_000));
  expect(mockDashboard).toHaveBeenCalledWith('2026-11-10');
  expect(screen.getByTestId('calendar-date')).toHaveTextContent('2026-11-12');
});

it('updates immediately when the window regains focus after sleep', () => {
  render(<CommandCenterPage />);
  jest.setSystemTime(new Date('2026-11-12T16:00:00Z'));
  fireEvent(window, new Event('focus'));
  expect(screen.getByTestId('calendar-date')).toHaveTextContent('2026-11-12');
});

it('updates on becoming visible and removes the clock resources on unmount', () => {
  const hidden = jest.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  const removeWindowListener = jest.spyOn(window, 'removeEventListener');
  const removeDocumentListener = jest.spyOn(document, 'removeEventListener');
  const timersBefore = jest.getTimerCount();
  const { unmount } = render(<CommandCenterPage />);
  jest.setSystemTime(new Date('2026-11-12T16:00:00Z'));
  fireEvent(document, new Event('visibilitychange'));
  expect(screen.getByTestId('calendar-date')).toHaveTextContent('2026-11-09');
  hidden.mockReturnValue(false);
  fireEvent(document, new Event('visibilitychange'));
  expect(screen.getByTestId('calendar-date')).toHaveTextContent('2026-11-12');
  unmount();
  expect(jest.getTimerCount()).toBe(timersBefore);
  expect(removeWindowListener).toHaveBeenCalledWith('focus', expect.any(Function));
  expect(removeDocumentListener).toHaveBeenCalledWith('visibilitychange', expect.any(Function));
});

it('disables an already completed daily briefing with an accessible explanation until the next day', () => {
  mockJobStatus = 'succeeded';
  render(<CommandCenterPage />);
  const refresh = screen.getByRole('button', { name: 'com_ui_command_center_run_daily_refresh' });
  expect(refresh).toBeDisabled();
  expect(refresh).toHaveAccessibleDescription(
    'com_ui_command_center_daily_refresh_already_completed',
  );
  expect(screen.getByRole('button', { name: 'Choose another day' })).toBeEnabled();
  fireEvent.click(refresh);
  expect(mockRunDaily).not.toHaveBeenCalled();

  act(() => jest.advanceTimersByTime(60_000));
  expect(refresh).toBeEnabled();
  expect(screen.queryByText('com_ui_command_center_daily_refresh_already_completed')).toBeNull();
});

it('announces completion rather than a queued request when the server completed a stale dashboard job', () => {
  mockResponseStatus = 'succeeded';
  render(<CommandCenterPage />);
  fireEvent.click(screen.getByRole('button', { name: 'com_ui_command_center_run_daily_refresh' }));
  expect(screen.getByRole('status')).toHaveTextContent(
    'com_ui_command_center_daily_refresh_already_completed',
  );
  expect(screen.queryByText('com_ui_command_center_daily_refresh_queued')).toBeNull();
});
