const isSpreadsheetFormulaPrefix = (value: string): boolean => {
  for (let index = 0; index < value.length; index += 1) {
    const codePoint = value.charCodeAt(index);
    const isLeadingControlOrSpace = codePoint <= 32 || (codePoint >= 127 && codePoint <= 159);
    if (isLeadingControlOrSpace) {
      continue;
    }
    return (
      value[index] === '=' || value[index] === '+' || value[index] === '-' || value[index] === '@'
    );
  }
  return false;
};

export const escapeCsvCell = (value: string | number | null | undefined): string => {
  const cell = String(value ?? '');
  const neutralized =
    typeof value === 'string' && isSpreadsheetFormulaPrefix(cell) ? `'${cell}` : cell;
  return `"${neutralized.replaceAll('"', '""')}"`;
};
