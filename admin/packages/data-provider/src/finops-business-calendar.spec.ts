import {
  NOVA_BUSINESS_DAY_END_HOUR,
  NOVA_BUSINESS_DAY_START_HOUR,
  NOVA_BUSINESS_TIME_ZONE,
  countNovaBusinessDays,
  getFederalPublicServiceHolidays,
  getNovaBusinessDate,
  getNovaBusinessDateKey,
  getNovaBusinessDayEnd,
  getNovaBusinessDayProgress,
  getNovaBusinessDayStart,
  getNovaBusinessMonth,
  isNovaBusinessDay,
} from './finops-business-calendar';

describe('FinOps business calendar', () => {
  it('uses the canonical Eastern Canada timezone', () => {
    expect(NOVA_BUSINESS_TIME_ZONE).toBe('America/Toronto');
    expect(NOVA_BUSINESS_DAY_START_HOUR).toBe(7);
    expect(NOVA_BUSINESS_DAY_END_HOUR).toBe(17);
    expect(getNovaBusinessDate(new Date('2026-09-01T03:30:00.000Z'))).toEqual({
      year: 2026,
      month: 8,
      day: 31,
    });
    expect(getNovaBusinessDate(new Date('2026-09-01T04:30:00.000Z'))).toEqual({
      year: 2026,
      month: 9,
      day: 1,
    });
    expect(getNovaBusinessDateKey(new Date('2026-09-01T03:30:00.000Z'))).toBe('2026-08-31');
  });

  it('builds Eastern business-day boundaries across standard and daylight time', () => {
    expect(getNovaBusinessDayStart('2026-01-15').toISOString()).toBe('2026-01-15T05:00:00.000Z');
    expect(getNovaBusinessDayStart('2026-07-15').toISOString()).toBe('2026-07-15T04:00:00.000Z');
    expect(getNovaBusinessDayEnd('2026-03-08').toISOString()).toBe('2026-03-09T03:59:59.999Z');
  });

  it('weights the current Eastern business day between 7 a.m. and 5 p.m.', () => {
    expect(getNovaBusinessDayProgress(new Date('2026-01-15T11:59:59.999Z'))).toBe(0);
    expect(getNovaBusinessDayProgress(new Date('2026-01-15T12:00:00.000Z'))).toBe(0);
    expect(getNovaBusinessDayProgress(new Date('2026-01-15T17:00:00.000Z'))).toBe(0.5);
    expect(getNovaBusinessDayProgress(new Date('2026-01-15T22:00:00.000Z'))).toBe(1);
    expect(getNovaBusinessDayProgress(new Date('2026-01-15T22:00:00.001Z'))).toBe(1);
  });

  it('keeps the business-day weighting stable across daylight-saving time', () => {
    expect(getNovaBusinessDayProgress(new Date('2026-03-06T17:00:00.000Z'))).toBe(0.5);
    expect(getNovaBusinessDayProgress(new Date('2026-03-09T16:00:00.000Z'))).toBe(0.5);
  });

  it('never weights weekends or federal public-service holidays', () => {
    expect(getNovaBusinessDayProgress(new Date('2026-08-02T16:00:00.000Z'))).toBe(0);
    expect(getNovaBusinessDayProgress(new Date('2026-08-03T16:00:00.000Z'))).toBe(0);
  });

  it('builds the 2026 Eastern federal public-service holiday calendar', () => {
    expect(Array.from(getFederalPublicServiceHolidays(2026)).sort()).toEqual([
      '2026-01-01',
      '2026-04-03',
      '2026-04-06',
      '2026-05-18',
      '2026-07-01',
      '2026-08-03',
      '2026-09-07',
      '2026-09-30',
      '2026-10-12',
      '2026-11-11',
      '2026-12-25',
      '2026-12-28',
    ]);
  });

  it('moves consecutive weekend holidays to distinct weekdays', () => {
    const holidays = getFederalPublicServiceHolidays(2027);
    expect(holidays.has('2027-12-27')).toBe(true);
    expect(holidays.has('2027-12-28')).toBe(true);
  });

  it('excludes weekends and holidays from August 2026', () => {
    expect(isNovaBusinessDay('2026-08-03')).toBe(false);
    expect(isNovaBusinessDay('2026-08-04')).toBe(true);
    expect(isNovaBusinessDay('2026-08-08')).toBe(false);
    expect(countNovaBusinessDays('2026-08-01', '2026-08-31')).toBe(20);
    expect(getNovaBusinessMonth(new Date('2026-08-17T16:00:00.000Z'))).toMatchObject({
      currentDate: '2026-08-17',
      businessDaysElapsed: 10,
      businessDaysRemaining: 10,
      businessDaysInMonth: 20,
    });
  });
});
