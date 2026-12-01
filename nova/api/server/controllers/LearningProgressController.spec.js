const { getISOWeekKey } = require('./LearningProgressController');

describe('getISOWeekKey', () => {
  it.each([
    ['2026-08-06T12:00:00.000Z', '2026-W32'],
    ['2021-01-04T00:00:00.000Z', '2021-W01'],
    ['2020-12-31T23:59:59.000Z', '2020-W53'],
    ['2021-01-01T00:00:00.000Z', '2020-W53'],
    ['2016-01-03T00:00:00.000Z', '2015-W53'],
    ['2026-01-01T00:00:00.000Z', '2026-W01'],
  ])('maps %s to ISO week %s', (isoDate, expected) => {
    expect(getISOWeekKey(new Date(isoDate))).toBe(expected);
  });

  it('assigns the same key to every day of one ISO week', () => {
    const monday = new Date('2026-08-03T00:00:00.000Z');
    const sunday = new Date('2026-08-09T23:59:59.000Z');
    expect(getISOWeekKey(monday)).toBe(getISOWeekKey(sunday));
    expect(getISOWeekKey(monday)).toBe('2026-W32');
  });
});
