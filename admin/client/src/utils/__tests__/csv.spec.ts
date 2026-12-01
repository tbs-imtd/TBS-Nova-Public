import { escapeCsvCell } from '../csv';

describe('escapeCsvCell', () => {
  it.each(['=1+1', '+SUM(A1:A2)', '-2+3', '@SUM(A1:A2)', ' \t=HYPERLINK("https://x")'])(
    'neutralizes spreadsheet formula input %s',
    (value) => {
      expect(escapeCsvCell(value)).toBe(`"'${value.replaceAll('"', '""')}"`);
    },
  );

  it('escapes quotes without changing safe strings', () => {
    expect(escapeCsvCell('Nova "Admin"')).toBe('"Nova ""Admin"""');
  });

  it('preserves numeric values as numeric CSV cells', () => {
    expect(escapeCsvCell(-12.5)).toBe('"-12.5"');
  });
});
