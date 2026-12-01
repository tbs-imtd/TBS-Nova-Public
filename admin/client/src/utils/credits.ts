export const CREDITS_PER_CAD = 1_000_000;

const formatCompactValue = (value: number, divisor: number, suffix: string) => {
  const compact = value / divisor;
  const decimals = compact >= 10 ? 0 : 1;
  return `${compact.toFixed(decimals)}${suffix}`;
};

export const formatCredits = (credits: number): string => {
  if (!Number.isFinite(credits)) {
    return '0';
  }

  const sign = credits < 0 ? '-' : '';
  const abs = Math.abs(credits);

  if (abs > 0 && abs < 1) {
    return `${sign}<1`;
  }

  if (abs >= 999_500_000_000) {
    return `${sign}${formatCompactValue(abs, 1_000_000_000_000, 'T')}`;
  }
  if (abs >= 999_500_000) {
    return `${sign}${formatCompactValue(abs, 1_000_000_000, 'B')}`;
  }
  if (abs >= 999_500) {
    return `${sign}${formatCompactValue(abs, 1_000_000, 'M')}`;
  }
  if (abs >= 1_000) {
    return `${sign}${formatCompactValue(abs, 1_000, 'K')}`;
  }

  return `${sign}${new Intl.NumberFormat().format(Math.round(abs))}`;
};
