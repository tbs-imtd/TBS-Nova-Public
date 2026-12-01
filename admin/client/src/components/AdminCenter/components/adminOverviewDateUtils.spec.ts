import {
  MAX_DATE_RANGE_DAYS,
  formatCalendarDateKey,
  getInclusiveDateRangeDayCount,
  isDateRangeWithinLimit,
} from './adminOverviewDateUtils';
import { getDateRange } from './DateRangeSelector';

describe('formatCalendarDateKey', () => {
  it('anchors report presets to an explicitly supplied calendar date', () => {
    const reference = new Date(2027, 0, 1);
    const month = getDateRange('thisMonth', undefined, undefined, reference);
    const lastWeek = getDateRange('last7days', undefined, undefined, reference);
    expect(formatCalendarDateKey(month.startDate)).toBe('2027-01-01');
    expect(formatCalendarDateKey(month.endDate)).toBe('2027-01-01');
    expect(formatCalendarDateKey(lastWeek.startDate)).toBe('2026-12-26');
    expect(formatCalendarDateKey(lastWeek.endDate)).toBe('2027-01-01');
  });
  it('serializes the selected local calendar date without UTC conversion', () => {
    const selectedDate = new Date(2026, 7, 10, 23, 59, 59);

    expect(formatCalendarDateKey(selectedDate)).toBe('2026-08-10');
  });

  it('accepts exactly 365 inclusive calendar days', () => {
    const startDate = new Date(2025, 7, 27);
    const endDate = new Date(2026, 7, 26);

    expect(getInclusiveDateRangeDayCount(startDate, endDate)).toBe(MAX_DATE_RANGE_DAYS);
    expect(isDateRangeWithinLimit(startDate, endDate)).toBe(true);
  });

  it('rejects 366 days and reversed ranges', () => {
    const startDate = new Date(2025, 7, 26);
    const endDate = new Date(2026, 7, 26);

    expect(getInclusiveDateRangeDayCount(startDate, endDate)).toBe(366);
    expect(isDateRangeWithinLimit(startDate, endDate)).toBe(false);
    expect(isDateRangeWithinLimit(endDate, startDate)).toBe(false);
  });
});
