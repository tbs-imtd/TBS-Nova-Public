import { useId, useMemo, useState } from 'react';
import { useRecoilValue } from 'recoil';
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, MapPin } from 'lucide-react';
import type { M365CalendarEvent, M365CalendarView } from './m365Calendar';
import { useLocalize, usePrefillComposer } from '~/hooks';
import { cn } from '~/utils';
import store from '~/store';

const DAYS_PER_WEEK = 7;
const MINUTES_PER_HOUR = 60;
const HOUR_HEIGHT = 48;
const DEFAULT_START_HOUR = 8;
const DEFAULT_END_HOUR = 17;

interface PositionedEvent {
  event: M365CalendarEvent;
  column: number;
  columnCount: number;
  startMinutes: number;
  endMinutes: number;
}

interface DayEvents {
  allDay: M365CalendarEvent[];
  timed: M365CalendarEvent[];
  positioned: PositionedEvent[];
}

interface WeekData {
  days: DayEvents[];
  conflicts: Set<string>;
  eventCount: number;
  allDayCount: number;
  cancelledCount: number;
  startHour: number;
  endHour: number;
}

function datePart(dateTime: string): string {
  return dateTime.slice(0, 10);
}

function toUtcDate(day: string): Date {
  return new Date(`${day}T00:00:00Z`);
}

function toDateKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function localDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function addDays(day: string, amount: number): string {
  const date = toUtcDate(day);
  date.setUTCDate(date.getUTCDate() + amount);
  return toDateKey(date);
}

function startOfWeek(day: string): string {
  const weekday = toUtcDate(day).getUTCDay();
  return addDays(day, weekday === 0 ? -6 : 1 - weekday);
}

function weekDays(weekStart: string): string[] {
  return Array.from({ length: DAYS_PER_WEEK }, (_, index) => addDays(weekStart, index));
}

function getRequestedDay(view: M365CalendarView): string | null {
  const rangeStart = view.rangeStart;
  const rangeEnd = view.rangeEnd;
  if (!rangeStart || !rangeEnd) {
    return null;
  }

  const startDay = datePart(rangeStart);
  const endDay = datePart(rangeEnd);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDay) || !/^\d{4}-\d{2}-\d{2}$/.test(endDay)) {
    return null;
  }
  const endsAtStartOfDay = rangeEnd.length === 10 || rangeEnd.slice(11, 16) === '00:00';
  if (startDay === endDay || (endDay === addDays(startDay, 1) && endsAtStartOfDay)) {
    return startDay;
  }
  return null;
}

function getLoadedWeekStarts(view: M365CalendarView): string[] {
  const firstEvent = view.events[0];
  const lastEvent = view.events[view.events.length - 1];
  const firstDay = datePart(view.rangeStart ?? firstEvent?.start.dateTime ?? '');
  const lastExclusive = datePart(view.rangeEnd ?? '');
  const lastDay = lastExclusive
    ? addDays(lastExclusive, -1)
    : datePart(lastEvent?.start.dateTime ?? firstDay);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(firstDay) || !/^\d{4}-\d{2}-\d{2}$/.test(lastDay)) {
    return [];
  }

  const starts: string[] = [];
  let current = startOfWeek(firstDay);
  const final = startOfWeek(lastDay);
  while (current <= final && starts.length < 54) {
    starts.push(current);
    current = addDays(current, DAYS_PER_WEEK);
  }
  return starts;
}

function minutesFromDateTime(dateTime: string): number {
  const hours = Number(dateTime.slice(11, 13));
  const minutes = Number(dateTime.slice(14, 16));
  return hours * MINUTES_PER_HOUR + minutes;
}

function eventMinutes(event: M365CalendarEvent, day: string): { start: number; end: number } {
  const start =
    datePart(event.start.dateTime) === day ? minutesFromDateTime(event.start.dateTime) : 0;
  const end =
    datePart(event.end.dateTime) === day
      ? minutesFromDateTime(event.end.dateTime)
      : 24 * MINUTES_PER_HOUR;
  return { start, end: Math.max(start + 1, end) };
}

function eventOccursOnDay(event: M365CalendarEvent, day: string): boolean {
  const start = datePart(event.start.dateTime);
  const end = datePart(event.end.dateTime);
  if (event.isAllDay) {
    return start <= day && day < end;
  }
  return (
    start <= day && (day < end || (day === end && minutesFromDateTime(event.end.dateTime) > 0))
  );
}

function layoutOverlapGroup(
  group: M365CalendarEvent[],
  conflicts: Set<string>,
  day: string,
): PositionedEvent[] {
  const columnEnds: number[] = [];
  const positioned: Array<Omit<PositionedEvent, 'columnCount'>> = [];

  for (const event of group) {
    const { start, end } = eventMinutes(event, day);
    let column = columnEnds.findIndex((columnEnd) => columnEnd <= start);
    if (column === -1) {
      column = columnEnds.length;
      columnEnds.push(end);
    } else {
      columnEnds[column] = end;
    }
    positioned.push({ event, column, startMinutes: start, endMinutes: end });
  }

  if (columnEnds.length > 1) {
    for (const { event } of positioned) {
      conflicts.add(event.id);
    }
  }

  return positioned.map((event) => ({ ...event, columnCount: columnEnds.length }));
}

function layoutTimedEvents(
  events: M365CalendarEvent[],
  conflicts: Set<string>,
  day: string,
): PositionedEvent[] {
  if (events.length === 0) {
    return [];
  }

  const positioned: PositionedEvent[] = [];
  let group: M365CalendarEvent[] = [];
  let groupEnd = -1;

  for (const event of events) {
    const { start, end } = eventMinutes(event, day);
    if (group.length > 0 && start >= groupEnd) {
      positioned.push(...layoutOverlapGroup(group, conflicts, day));
      group = [];
      groupEnd = -1;
    }
    group.push(event);
    groupEnd = Math.max(groupEnd, end);
  }

  positioned.push(...layoutOverlapGroup(group, conflicts, day));
  return positioned;
}

function buildWeekData(view: M365CalendarView, days: string[]): WeekData {
  const dayEvents: DayEvents[] = days.map(() => ({ allDay: [], timed: [], positioned: [] }));
  const visibleEvents = new Map<string, M365CalendarEvent>();
  let earliestMinutes = DEFAULT_START_HOUR * MINUTES_PER_HOUR;
  let latestMinutes = DEFAULT_END_HOUR * MINUTES_PER_HOUR;

  for (const event of view.events) {
    if (event.isAllDay) {
      for (let index = 0; index < days.length; index += 1) {
        if (eventOccursOnDay(event, days[index])) {
          dayEvents[index].allDay.push(event);
          visibleEvents.set(event.id, event);
        }
      }
      continue;
    }

    for (let index = 0; index < days.length; index += 1) {
      if (!eventOccursOnDay(event, days[index])) {
        continue;
      }
      dayEvents[index].timed.push(event);
      visibleEvents.set(event.id, event);
      const { start, end } = eventMinutes(event, days[index]);
      earliestMinutes = Math.min(earliestMinutes, start);
      latestMinutes = Math.max(latestMinutes, end);
    }
  }

  const conflicts = new Set<string>();
  for (let index = 0; index < dayEvents.length; index += 1) {
    dayEvents[index].positioned = layoutTimedEvents(dayEvents[index].timed, conflicts, days[index]);
  }

  let allDayCount = 0;
  let cancelledCount = 0;
  for (const event of visibleEvents.values()) {
    allDayCount += event.isAllDay ? 1 : 0;
    cancelledCount += event.isCancelled ? 1 : 0;
  }

  return {
    days: dayEvents,
    conflicts,
    eventCount: visibleEvents.size,
    allDayCount,
    cancelledCount,
    startHour: Math.max(0, Math.floor(earliestMinutes / MINUTES_PER_HOUR)),
    endHour: Math.min(24, Math.ceil(latestMinutes / MINUTES_PER_HOUR)),
  };
}

function eventTime(event: M365CalendarEvent, locale: string): string {
  const formatter = new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  });
  const start = new Date(`1970-01-01T${event.start.dateTime.slice(11, 16)}:00Z`);
  const end = new Date(`1970-01-01T${event.end.dateTime.slice(11, 16)}:00Z`);
  return `${formatter.format(start)}–${formatter.format(end)}`;
}

function CalendarEventDetails({
  event,
  conflict,
}: {
  event: M365CalendarEvent;
  conflict: boolean;
}) {
  const localize = useLocalize();
  const locale = useRecoilValue(store.lang);
  const title = event.subject || localize('com_ui_m365_calendar_untitled');

  return (
    <div className="space-y-2 break-words text-xs text-text-secondary">
      <div>
        <p className={cn('font-semibold text-text-primary', event.isCancelled && 'line-through')}>
          {title}
        </p>
        <p className="mt-0.5 flex items-center gap-1">
          <Clock3 className="size-3.5" aria-hidden="true" />
          {event.isAllDay ? localize('com_ui_m365_calendar_all_day') : eventTime(event, locale)}
        </p>
      </div>
      {event.location?.displayName && (
        <p className="flex items-start gap-1">
          <MapPin className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
          <span>
            <span className="font-medium text-text-primary">
              {localize('com_ui_m365_calendar_location')}:{' '}
            </span>
            {event.location.displayName}
          </span>
        </p>
      )}
      <p>
        <span className="font-medium text-text-primary">
          {localize('com_ui_m365_calendar_timezone')}:{' '}
        </span>
        {event.start.timeZone}
      </p>
      {(event.isCancelled || conflict) && (
        <div className="flex flex-wrap gap-1">
          {event.isCancelled && (
            <span className="rounded-full bg-surface-tertiary px-2 py-0.5">
              {localize('com_ui_m365_calendar_cancelled')}
            </span>
          )}
          {conflict && (
            <span className="rounded-full bg-surface-tertiary px-2 py-0.5">
              {localize('com_ui_m365_calendar_conflict')}
            </span>
          )}
        </div>
      )}
      {event.bodyPreview && <p>{event.bodyPreview}</p>}
      <div className="flex flex-wrap gap-3 pt-0.5">
        {event.webLink && (
          <a
            className="font-medium text-primary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            href={event.webLink}
            target="_blank"
            rel="noopener noreferrer"
          >
            {localize('com_ui_m365_calendar_open_event')}
          </a>
        )}
        {event.onlineMeetingUrl && (
          <a
            className="font-medium text-primary underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
            href={event.onlineMeetingUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            {localize('com_ui_m365_calendar_join_meeting')}
          </a>
        )}
      </div>
    </div>
  );
}

function AgendaEvent({
  event,
  conflict,
  onSelect,
}: {
  event: M365CalendarEvent;
  conflict: boolean;
  onSelect: (event: M365CalendarEvent) => void;
}) {
  const localize = useLocalize();
  const locale = useRecoilValue(store.lang);
  const title = event.subject || localize('com_ui_m365_calendar_untitled');

  return (
    <details
      className={cn(
        'rounded-lg border border-border-light bg-surface-primary px-3 py-2',
        conflict && 'border-border-heavy',
        event.isCancelled && 'opacity-70',
      )}
    >
      <summary
        className="cursor-pointer list-none rounded-sm text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary"
        onClick={() => onSelect(event)}
        aria-label={localize('com_ui_m365_calendar_use_in_prompt', { 0: title })}
      >
        <span
          className={cn('block font-medium text-text-primary', event.isCancelled && 'line-through')}
        >
          {title}
        </span>
        <span className="text-text-secondary">
          {event.isAllDay ? localize('com_ui_m365_calendar_all_day') : eventTime(event, locale)}
        </span>
      </summary>
      <div className="mt-2 border-t border-border-light pt-2">
        <CalendarEventDetails event={event} conflict={conflict} />
      </div>
    </details>
  );
}

function CalendarEventBlock({
  positioned,
  startHour,
  conflict,
  selected,
  onSelect,
}: {
  positioned: PositionedEvent;
  startHour: number;
  conflict: boolean;
  selected: boolean;
  onSelect: (event: M365CalendarEvent) => void;
}) {
  const localize = useLocalize();
  const locale = useRecoilValue(store.lang);
  const { event, column, columnCount, startMinutes, endMinutes } = positioned;
  const title = event.subject || localize('com_ui_m365_calendar_untitled');
  const top = ((startMinutes - startHour * MINUTES_PER_HOUR) / MINUTES_PER_HOUR) * HOUR_HEIGHT;
  const height = Math.max(24, ((endMinutes - startMinutes) / MINUTES_PER_HOUR) * HOUR_HEIGHT - 2);
  const width = 100 / columnCount;

  return (
    <button
      type="button"
      className={cn(
        'absolute z-[1] overflow-hidden rounded border-l-[3px] border-primary bg-primary/15 px-1.5 py-1 text-left text-[11px] leading-tight text-text-primary shadow-sm transition-colors hover:bg-primary/25 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
        event.showAs === 'free' && 'border-dashed bg-surface-primary',
        event.isCancelled && 'line-through opacity-60',
        conflict && 'border-l-red-500',
        selected && 'z-10 ring-2 ring-ring-primary',
      )}
      style={{
        top,
        height,
        left: `calc(${column * width}% + 2px)`,
        width: `calc(${width}% - 4px)`,
      }}
      onClick={() => onSelect(event)}
      aria-expanded={selected}
      aria-label={localize('com_ui_m365_calendar_use_in_prompt', { 0: title })}
    >
      <span className="block truncate font-semibold">{title}</span>
      {height >= 36 && <span className="block truncate">{eventTime(event, locale)}</span>}
      {height >= 54 && event.location?.displayName && (
        <span className="block truncate text-text-secondary">{event.location.displayName}</span>
      )}
    </button>
  );
}

export default function M365CalendarResult({ view }: { view: M365CalendarView }) {
  const localize = useLocalize();
  const prefillComposer = usePrefillComposer();
  const locale = useRecoilValue(store.lang);
  const titleId = useId();
  const requestedDay = useMemo(() => getRequestedDay(view), [view]);
  const weekStarts = useMemo(() => getLoadedWeekStarts(view), [view]);
  const currentWeek = startOfWeek(localDateKey(new Date()));
  const [weekIndex, setWeekIndex] = useState(() => {
    const index = weekStarts.indexOf(currentWeek);
    return index === -1 ? 0 : index;
  });
  const [selectedEvent, setSelectedEvent] = useState<M365CalendarEvent | null>(null);
  const selectedWeek = weekStarts[Math.min(weekIndex, Math.max(weekStarts.length - 1, 0))];
  const days = useMemo(() => {
    if (requestedDay) {
      return [requestedDay];
    }
    return selectedWeek ? weekDays(selectedWeek) : [];
  }, [requestedDay, selectedWeek]);
  const weekData = useMemo(() => buildWeekData(view, days), [days, view]);
  const now = new Date();
  const today = localDateKey(now);
  const currentMinutes = now.getHours() * MINUTES_PER_HOUR + now.getMinutes();
  const totalHeight = (weekData.endHour - weekData.startHour) * HOUR_HEIGHT;
  const hours = Array.from(
    { length: weekData.endHour - weekData.startHour + 1 },
    (_, index) => weekData.startHour + index,
  );
  const dateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }),
    [locale],
  );
  const weekFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      }),
    [locale],
  );
  const promptDateFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        dateStyle: 'full',
        timeZone: 'UTC',
      }),
    [locale],
  );
  const hourFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { hour: 'numeric', timeZone: 'UTC' }),
    [locale],
  );
  const hasAllDayEvents = weekData.days.some(({ allDay }) => allDay.length > 0);
  const hasWeekNavigation = !requestedDay && weekStarts.length > 1;
  const selectedConflict = selectedEvent ? weekData.conflicts.has(selectedEvent.id) : false;
  const gridColumns = requestedDay
    ? 'grid-cols-[3.75rem_minmax(0,1fr)]'
    : 'grid-cols-[3.75rem_repeat(7,minmax(0,1fr))]';

  const changeWeek = (nextIndex: number) => {
    setSelectedEvent(null);
    setWeekIndex(nextIndex);
  };

  const selectEvent = (event: M365CalendarEvent) => {
    setSelectedEvent((selected) => (selected?.id === event.id ? null : event));
    const title = event.subject || localize('com_ui_m365_calendar_untitled');
    const timing = event.isAllDay
      ? localize('com_ui_m365_calendar_all_day')
      : `${eventTime(event, locale)} ${event.start.timeZone}`;
    prefillComposer(
      `${localize('com_ui_m365_calendar_prompt', {
        0: title,
        1: promptDateFormatter.format(toUtcDate(datePart(event.start.dateTime))),
        2: timing,
      })}\n\n`,
    );
  };

  if (days.length === 0) {
    return (
      <section
        className="my-3 rounded-xl border border-border-light bg-surface-secondary p-4"
        aria-label={localize('com_ui_m365_calendar_title')}
      >
        <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
          <CalendarDays className="size-4" aria-hidden="true" />
          {localize('com_ui_m365_calendar_title')}
        </h3>
        <p className="mt-1 text-xs text-text-tertiary">
          {localize('com_ui_m365_calendar_no_events')}
        </p>
      </section>
    );
  }

  return (
    <section
      className="my-3 overflow-hidden rounded-xl border border-border-light bg-surface-primary shadow-sm"
      aria-labelledby={titleId}
      data-testid="m365-calendar-result"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-light bg-surface-secondary px-4 py-3">
        <div>
          <h3
            id={titleId}
            className="flex items-center gap-2 text-sm font-semibold text-text-primary"
          >
            <CalendarDays className="size-4 text-primary" aria-hidden="true" />
            {localize('com_ui_m365_calendar_title')}
          </h3>
          <p className="mt-0.5 text-xs text-text-secondary" aria-live="polite">
            {localize('com_ui_m365_calendar_summary', {
              0: weekData.eventCount,
              1: weekData.conflicts.size,
            })}
          </p>
          <p className="sr-only">
            {localize('com_ui_m365_calendar_screen_reader_summary', {
              0: weekData.eventCount,
              1: weekData.allDayCount,
              2: weekData.cancelledCount,
              3: weekData.conflicts.size,
            })}
          </p>
        </div>
        <div className="flex items-center gap-1">
          {hasWeekNavigation && (
            <button
              type="button"
              className="rounded-md p-1.5 text-text-secondary hover:bg-surface-hover-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary disabled:opacity-40"
              onClick={() => changeWeek(Math.max(0, weekIndex - 1))}
              disabled={weekIndex === 0}
              aria-label={localize('com_ui_m365_calendar_previous_week')}
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
          )}
          <span className="min-w-40 text-center text-xs font-medium text-text-primary">
            {requestedDay
              ? promptDateFormatter.format(toUtcDate(requestedDay))
              : localize('com_ui_m365_calendar_week_of', {
                  0: weekFormatter.format(toUtcDate(selectedWeek ?? days[0])),
                })}
          </span>
          {hasWeekNavigation && (
            <button
              type="button"
              className="rounded-md p-1.5 text-text-secondary hover:bg-surface-hover-alt focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary disabled:opacity-40"
              onClick={() => changeWeek(Math.min(weekStarts.length - 1, weekIndex + 1))}
              disabled={weekIndex >= weekStarts.length - 1}
              aria-label={localize('com_ui_m365_calendar_next_week')}
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div
        className="hidden overflow-x-auto md:block"
        data-testid="m365-calendar-grid"
        data-view={requestedDay ? 'day' : 'week'}
      >
        <div className={requestedDay ? 'min-w-[360px]' : 'min-w-[760px]'}>
          <div className={cn('grid border-b border-border-light', gridColumns)}>
            <div aria-hidden="true" />
            {days.map((day) => (
              <time
                key={day}
                dateTime={day}
                aria-current={day === today ? 'date' : undefined}
                className={cn(
                  'border-l border-border-light px-1 py-2 text-center text-xs font-medium text-text-secondary',
                  day === today && 'bg-primary/10 font-semibold text-primary',
                )}
              >
                {dateFormatter.format(toUtcDate(day))}
              </time>
            ))}
          </div>

          {hasAllDayEvents && (
            <div
              className={cn(
                'bg-surface-secondary/60 grid border-b border-border-light',
                gridColumns,
              )}
            >
              <div className="px-1 py-2 text-right text-[10px] text-text-tertiary">
                {localize('com_ui_m365_calendar_all_day')}
              </div>
              {weekData.days.map(({ allDay }, index) => (
                <div
                  key={days[index]}
                  className="min-h-10 space-y-1 border-l border-border-light p-1"
                >
                  {allDay.map((event) => (
                    <button
                      type="button"
                      key={`${days[index]}-${event.id}`}
                      className={cn(
                        'block w-full truncate rounded border-l-[3px] border-primary bg-primary/15 px-1.5 py-1 text-left text-[11px] font-medium text-text-primary hover:bg-primary/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring-primary',
                        event.isCancelled && 'line-through opacity-60',
                      )}
                      onClick={() => selectEvent(event)}
                      aria-expanded={selectedEvent?.id === event.id}
                      aria-label={localize('com_ui_m365_calendar_use_in_prompt', {
                        0: event.subject || localize('com_ui_m365_calendar_untitled'),
                      })}
                    >
                      {event.subject || localize('com_ui_m365_calendar_untitled')}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}

          <div className={cn('grid', gridColumns)}>
            <div className="relative" style={{ height: totalHeight }} aria-hidden="true">
              {hours.slice(0, -1).map((hour) => (
                <span
                  key={hour}
                  className="absolute right-1 -translate-y-1/2 text-[10px] text-text-tertiary"
                  style={{ top: (hour - weekData.startHour) * HOUR_HEIGHT }}
                >
                  {hourFormatter.format(
                    new Date(`1970-01-01T${String(hour).padStart(2, '0')}:00:00Z`),
                  )}
                </span>
              ))}
            </div>
            {weekData.days.map(({ positioned }, dayIndex) => (
              <div
                key={days[dayIndex]}
                className={cn(
                  'relative border-l border-border-light',
                  days[dayIndex] === today && 'bg-primary/[0.035]',
                )}
                style={{ height: totalHeight }}
              >
                {hours.slice(0, -1).map((hour) => (
                  <span
                    key={hour}
                    className="absolute inset-x-0 border-t border-border-light"
                    style={{ top: (hour - weekData.startHour) * HOUR_HEIGHT }}
                    aria-hidden="true"
                  />
                ))}
                {positioned.map((event) => (
                  <CalendarEventBlock
                    key={event.event.id}
                    positioned={event}
                    startHour={weekData.startHour}
                    conflict={weekData.conflicts.has(event.event.id)}
                    selected={selectedEvent?.id === event.event.id}
                    onSelect={selectEvent}
                  />
                ))}
                {days[dayIndex] === today &&
                  currentMinutes >= weekData.startHour * MINUTES_PER_HOUR &&
                  currentMinutes <= weekData.endHour * MINUTES_PER_HOUR && (
                    <span
                      className="absolute inset-x-0 z-20 border-t-2 border-primary"
                      style={{
                        top:
                          ((currentMinutes - weekData.startHour * MINUTES_PER_HOUR) /
                            MINUTES_PER_HOUR) *
                          HOUR_HEIGHT,
                      }}
                      aria-hidden="true"
                    >
                      <span className="absolute -left-1 -top-1 size-2 rounded-full bg-primary" />
                    </span>
                  )}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div
        className="space-y-4 p-3 md:hidden"
        data-testid="m365-calendar-agenda"
        data-view={requestedDay ? 'day' : 'week'}
      >
        {days.map((day, index) => (
          <section key={day}>
            <h4
              className={cn(
                'mb-2 border-b border-border-light pb-1 text-xs font-semibold text-text-primary',
                day === today && 'text-primary',
              )}
            >
              <time dateTime={day} aria-current={day === today ? 'date' : undefined}>
                {dateFormatter.format(toUtcDate(day))}
              </time>
            </h4>
            <div className="space-y-2">
              {[...weekData.days[index].allDay, ...weekData.days[index].timed].map((event) => (
                <AgendaEvent
                  key={`${day}-${event.id}`}
                  event={event}
                  conflict={weekData.conflicts.has(event.id)}
                  onSelect={selectEvent}
                />
              ))}
              {weekData.days[index].allDay.length + weekData.days[index].timed.length === 0 && (
                <p className="text-xs text-text-tertiary">
                  {localize('com_ui_m365_calendar_no_events')}
                </p>
              )}
            </div>
          </section>
        ))}
      </div>

      {selectedEvent && (
        <aside
          className="border-t border-border-light bg-surface-secondary px-4 py-3"
          aria-live="polite"
        >
          <CalendarEventDetails event={selectedEvent} conflict={selectedConflict} />
        </aside>
      )}
    </section>
  );
}
