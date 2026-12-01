import { format, isValid, differenceInCalendarDays } from 'date-fns';

export const MAX_DATE_RANGE_DAYS = 365;
export const formatCalendarDateKey = (date: Date): string => format(date, 'yyyy-MM-dd');

export const getInclusiveDateRangeDayCount = (startDate: Date, endDate: Date): number =>
  differenceInCalendarDays(endDate, startDate) + 1;

export const isDateRangeWithinLimit = (startDate: Date, endDate: Date): boolean =>
  isValid(startDate) &&
  isValid(endDate) &&
  startDate <= endDate &&
  getInclusiveDateRangeDayCount(startDate, endDate) <= MAX_DATE_RANGE_DAYS;
