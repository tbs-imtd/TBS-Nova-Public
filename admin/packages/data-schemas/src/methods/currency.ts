export const USD_TO_CAD_RATE = 1.35;
export const CREDITS_PER_CAD = 1_000_000;

export const usdToCad = (usd: number): number => usd * USD_TO_CAD_RATE;
export const usdToCadCredits = (usd: number): number =>
  Math.round(usdToCad(usd) * CREDITS_PER_CAD);
