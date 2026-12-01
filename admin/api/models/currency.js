const USD_TO_CAD_RATE = 1.35;
const CREDITS_PER_CAD = 1_000_000;

const usdToCad = (usd) => usd * USD_TO_CAD_RATE;
const usdToCadCredits = (usd) => Math.round(usdToCad(usd) * CREDITS_PER_CAD);

module.exports = {
  USD_TO_CAD_RATE,
  CREDITS_PER_CAD,
  usdToCad,
  usdToCadCredits,
};
