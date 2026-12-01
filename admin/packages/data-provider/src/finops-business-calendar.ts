export const NOVA_BUSINESS_TIME_ZONE = 'America/Toronto';
export const NOVA_BUSINESS_DAY_START_HOUR = 7;
export const NOVA_BUSINESS_DAY_END_HOUR = 17;

const SECONDS_PER_HOUR = 60 * 60;
const NOVA_BUSINESS_DAY_DURATION_SECONDS =
  (NOVA_BUSINESS_DAY_END_HOUR - NOVA_BUSINESS_DAY_START_HOUR) * SECONDS_PER_HOUR;

type CalendarDate = {
  year: number;
  month: number;
  day: number;
};

export type NovaBusinessMonth = CalendarDate & {
  currentDate: string;
  businessDaysElapsed: number;
  businessDaysRemaining: number;
  businessDaysInMonth: number;
};

const businessDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: NOVA_BUSINESS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const businessDateTimeFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: NOVA_BUSINESS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

const holidayCache = new Map<number, ReadonlySet<string>>();

const pad = (value: number): string => String(value).padStart(2, '0');

const toDateKey = ({ year, month, day }: CalendarDate): string =>
  `${year}-${pad(month)}-${pad(day)}`;

const getFormattedParts = (
  formatter: Intl.DateTimeFormat,
  date: Date,
): Map<Intl.DateTimeFormatPartTypes, string> =>
  new Map(formatter.formatToParts(date).map((part) => [part.type, part.value]));

const parseDateKey = (dateKey: string): CalendarDate => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) {
    throw new Error(`Invalid calendar date: ${dateKey}`);
  }

  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
};

const getDaysInMonth = (year: number, month: number): number =>
  new Date(Date.UTC(year, month, 0, 12)).getUTCDate();

const getWeekday = (dateKey: string): number => new Date(`${dateKey}T12:00:00.000Z`).getUTCDay();

const isWeekend = (dateKey: string): boolean => {
  const weekday = getWeekday(dateKey);
  return weekday === 0 || weekday === 6;
};

export const addNovaCalendarDays = (dateKey: string, days: number): string => {
  const { year, month, day } = parseDateKey(dateKey);
  const date = new Date(Date.UTC(year, month - 1, day + days, 12));
  return toDateKey({
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  });
};

const getNthWeekday = (
  year: number,
  month: number,
  weekday: number,
  occurrence: number,
): string => {
  const firstDate = toDateKey({ year, month, day: 1 });
  const day = 1 + ((7 + weekday - getWeekday(firstDate)) % 7) + (occurrence - 1) * 7;
  return toDateKey({ year, month, day });
};

const getMondayBefore = (year: number, month: number, day: number): string => {
  const dateKey = toDateKey({ year, month, day });
  const daysSinceMonday = (getWeekday(dateKey) + 6) % 7;
  return addNovaCalendarDays(dateKey, -daysSinceMonday || -7);
};

const getEasterSunday = (year: number): string => {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return toDateKey({ year, month, day });
};

const addObservedHoliday = (holidays: Set<string>, actualDate: string): void => {
  let observedDate = actualDate;
  while (isWeekend(observedDate) || holidays.has(observedDate)) {
    observedDate = addNovaCalendarDays(observedDate, 1);
  }
  holidays.add(observedDate);
};

export const getFederalPublicServiceHolidays = (year: number): ReadonlySet<string> => {
  const cached = holidayCache.get(year);
  if (cached) {
    return cached;
  }

  const holidays = new Set<string>();
  const easterSunday = getEasterSunday(year);

  addObservedHoliday(holidays, toDateKey({ year, month: 1, day: 1 }));
  holidays.add(addNovaCalendarDays(easterSunday, -2));
  holidays.add(addNovaCalendarDays(easterSunday, 1));
  holidays.add(getMondayBefore(year, 5, 25));
  addObservedHoliday(holidays, toDateKey({ year, month: 7, day: 1 }));
  holidays.add(getNthWeekday(year, 8, 1, 1));
  holidays.add(getNthWeekday(year, 9, 1, 1));
  addObservedHoliday(holidays, toDateKey({ year, month: 9, day: 30 }));
  holidays.add(getNthWeekday(year, 10, 1, 2));
  addObservedHoliday(holidays, toDateKey({ year, month: 11, day: 11 }));
  addObservedHoliday(holidays, toDateKey({ year, month: 12, day: 25 }));
  addObservedHoliday(holidays, toDateKey({ year, month: 12, day: 26 }));

  holidayCache.set(year, holidays);
  return holidays;
};

export const isNovaBusinessDay = (dateKey: string): boolean => {
  if (isWeekend(dateKey)) {
    return false;
  }

  const { year } = parseDateKey(dateKey);
  return !getFederalPublicServiceHolidays(year).has(dateKey);
};

export const getNovaBusinessDate = (date: Date): CalendarDate => {
  const values = getFormattedParts(businessDateFormatter, date);
  return {
    year: Number(values.get('year')),
    month: Number(values.get('month')),
    day: Number(values.get('day')),
  };
};

export const getNovaBusinessDateKey = (date: Date): string => toDateKey(getNovaBusinessDate(date));

export const getNovaBusinessDayProgress = (now: Date): number => {
  const currentDate = getNovaBusinessDateKey(now);
  if (!isNovaBusinessDay(currentDate)) {
    return 0;
  }

  const values = getFormattedParts(businessDateTimeFormatter, now);
  const secondsSinceMidnight =
    Number(values.get('hour')) * SECONDS_PER_HOUR +
    Number(values.get('minute')) * 60 +
    Number(values.get('second')) +
    now.getUTCMilliseconds() / 1000;
  const elapsedBusinessSeconds =
    secondsSinceMidnight - NOVA_BUSINESS_DAY_START_HOUR * SECONDS_PER_HOUR;

  return Math.min(1, Math.max(0, elapsedBusinessSeconds / NOVA_BUSINESS_DAY_DURATION_SECONDS));
};

const getBusinessTimeZoneOffset = (date: Date): number => {
  const values = getFormattedParts(businessDateTimeFormatter, date);
  const representedAsUTC = Date.UTC(
    Number(values.get('year')),
    Number(values.get('month')) - 1,
    Number(values.get('day')),
    Number(values.get('hour')),
    Number(values.get('minute')),
    Number(values.get('second')),
  );
  return representedAsUTC - date.getTime();
};

export const getNovaBusinessDayStart = (dateKey: string): Date => {
  const { year, month, day } = parseDateKey(dateKey);
  const utcMidnight = Date.UTC(year, month - 1, day);
  const firstCandidate = new Date(utcMidnight);
  const firstOffset = getBusinessTimeZoneOffset(firstCandidate);
  const secondCandidate = new Date(utcMidnight - firstOffset);
  const secondOffset = getBusinessTimeZoneOffset(secondCandidate);
  return new Date(utcMidnight - secondOffset);
};

export const getNovaBusinessDayEnd = (dateKey: string): Date =>
  new Date(getNovaBusinessDayStart(addNovaCalendarDays(dateKey, 1)).getTime() - 1);

export const getNovaMonthEndDate = (dateKey: string): string => {
  const { year, month } = parseDateKey(dateKey);
  return toDateKey({ year, month, day: getDaysInMonth(year, month) });
};

export const countNovaBusinessDays = (startDate: string, endDate: string): number => {
  if (startDate > endDate) {
    return 0;
  }

  let count = 0;
  for (let dateKey = startDate; dateKey <= endDate; dateKey = addNovaCalendarDays(dateKey, 1)) {
    if (isNovaBusinessDay(dateKey)) {
      count += 1;
    }
  }
  return count;
};

export const getNovaBusinessMonth = (now: Date): NovaBusinessMonth => {
  const current = getNovaBusinessDate(now);
  const currentDate = toDateKey(current);
  const monthStart = toDateKey({ ...current, day: 1 });
  const monthEnd = getNovaMonthEndDate(currentDate);
  const businessDaysElapsed = countNovaBusinessDays(monthStart, currentDate);
  const businessDaysRemaining = countNovaBusinessDays(
    addNovaCalendarDays(currentDate, 1),
    monthEnd,
  );

  return {
    ...current,
    currentDate,
    businessDaysElapsed,
    businessDaysRemaining,
    businessDaysInMonth: businessDaysElapsed + businessDaysRemaining,
  };
};
