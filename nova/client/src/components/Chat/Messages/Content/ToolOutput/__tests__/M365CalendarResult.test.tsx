import { fireEvent, render, screen } from '@testing-library/react';
import { RecoilRoot } from 'recoil';
import OutputRenderer from '../OutputRenderer';

let mockLanguage = 'en';
const mockPrefillComposer = jest.fn();

jest.mock('~/hooks', () => ({
  useLocalize: () => (key: string, values?: Record<number, string | number>) => {
    const frenchTranslations: Record<string, string> = {
      com_ui_m365_calendar_title: 'Calendrier',
      com_ui_m365_calendar_summary: `Événements : ${values?.[0]} · Conflits : ${values?.[1]}`,
      com_ui_m365_calendar_next_week: 'Afficher la semaine chargée suivante',
      com_ui_m365_calendar_use_in_prompt: `Utiliser « ${values?.[0]} » dans la prochaine invite`,
      com_ui_m365_calendar_prompt: `Au sujet de l’événement Outlook « ${values?.[0]} » du ${values?.[1]} (${values?.[2]}) :`,
    };
    const translations: Record<string, string> = {
      com_ui_m365_calendar_title: 'Calendar',
      com_ui_m365_calendar_summary: `Events: ${values?.[0]} · Conflicts: ${values?.[1]}`,
      com_ui_m365_calendar_screen_reader_summary: `Calendar ${values?.[0]} ${values?.[1]} ${values?.[2]} ${values?.[3]}`,
      com_ui_m365_calendar_previous_week: 'Previous loaded week',
      com_ui_m365_calendar_next_week: 'Next loaded week',
      com_ui_m365_calendar_week_of: `Week of ${values?.[0]}`,
      com_ui_m365_calendar_all_day: 'All day',
      com_ui_m365_calendar_cancelled: 'Cancelled',
      com_ui_m365_calendar_conflict: 'Conflict',
      com_ui_m365_calendar_no_events: 'No events',
      com_ui_m365_calendar_untitled: 'Untitled event',
      com_ui_m365_calendar_location: 'Location',
      com_ui_m365_calendar_timezone: 'Time zone',
      com_ui_m365_calendar_open_event: 'Open event',
      com_ui_m365_calendar_join_meeting: 'Join meeting',
      com_ui_m365_calendar_use_in_prompt: `Use “${values?.[0]}” in the next prompt`,
      com_ui_m365_calendar_prompt: `Regarding the Outlook event “${values?.[0]}” on ${values?.[1]} (${values?.[2]}):`,
      com_ui_copy: 'Copy',
      com_ui_show_less: 'Show less',
      com_ui_show_more: 'Show more',
      com_ui_details: 'Details',
    };
    if (mockLanguage === 'fr' && frenchTranslations[key]) {
      return frenchTranslations[key];
    }
    return translations[key] ?? key;
  },
  usePrefillComposer: () => mockPrefillComposer,
}));

const baseEvent = {
  id: 'event-1',
  subject: '<img src=x onerror=alert(1)>',
  bodyPreview: '<script>alert(1)</script>',
  start: { dateTime: '2026-08-26T09:00:00', timeZone: 'Eastern Standard Time' },
  end: { dateTime: '2026-08-26T10:00:00', timeZone: 'Eastern Standard Time' },
  location: { displayName: 'Room <b>100</b>' },
  isAllDay: false,
  isCancelled: false,
  webLink: 'javascript:alert(1)',
  onlineMeetingUrl: 'https://teams.example.test/meeting',
};

function renderCalendar(
  events = [baseEvent],
  endDateTime = '2026-09-08T00:00:00Z',
  startDateTime = '2026-08-24T00:00:00Z',
) {
  return render(
    <RecoilRoot>
      <OutputRenderer
        functionName="get-calendar-view"
        input={JSON.stringify({
          startDateTime,
          endDateTime,
        })}
        text={JSON.stringify({ value: events })}
      />
    </RecoilRoot>,
  );
}

describe('M365CalendarResult', () => {
  beforeEach(() => {
    mockLanguage = 'en';
    mockPrefillComposer.mockReset();
  });

  it('renders remote content as text and exposes only safe links', () => {
    const { container } = renderCalendar();

    expect(screen.getByText('Week of August 24, 2026')).toBeInTheDocument();
    expect(screen.getAllByText('<img src=x onerror=alert(1)>').length).toBeGreaterThan(0);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open event' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Join meeting' })[0]).toHaveAttribute(
      'href',
      'https://teams.example.test/meeting',
    );
  });

  it('shows all-day, cancellation, conflict, location, and accessible summaries', () => {
    renderCalendar([
      baseEvent,
      {
        ...baseEvent,
        id: 'event-2',
        subject: 'Overlap',
        start: { ...baseEvent.start, dateTime: '2026-08-26T09:30:00' },
        end: { ...baseEvent.end, dateTime: '2026-08-26T10:30:00' },
      },
      {
        ...baseEvent,
        id: 'event-3',
        subject: 'Holiday',
        isAllDay: true,
        isCancelled: true,
        start: { ...baseEvent.start, dateTime: '2026-08-27T00:00:00' },
        end: { ...baseEvent.end, dateTime: '2026-08-28T00:00:00' },
      },
    ]);

    expect(screen.getByText('Events: 3 · Conflicts: 2')).toBeInTheDocument();
    expect(screen.getByText('Calendar 3 1 1 2')).toHaveClass('sr-only');
    expect(screen.getAllByText('Conflict').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Cancelled').length).toBeGreaterThan(0);
    expect(screen.getAllByText('All day').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Room <b>100</b>').length).toBeGreaterThan(0);
    expect(screen.getByTestId('m365-calendar-grid')).toHaveClass('md:block');
    expect(screen.getByTestId('m365-calendar-agenda')).toHaveClass('md:hidden');
  });

  it('navigates only across already-loaded weeks with keyboard-operable buttons', () => {
    renderCalendar();
    const previous = screen.getByRole('button', { name: 'Previous loaded week' });
    const next = screen.getByRole('button', { name: 'Next loaded week' });

    expect(previous).toBeDisabled();
    expect(next).toBeEnabled();
    fireEvent.click(next);
    expect(previous).toBeEnabled();
  });

  it('hides navigation for one loaded week and prefills the selected meeting', () => {
    renderCalendar([{ ...baseEvent, subject: 'Budget review' }], '2026-08-31T00:00:00Z');

    expect(screen.queryByRole('button', { name: 'Previous loaded week' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Next loaded week' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Use “Budget review” in the next prompt' }));

    expect(mockPrefillComposer).toHaveBeenCalledWith(
      'Regarding the Outlook event “Budget review” on Wednesday, August 26, 2026 (9:00 AM–10:00 AM Eastern Standard Time):\n\n',
    );
  });

  it('uses an Outlook-style day grid for a one-day range', () => {
    renderCalendar(
      [{ ...baseEvent, subject: 'Daily stand-up' }],
      '2026-08-27T00:00:00Z',
      '2026-08-26T00:00:00Z',
    );

    expect(screen.getByText('Wednesday, August 26, 2026')).toBeInTheDocument();
    expect(screen.getByTestId('m365-calendar-grid')).toHaveAttribute('data-view', 'day');
    expect(screen.getByTestId('m365-calendar-agenda')).toHaveAttribute('data-view', 'day');
    expect(screen.queryByText(/Week of/)).not.toBeInTheDocument();
    expect(screen.getAllByText('Daily stand-up').length).toBeGreaterThan(0);
  });

  it('renders overnight events on each day and detects next-day conflicts', () => {
    renderCalendar([
      {
        ...baseEvent,
        id: 'overnight-event',
        subject: 'Overnight maintenance',
        start: { ...baseEvent.start, dateTime: '2026-08-26T23:00:00' },
        end: { ...baseEvent.end, dateTime: '2026-08-27T01:00:00' },
      },
      {
        ...baseEvent,
        id: 'midnight-event',
        subject: 'Midnight check-in',
        start: { ...baseEvent.start, dateTime: '2026-08-27T00:30:00' },
        end: { ...baseEvent.end, dateTime: '2026-08-27T01:30:00' },
      },
    ]);

    expect(screen.getByText('Events: 2 · Conflicts: 2')).toBeInTheDocument();
    expect(screen.getAllByLabelText('Use “Overnight maintenance” in the next prompt')).toHaveLength(
      4,
    );
    expect(screen.getAllByText('Conflict').length).toBeGreaterThan(0);
  });

  it('renders equivalent French labels', () => {
    mockLanguage = 'fr';
    renderCalendar();

    expect(screen.getByText('Calendrier')).toBeInTheDocument();
    expect(screen.getByText('Événements : 1 · Conflits : 0')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Afficher la semaine chargée suivante' }),
    ).toBeInTheDocument();
  });
});
