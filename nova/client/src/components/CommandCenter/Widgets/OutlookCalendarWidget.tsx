import { useLayoutEffect, useRef, useState } from 'react';
import { OGDialog, OGDialogContent, OGDialogHeader, OGDialogTitle } from '@librechat/client';
import { ChevronLeft, ChevronRight, Clock3, MapPin, RefreshCw, Video } from 'lucide-react';
import type {
  CommandCenterCalendarEvent,
  CommandCenterWorkingHours,
} from 'librechat-data-provider';
import { useLocalize } from '~/hooks';
import { cn } from '~/utils';

const TORONTO_TIME_ZONE = 'America/Toronto';
const CALENDAR_HOUR_HEIGHT = 72;
const DAY_NAMES = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;
const showAsLabelKeys = {
  free: 'com_ui_command_center_calendar_free',
  tentative: 'com_ui_command_center_calendar_tentative',
  busy: 'com_ui_command_center_calendar_busy',
  oof: 'com_ui_command_center_calendar_oof',
  workingElsewhere: 'com_ui_command_center_calendar_working_elsewhere',
  unknown: 'com_ui_command_center_calendar_unknown',
} as const;

type CalendarMode = 'day' | 'week';

interface ZonedParts {
  date: string;
  minutes: number;
}

interface DayEvent extends CommandCenterCalendarEvent {
  startMinute: number;
  endMinute: number;
}

function dateParts(value: Date): ZonedParts {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: TORONTO_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const values = Object.fromEntries(parts.map(({ type, value: partValue }) => [type, partValue]));
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    minutes: Number(values.hour) * 60 + Number(values.minute),
  };
}

function shiftDate(localDate: string, days: number): string {
  const value = new Date(`${localDate}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function weekday(localDate: string): (typeof DAY_NAMES)[number] {
  return DAY_NAMES[new Date(`${localDate}T12:00:00Z`).getUTCDay()];
}

function timeMinutes(value: string | undefined, fallback: number): number {
  const match = value?.match(/^(\d{2}):(\d{2})/);
  if (!match) return fallback;
  return Number(match[1]) * 60 + Number(match[2]);
}

function eventsForDay(events: CommandCenterCalendarEvent[], localDate: string): DayEvent[] {
  return events.reduce<DayEvent[]>((result, event) => {
    if (event.isAllDay) return result;
    const start = dateParts(new Date(event.start));
    const end = dateParts(new Date(event.end));
    if (localDate < start.date || localDate > end.date) return result;
    const startMinute = localDate === start.date ? start.minutes : 0;
    const endMinute = localDate === end.date ? end.minutes : 24 * 60;
    if (endMinute <= startMinute) return result;
    result.push({ ...event, startMinute, endMinute });
    return result;
  }, []);
}

function allDayEventsForDay(
  events: CommandCenterCalendarEvent[],
  localDate: string,
): CommandCenterCalendarEvent[] {
  return events.filter((event) => {
    if (!event.isAllDay) return false;
    const start = dateParts(new Date(event.start)).date;
    const end = dateParts(new Date(event.end)).date;
    return localDate >= start && localDate < end;
  });
}

function formatTime(minutes: number, locale: string): string {
  const value = new Date(Date.UTC(2026, 0, 1, Math.floor(minutes / 60), minutes % 60));
  return new Intl.DateTimeFormat(locale, {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(value);
}

function formatHour(hour: number, locale: string): string {
  return formatTime(hour * 60, locale);
}

function WeekTimeAxis({ locale }: { locale: string }) {
  return (
    <div
      data-testid="command-center-week-time-axis"
      className="sticky left-0 z-20 w-14 bg-surface-primary"
      style={{ height: 24 * CALENDAR_HOUR_HEIGHT }}
      aria-hidden="true"
    >
      {Array.from({ length: 24 }, (_, hour) => (
        <span
          key={hour}
          className="absolute right-2 -translate-y-1/2 text-[11px] text-text-secondary"
          style={{ top: hour * CALENDAR_HOUR_HEIGHT }}
        >
          {formatHour(hour, locale)}
        </span>
      ))}
    </div>
  );
}

function formatEventTime(event: DayEvent, locale: string): string {
  return `${formatTime(event.startMinute, locale)}–${formatTime(event.endMinute, locale)}`;
}

function eventDuration(event: DayEvent): number {
  return Math.max(0, event.endMinute - event.startMinute);
}

function showAsClass(
  event: Pick<CommandCenterCalendarEvent, 'showAs'> &
    Partial<Pick<CommandCenterCalendarEvent, 'isCancelled' | 'responseStatus'>>,
): string {
  if (event.isCancelled || event.responseStatus === 'declined') {
    return 'border-red-700 bg-red-100 text-red-950 opacity-75 dark:bg-red-950 dark:text-red-100';
  }
  if (event.responseStatus === 'notResponded' || event.responseStatus === 'tentativelyAccepted') {
    return 'border-amber-600 bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100';
  }
  switch (event.showAs) {
    case 'free':
      return 'border-dashed border-slate-500 bg-surface-primary text-text-primary';
    case 'tentative':
      return 'border-amber-600 bg-amber-100 text-amber-950 dark:bg-amber-950 dark:text-amber-100';
    case 'oof':
      return 'border-purple-700 bg-purple-100 text-purple-950 dark:bg-purple-950 dark:text-purple-100';
    case 'workingElsewhere':
      return 'border-teal-700 bg-teal-100 text-teal-950 dark:bg-teal-950 dark:text-teal-100';
    case 'busy':
      return 'border-blue-700 bg-blue-100 text-blue-950 dark:bg-blue-950 dark:text-blue-100';
    default:
      return 'border-slate-600 bg-slate-100 text-slate-950 dark:bg-slate-800 dark:text-slate-100';
  }
}

function eventStateKey(event: CommandCenterCalendarEvent) {
  if (event.isCancelled) return 'com_ui_command_center_calendar_cancelled';
  if (event.responseStatus === 'declined') return 'com_ui_command_center_calendar_declined';
  if (event.responseStatus === 'notResponded') {
    return 'com_ui_command_center_calendar_not_responded';
  }
  if (event.responseStatus === 'tentativelyAccepted') {
    return 'com_ui_command_center_calendar_tentatively_accepted';
  }
  if (event.responseStatus === 'accepted') return 'com_ui_command_center_calendar_accepted';
  if (event.responseStatus === 'organizer') return 'com_ui_command_center_calendar_organizer';
  return showAsLabelKeys[event.showAs];
}

function eventAccessibleLabel(
  event: CommandCenterCalendarEvent,
  title: string,
  time: string,
  localize: ReturnType<typeof useLocalize>,
): string {
  const parts = [
    title,
    time,
    localize(eventStateKey(event)),
    localize(showAsLabelKeys[event.showAs]),
  ];
  if (event.conflict) parts.push(localize('com_ui_command_center_calendar_conflict'));
  return parts.join(', ');
}

function EventBlock({
  event,
  rangeStart,
  locale,
  compact = false,
  onSelect,
}: {
  event: DayEvent;
  rangeStart: number;
  locale: string;
  compact?: boolean;
  onSelect: (event: CommandCenterCalendarEvent) => void;
}) {
  const localize = useLocalize();
  const top = ((event.startMinute - rangeStart) / 60) * CALENDAR_HOUR_HEIGHT;
  const height = Math.max(
    34,
    ((event.endMinute - event.startMinute) / 60) * CALENDAR_HOUR_HEIGHT - 2,
  );
  const status = localize(eventStateKey(event));
  const title = event.isPrivate ? localize('com_ui_command_center_private_event') : event.title;
  return (
    <button
      type="button"
      onClick={() => onSelect(event)}
      className={cn(
        'absolute inset-x-1 z-10 overflow-hidden rounded-lg border-l-4 px-3 py-1 text-left text-xs shadow-sm hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy focus-visible:ring-offset-2 dark:hover:brightness-110',
        showAsClass(event),
        event.conflict && 'ring-2 ring-red-700',
        (event.isCancelled || event.responseStatus === 'declined') && 'line-through',
      )}
      style={{ top, height }}
      aria-label={eventAccessibleLabel(event, title, formatEventTime(event, locale), localize)}
    >
      <span className="flex items-center justify-between gap-1">
        <span className="truncate font-semibold">{title}</span>
        {event.conflict && (
          <span className="shrink-0 rounded-full bg-red-50 px-2 text-[10px] font-semibold text-red-800 no-underline dark:bg-red-950 dark:text-red-100">
            {localize('com_ui_command_center_calendar_conflict')}
          </span>
        )}
      </span>
      {!compact && height >= 32 && (
        <span className="block truncate opacity-75">
          {eventDuration(event)} {localize('com_ui_command_center_calendar_minutes')}
          {' · '}
          {event.joinUrl
            ? localize('com_ui_command_center_calendar_teams')
            : event.location || status}
        </span>
      )}
    </button>
  );
}

function DayTimeline({
  localDate,
  events,
  workingHours,
  locale,
  compact = false,
  onSelect,
}: {
  localDate: string;
  events: DayEvent[];
  workingHours: CommandCenterWorkingHours | null;
  locale: string;
  compact?: boolean;
  onSelect: (event: CommandCenterCalendarEvent) => void;
}) {
  const workStart = timeMinutes(workingHours?.startTime, 8 * 60);
  const workEnd = timeMinutes(workingHours?.endTime, 17 * 60);
  const rangeStart = 0;
  const rangeEnd = 24 * 60;
  const hours = Array.from({ length: 24 }, (_, hour) => hour);
  const isWorkday = workingHours?.daysOfWeek.includes(weekday(localDate)) ?? true;
  const boundedWorkStart = Math.max(rangeStart, Math.min(rangeEnd, workStart));
  const boundedWorkEnd = Math.max(boundedWorkStart, Math.min(rangeEnd, workEnd));
  const now = dateParts(new Date());
  const currentTop = ((now.minutes - rangeStart) / 60) * CALENDAR_HOUR_HEIGHT;
  return (
    <div className="relative" style={{ height: 24 * CALENDAR_HOUR_HEIGHT }}>
      <div
        className={cn(
          'bg-surface-secondary/70 absolute inset-y-0 right-0',
          compact ? 'left-0' : 'left-16',
        )}
      />
      {isWorkday && (
        <div
          className={cn('absolute right-0 bg-surface-primary', compact ? 'left-0' : 'left-16')}
          style={{
            top: ((boundedWorkStart - rangeStart) / 60) * CALENDAR_HOUR_HEIGHT,
            height: ((boundedWorkEnd - boundedWorkStart) / 60) * CALENDAR_HOUR_HEIGHT,
          }}
          data-testid="command-center-working-hours"
        />
      )}
      {hours.map((hour) => (
        <div
          key={hour}
          className={cn(
            'absolute right-0 border-t border-border-light',
            compact ? 'left-0' : 'left-16',
          )}
          style={{ top: hour * CALENDAR_HOUR_HEIGHT }}
        >
          {!compact && (
            <span className="absolute -left-16 -top-2.5 w-14 text-right text-[11px] text-text-secondary">
              {formatHour(hour, locale)}
            </span>
          )}
        </div>
      ))}
      {isWorkday && workingHours && (
        <>
          <div
            className={cn(
              'absolute right-0 border-t-2 border-sky-500',
              compact ? 'left-0' : 'left-16',
            )}
            style={{ top: ((boundedWorkStart - rangeStart) / 60) * CALENDAR_HOUR_HEIGHT }}
          />
          <div
            className={cn(
              'absolute right-0 border-t-2 border-sky-500',
              compact ? 'left-0' : 'left-16',
            )}
            style={{ top: ((boundedWorkEnd - rangeStart) / 60) * CALENDAR_HOUR_HEIGHT }}
          />
        </>
      )}
      <div className={cn('absolute inset-y-0 right-0', compact ? 'left-0' : 'left-16')}>
        {events.map((event) => (
          <EventBlock
            key={event.id}
            event={event}
            rangeStart={rangeStart}
            locale={locale}
            compact={compact}
            onSelect={onSelect}
          />
        ))}
      </div>
      {now.date === localDate && now.minutes >= rangeStart && now.minutes <= rangeEnd && (
        <div
          className={cn(
            'absolute right-0 z-20 border-t-2 border-red-600',
            compact ? 'left-0' : 'left-16',
          )}
          style={{ top: currentTop }}
          aria-hidden="true"
        />
      )}
    </div>
  );
}

function AllDayRow({
  events,
  localize,
  onSelect,
}: {
  events: CommandCenterCalendarEvent[];
  localize: ReturnType<typeof useLocalize>;
  onSelect: (event: CommandCenterCalendarEvent) => void;
}) {
  return (
    <div className="bg-surface-secondary/50 flex min-h-10 gap-2 border-b border-border-light px-2 py-1.5 text-xs">
      <span className="w-14 shrink-0 py-1 text-right text-text-secondary">
        {localize('com_ui_command_center_calendar_all_day')}
      </span>
      <div className="flex flex-1 flex-wrap gap-1">
        {events.map((event) => (
          <button
            key={event.id}
            type="button"
            onClick={() => onSelect(event)}
            className={cn(
              'rounded border-l-4 px-2 py-1 text-left hover:brightness-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy',
              showAsClass(event),
            )}
            aria-label={eventAccessibleLabel(
              event,
              event.isPrivate ? localize('com_ui_command_center_private_event') : event.title,
              localize('com_ui_command_center_calendar_all_day'),
              localize,
            )}
          >
            {event.isPrivate ? localize('com_ui_command_center_private_event') : event.title}
          </button>
        ))}
      </div>
    </div>
  );
}

function EventDetailsDialog({
  event,
  locale,
  onOpenChange,
}: {
  event: CommandCenterCalendarEvent | null;
  locale: string;
  onOpenChange: (open: boolean) => void;
}) {
  const localize = useLocalize();
  if (!event) return null;
  const title = event.isPrivate ? localize('com_ui_command_center_private_event') : event.title;
  const dateTime = event.isAllDay
    ? localize('com_ui_command_center_calendar_all_day')
    : `${new Intl.DateTimeFormat(locale, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: TORONTO_TIME_ZONE,
      }).format(new Date(event.start))}–${new Intl.DateTimeFormat(locale, {
        hour: 'numeric',
        minute: '2-digit',
        timeZone: TORONTO_TIME_ZONE,
      }).format(new Date(event.end))}`;
  const status = localize(eventStateKey(event));
  return (
    <OGDialog open onOpenChange={onOpenChange}>
      <OGDialogContent className="w-[calc(100vw-2rem)] max-w-lg border-border-light bg-surface-primary text-text-primary">
        <OGDialogHeader className="border-b border-border-light pb-3 text-left">
          <OGDialogTitle className="pr-8 text-lg font-semibold">{title}</OGDialogTitle>
        </OGDialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-4 py-2 text-sm">
          <Clock3 className="mt-0.5 h-4 w-4 text-text-secondary" aria-hidden="true" />
          <div>
            <dt className="font-semibold">{localize('com_ui_command_center_calendar_when')}</dt>
            <dd className="text-text-secondary">{dateTime}</dd>
          </div>
          <span
            className={cn('mt-1 h-3 w-3 rounded-sm border', showAsClass(event))}
            aria-hidden="true"
          />
          <div>
            <dt className="font-semibold">{localize('com_ui_command_center_calendar_status')}</dt>
            <dd className="text-text-secondary">
              {status} · {localize(showAsLabelKeys[event.showAs])}
              {event.conflict && ` · ${localize('com_ui_command_center_calendar_conflict')}`}
            </dd>
          </div>
          {event.location && !event.isPrivate && (
            <>
              <MapPin className="mt-0.5 h-4 w-4 text-text-secondary" aria-hidden="true" />
              <div>
                <dt className="font-semibold">
                  {localize('com_ui_command_center_calendar_location')}
                </dt>
                <dd className="text-text-secondary">{event.location}</dd>
              </div>
            </>
          )}
        </dl>
        {event.joinUrl && !event.isPrivate && (
          <a
            href={event.joinUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 rounded-md bg-gc-navy px-4 py-2 font-semibold text-white hover:brightness-110"
          >
            <Video className="h-4 w-4" aria-hidden="true" />
            {localize('com_ui_command_center_calendar_join_teams')}
            <span className="sr-only"> {localize('com_ui_command_center_opens_new_tab')}</span>
          </a>
        )}
      </OGDialogContent>
    </OGDialog>
  );
}

export default function OutlookCalendarWidget({
  date,
  events,
  workingHours,
  mode,
  french,
  refreshing,
  onRefresh,
}: {
  date: string;
  events: CommandCenterCalendarEvent[];
  workingHours: CommandCenterWorkingHours | null;
  mode: CalendarMode;
  french: boolean;
  refreshing: boolean;
  onRefresh: (date: string) => Promise<void>;
}) {
  const localize = useLocalize();
  const locale = french ? 'fr-CA' : 'en-CA';
  const timelineRef = useRef<HTMLDivElement>(null);
  const eventTriggerRef = useRef<HTMLElement | null>(null);
  const [refreshError, setRefreshError] = useState(false);
  const [navigating, setNavigating] = useState(false);
  const refreshDate = async (offset: number) => {
    setRefreshError(false);
    setNavigating(true);
    try {
      await onRefresh(shiftDate(date, offset));
    } catch {
      setRefreshError(true);
    } finally {
      setNavigating(false);
    }
  };
  const [selectedEvent, setSelectedEvent] = useState<CommandCenterCalendarEvent | null>(null);
  const selectEvent = (event: CommandCenterCalendarEvent) => {
    eventTriggerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setSelectedEvent(event);
  };
  const closeEventDetails = (open: boolean) => {
    if (open) return;
    setSelectedEvent(null);
    window.requestAnimationFrame(() => eventTriggerRef.current?.focus());
  };
  const selectedDate = date;
  const dates =
    mode === 'day'
      ? [selectedDate]
      : Array.from({ length: 7 }, (_, index) => shiftDate(selectedDate, index));
  const dateFormatter = new Intl.DateTimeFormat(locale, {
    weekday: mode === 'day' ? 'long' : 'short',
    month: mode === 'day' ? 'long' : 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
  const selectedEvents = eventsForDay(events, selectedDate);
  const selectedAllDayEvents = allDayEventsForDay(events, selectedDate);
  const workdayStart = timeMinutes(workingHours?.startTime, 8 * 60);
  const selectedEventCount = selectedEvents.length + selectedAllDayEvents.length;
  const selectedConflictCount = [...selectedEvents, ...selectedAllDayEvents].filter(
    (event) => event.conflict,
  ).length;

  useLayoutEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (!timelineRef.current) return;
      const now = dateParts(new Date());
      const weekEnd = shiftDate(selectedDate, 6);
      const showsCurrentTime =
        mode === 'day'
          ? selectedDate === now.date
          : now.date >= selectedDate && now.date <= weekEnd;
      const focusMinutes = showsCurrentTime ? now.minutes : workdayStart;
      const focusTop = (focusMinutes / 60) * CALENDAR_HOUR_HEIGHT;
      timelineRef.current.scrollTop = Math.max(0, focusTop - timelineRef.current.clientHeight / 3);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [mode, selectedDate, workdayStart]);

  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-busy={refreshing || navigating}>
      {refreshError && (
        <p role="alert" className="shrink-0 px-4 py-2 text-sm text-red-700 dark:text-red-300">
          {localize('com_ui_command_center_calendar_refresh_failed')}
        </p>
      )}
      <div className="grid grid-cols-[2.5rem_1fr_2.5rem] items-center gap-2 border-b border-border-light px-4 py-3">
        <button
          type="button"
          onClick={() => void refreshDate(mode === 'day' ? -1 : -7)}
          disabled={refreshing || navigating}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border-light text-text-primary hover:bg-surface-hover disabled:opacity-35"
          aria-label={localize(
            mode === 'day'
              ? 'com_ui_command_center_calendar_previous_day'
              : 'com_ui_command_center_calendar_previous_week',
          )}
        >
          <ChevronLeft className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="min-w-0 text-center">
          <div className="truncate font-semibold">
            {mode === 'day'
              ? dateFormatter.format(new Date(`${selectedDate}T12:00:00Z`))
              : localize('com_ui_command_center_calendar_week_of', {
                  0: dateFormatter.format(new Date(`${selectedDate}T12:00:00Z`)),
                })}
          </div>
          {mode === 'day' && (
            <div className="text-xs text-text-secondary">
              {localize(
                selectedDate === dateParts(new Date()).date
                  ? 'com_ui_command_center_calendar_today_summary'
                  : 'com_ui_command_center_calendar_day_summary',
                {
                  0: selectedEventCount,
                  1: selectedConflictCount,
                },
              )}
            </div>
          )}
        </div>
        <button
          type="button"
          onClick={() => void refreshDate(mode === 'day' ? 1 : 7)}
          disabled={refreshing || navigating}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border-light text-text-primary hover:bg-surface-hover disabled:opacity-35"
          aria-label={localize(
            mode === 'day'
              ? 'com_ui_command_center_calendar_next_day'
              : 'com_ui_command_center_calendar_next_week',
          )}
        >
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-b border-border-light px-4 py-2 text-[11px] text-text-secondary">
        {(['busy', 'tentative', 'oof', 'workingElsewhere', 'free'] as const).map((status) => (
          <span key={status} className="flex items-center gap-1">
            <span
              className={cn('h-2.5 w-2.5 rounded-sm border', showAsClass({ showAs: status }))}
              aria-hidden="true"
            />
            {localize(showAsLabelKeys[status])}
          </span>
        ))}
        {workingHours && (
          <span className="font-medium text-sky-700 dark:text-sky-300">
            {localize('com_ui_command_center_calendar_working_hours')}:{' '}
            {formatTime(timeMinutes(workingHours.startTime, 8 * 60), locale)}–
            {formatTime(timeMinutes(workingHours.endTime, 17 * 60), locale)}
          </span>
        )}
        <button
          type="button"
          onClick={() => void refreshDate(0)}
          disabled={refreshing || navigating}
          className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-medium hover:bg-surface-hover disabled:opacity-50"
          aria-label={localize('com_ui_command_center_refresh_calendar')}
        >
          <RefreshCw
            className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')}
            aria-hidden="true"
          />
          {localize('com_ui_command_center_refresh_calendar')}
        </button>
      </div>
      <div className="min-h-0 flex-1">
        {mode === 'day' ? (
          <div className="flex h-full min-h-0 flex-col">
            <AllDayRow events={selectedAllDayEvents} localize={localize} onSelect={selectEvent} />
            <div
              ref={timelineRef}
              data-testid="command-center-calendar-scroll"
              tabIndex={0}
              role="region"
              aria-label={localize('com_ui_command_center_calendar_timeline')}
              className="min-h-0 flex-1 overflow-y-auto px-2 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy"
            >
              <DayTimeline
                localDate={selectedDate}
                events={selectedEvents}
                workingHours={workingHours}
                locale={locale}
                onSelect={selectEvent}
              />
            </div>
          </div>
        ) : (
          <div
            ref={timelineRef}
            data-testid="command-center-calendar-scroll"
            tabIndex={0}
            role="region"
            aria-label={localize('com_ui_command_center_calendar_timeline')}
            className="h-full min-h-0 overflow-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy"
          >
            <div className="min-w-[56rem]">
              <div className="ml-14 grid grid-cols-7 border-b border-border-light">
                {dates.map((localDate) => (
                  <div
                    key={localDate}
                    className="border-l border-border-light px-1 py-2 text-center text-xs font-semibold"
                  >
                    {dateFormatter.format(new Date(`${localDate}T12:00:00Z`))}
                  </div>
                ))}
              </div>
              <div className="ml-14 grid grid-cols-7 border-b border-border-light">
                {dates.map((localDate) => (
                  <div key={localDate} className="min-h-9 border-l border-border-light p-1">
                    {allDayEventsForDay(events, localDate).map((event) => (
                      <button
                        key={event.id}
                        type="button"
                        onClick={() => selectEvent(event)}
                        className={cn(
                          'block w-full truncate rounded border-l-4 px-1 text-left text-[10px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gc-navy',
                          showAsClass(event),
                        )}
                        aria-label={eventAccessibleLabel(
                          event,
                          event.isPrivate
                            ? localize('com_ui_command_center_private_event')
                            : event.title,
                          localize('com_ui_command_center_calendar_all_day'),
                          localize,
                        )}
                      >
                        {event.isPrivate
                          ? localize('com_ui_command_center_private_event')
                          : event.title}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-[3.5rem_minmax(52.5rem,1fr)]">
                <WeekTimeAxis locale={locale} />
                <div className="relative grid grid-cols-7">
                  {dates.map((localDate) => (
                    <div key={localDate} className="border-l border-border-light px-0.5 py-3">
                      <DayTimeline
                        localDate={localDate}
                        events={eventsForDay(events, localDate)}
                        workingHours={workingHours}
                        locale={locale}
                        compact
                        onSelect={selectEvent}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      <EventDetailsDialog event={selectedEvent} locale={locale} onOpenChange={closeEventDetails} />
    </div>
  );
}
