import { useState } from 'react';
import type { ComponentProps } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import OutlookCalendarWidget from '../OutlookCalendarWidget';

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: { 0?: string | number; 1?: string | number }) =>
    ({
      com_ui_command_center_calendar_busy: 'Busy',
      com_ui_command_center_calendar_tentative: 'Tentative',
      com_ui_command_center_calendar_oof: 'Out of office',
      com_ui_command_center_calendar_free: 'Free',
      com_ui_command_center_calendar_accepted: 'Accepted',
      com_ui_command_center_calendar_all_day: 'All day',
      com_ui_command_center_calendar_when: 'When',
      com_ui_command_center_calendar_status: 'Status',
      com_ui_command_center_calendar_location: 'Location',
      com_ui_command_center_calendar_join_teams: 'Join Teams meeting',
      com_ui_command_center_calendar_timeline: 'Calendar timeline',
      com_ui_command_center_calendar_conflict: 'Conflict',
      com_ui_command_center_calendar_minutes: 'min',
      com_ui_command_center_calendar_today_summary: `Today · ${values?.[0]} events, ${values?.[1]} conflicts`,
      com_ui_command_center_day: 'Day',
      com_ui_command_center_week: 'Week',
      com_ui_command_center_refresh_calendar: 'Refresh calendar',
      com_ui_command_center_calendar_previous_day: 'Previous day',
      com_ui_command_center_calendar_next_day: 'Next day',
      com_ui_command_center_calendar_previous_week: 'Previous week',
      com_ui_command_center_calendar_next_week: 'Next week',
    })[key] ?? key,
}));

const event = {
  id: 'event-1',
  title: 'Architecture review',
  start: '2026-09-02T13:00:00.000Z',
  end: '2026-09-02T14:00:00.000Z',
  isAllDay: false,
  isPrivate: false,
  location: 'Room 100',
  joinUrl: 'https://teams.microsoft.com/l/meetup-join/test',
  showAs: 'busy' as const,
  responseStatus: 'accepted' as const,
  isCancelled: false,
  conflict: false,
};

function NavigableCalendar(props: ComponentProps<typeof OutlookCalendarWidget>) {
  const [date, setDate] = useState(props.date);
  return (
    <OutlookCalendarWidget
      {...props}
      date={date}
      onRefresh={async (requestedDate) => {
        await props.onRefresh(requestedDate);
        setDate(requestedDate);
      }}
    />
  );
}

describe('OutlookCalendarWidget', () => {
  it('shows a shared hour axis in week view', () => {
    render(
      <OutlookCalendarWidget
        date="2026-09-02"
        events={[]}
        workingHours={null}
        mode="week"
        french={false}
        refreshing={false}
        onRefresh={jest.fn()}
      />,
    );

    expect(screen.getAllByText(/8:00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/12:00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/4:00/).length).toBeGreaterThan(0);
    expect(screen.getByTestId('command-center-week-time-axis')).toHaveClass('sticky', 'left-0');
  });

  it('positions today near the upper third of the vertical viewport', () => {
    jest.useFakeTimers().setSystemTime(new Date('2026-09-03T16:00:00.000Z'));
    const clientHeight = jest
      .spyOn(HTMLElement.prototype, 'clientHeight', 'get')
      .mockReturnValue(480);

    render(
      <OutlookCalendarWidget
        date="2026-09-03"
        events={[]}
        workingHours={null}
        mode="day"
        french={false}
        refreshing={false}
        onRefresh={jest.fn()}
      />,
    );

    jest.runOnlyPendingTimers();
    expect(screen.getByTestId('command-center-calendar-scroll').scrollTop).toBe(704);
    clientHeight.mockRestore();
    jest.useRealTimers();
  });

  it('loads unrestricted past and future dates through direct refreshes', async () => {
    const onRefresh = jest.fn().mockResolvedValue(undefined);
    render(
      <NavigableCalendar
        date="2026-09-02"
        events={[]}
        workingHours={null}
        mode="day"
        french={false}
        refreshing={false}
        onRefresh={onRefresh}
      />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    });
    expect(onRefresh).toHaveBeenLastCalledWith('2026-09-01');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Previous day' }));
    });
    expect(onRefresh).toHaveBeenLastCalledWith('2026-08-31');
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Next day' }));
    });
    expect(onRefresh).toHaveBeenLastCalledWith('2026-09-01');
  });

  it('keeps the current meetings and announces a failed navigation, then allows retry', async () => {
    const onRefresh = jest
      .fn()
      .mockRejectedValueOnce(new Error('timeout'))
      .mockResolvedValue(undefined);
    render(
      <NavigableCalendar
        date="2026-09-02"
        events={[event]}
        workingHours={null}
        mode="week"
        french={false}
        refreshing={false}
        onRefresh={onRefresh}
      />,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    });
    expect(onRefresh).toHaveBeenLastCalledWith('2026-09-09');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'com_ui_command_center_calendar_refresh_failed',
    );
    expect(screen.getByText('Architecture review')).toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Next week' }));
    });
    expect(onRefresh).toHaveBeenLastCalledWith('2026-09-09');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('Architecture review')).not.toBeInTheDocument();
  });

  it('renders a full-day timeline and opens accessible event details', async () => {
    render(
      <OutlookCalendarWidget
        date="2026-09-02"
        events={[event]}
        workingHours={{
          daysOfWeek: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday'],
          startTime: '08:00:00.0000000',
          endTime: '16:00:00.0000000',
          timeZone: 'Eastern Standard Time',
        }}
        mode="day"
        french={false}
        refreshing={false}
        onRefresh={jest.fn()}
      />,
    );

    expect(screen.getByTestId('command-center-working-hours')).toBeInTheDocument();
    expect(screen.getByLabelText('Calendar timeline')).toBeInTheDocument();
    expect(screen.getByText('Architecture review')).toBeInTheDocument();
    expect(screen.getByLabelText(/Architecture review.*Accepted/)).toBeInTheDocument();
    expect(screen.getByText('Busy')).toBeInTheDocument();
    expect(screen.getAllByText(/8:00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/4:00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/12:00/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/11:00/).length).toBeGreaterThan(0);

    const eventButton = screen.getByLabelText(/Architecture review.*Accepted/);
    eventButton.focus();
    fireEvent.click(eventButton);

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Room 100')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Join Teams meeting/ })).toHaveAttribute(
      'href',
      event.joinUrl,
    );

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    await waitFor(() => expect(eventButton).toHaveFocus());
  });
});
