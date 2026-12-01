import { formatMessageCreditLabel, resolveMessageUsageCost } from './credits';

describe('resolveMessageUsageCost', () => {
  it('prefers the detailed per-message cost metadata', () => {
    const usageCost = { promptTokens: 10, completionTokens: 5, totalCost: 120 };

    expect(
      resolveMessageUsageCost({
        usage: { input: 20, output: 10, cacheRead: 0, cacheWrite: 0, cost: 240 },
        usageCost,
      }),
    ).toBe(usageCost);
  });

  it('restores a displayable total from a persisted research usage rollup', () => {
    expect(
      resolveMessageUsageCost({
        usage: { input: 600, output: 300, cacheRead: 400, cacheWrite: 0, cost: 275_000 },
      }),
    ).toEqual({
      promptTokens: 600,
      cachedInputTokens: 400,
      completionTokens: 300,
      totalCost: 275_000,
    });
  });

  it('does not invent a display cost when the rollup has no authoritative cost', () => {
    expect(
      resolveMessageUsageCost({
        usage: { input: 600, output: 300, cacheRead: 0, cacheWrite: 0 },
      }),
    ).toBeUndefined();
  });
});

describe('formatMessageCreditLabel', () => {
  it('shows an explicit zero-credit label for PTU-backed usage', () => {
    expect(
      formatMessageCreditLabel({
        totalCredits: 0,
        isPtuBacked: true,
        creditsLabel: 'credits',
      }),
    ).toBe('0 credits');
  });

  it('hides zero-cost non-PTU usage', () => {
    expect(
      formatMessageCreditLabel({
        totalCredits: 0,
        isPtuBacked: false,
        creditsLabel: 'credits',
      }),
    ).toBeNull();
  });

  it('formats positive message credits', () => {
    expect(
      formatMessageCreditLabel({
        totalCredits: 12_345,
        isPtuBacked: false,
        creditsLabel: 'credits',
      }),
    ).toBe('12K credits');
  });
});
