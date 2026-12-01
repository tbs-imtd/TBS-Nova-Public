import {
  contentSafetyStrength,
  contentSafetyTextCutoff,
  contentSafetyImageCutoff,
  contentSafetySeverityLevels,
  contentSafetyLevelForStrength,
  getContentSafetyThresholdChanges,
  isContentSafetyThresholdLoosened,
  normalizeContentSafetyThresholds,
  adminUpdateContentSafetyThresholdsRequestSchema,
} from './content-safety';

const allMedium = {
  hate: 'medium',
  sexual: 'medium',
  violence: 'medium',
  selfHarm: 'medium',
} as const;

describe('Content Safety threshold contract', () => {
  it("reads missing, partial and unknown stored values as medium, Nova's fixed default", () => {
    expect(normalizeContentSafetyThresholds(undefined)).toEqual({
      unclassified: allMedium,
      protected_b: allMedium,
    });
    expect(
      normalizeContentSafetyThresholds({
        unclassified: { hate: 'low', sexual: 'off', violence: '5', selfHarm: '0' },
        protected_b: { hate: '8', sexual: ' 3', violence: 'Low' },
      }),
    ).toEqual({
      unclassified: { ...allMedium, hate: 'low', violence: '5' },
      protected_b: allMedium,
    });
  });

  it('keeps legacy cutoffs and maps every strength to its text and image cutoffs', () => {
    expect(
      contentSafetySeverityLevels.map((level) => [
        level,
        contentSafetyStrength(level),
        contentSafetyTextCutoff(level),
        contentSafetyImageCutoff(level),
      ]),
    ).toEqual([
      ['1', 7, 1, 2],
      ['low', 6, 2, 2],
      ['3', 5, 3, 2],
      ['medium', 4, 4, 4],
      ['5', 3, 5, 4],
      ['high', 2, 6, 6],
      ['7', 1, 7, 6],
    ]);
    for (const level of contentSafetySeverityLevels) {
      expect(contentSafetyLevelForStrength(contentSafetyStrength(level))).toBe(level);
    }
    for (const strength of [0, 8, 4.5, Number.NaN]) {
      expect(contentSafetyLevelForStrength(strength)).toBeUndefined();
    }
  });

  it('accepts only complete payloads with known levels and no extra keys', () => {
    const thresholds = {
      unclassified: { ...allMedium, sexual: '1', violence: '3' },
      protected_b: { hate: 'low', sexual: '5', violence: 'high', selfHarm: '7' },
    };
    const expectedUpdatedAt = '2026-11-02T14:30:00.000Z';
    for (const payload of [
      { thresholds, expectedUpdatedAt },
      { thresholds, expectedUpdatedAt: null },
    ]) {
      expect(adminUpdateContentSafetyThresholdsRequestSchema.safeParse(payload).success).toBe(true);
    }
    for (const payload of [
      {},
      { thresholds },
      { thresholds, expectedUpdatedAt: 'yesterday' },
      { thresholds: { unclassified: allMedium }, expectedUpdatedAt },
      { thresholds: { ...thresholds, secret: allMedium }, expectedUpdatedAt },
      // Even scores only exist as their legacy names; numbers and other spellings are refused.
      ...['off', '0', '2', '8', 3, 'Medium'].map((hate) => ({
        thresholds: { ...thresholds, unclassified: { ...allMedium, hate } },
        expectedUpdatedAt,
      })),
      {
        thresholds: { ...thresholds, unclassified: { ...allMedium, jailbreak: 'low' } },
        expectedUpdatedAt,
      },
      { thresholds, expectedUpdatedAt, extra: true },
    ]) {
      expect(adminUpdateContentSafetyThresholdsRequestSchema.safeParse(payload).success).toBe(
        false,
      );
    }
  });

  it('identifies loosened cells only when the strength drops', () => {
    const previous = normalizeContentSafetyThresholds({
      protected_b: { hate: '3', sexual: '3', violence: 'high' },
    });
    const next = normalizeContentSafetyThresholds({
      unclassified: { hate: 'high', violence: 'low', sexual: '5', selfHarm: '3' },
      protected_b: { hate: 'medium', sexual: 'low', violence: '7' },
    });
    const changes = getContentSafetyThresholdChanges(previous, next);
    expect(changes).toEqual([
      { classification: 'unclassified', category: 'hate', from: 'medium', to: 'high' },
      { classification: 'unclassified', category: 'sexual', from: 'medium', to: '5' },
      { classification: 'unclassified', category: 'violence', from: 'medium', to: 'low' },
      { classification: 'unclassified', category: 'selfHarm', from: 'medium', to: '3' },
      { classification: 'protected_b', category: 'hate', from: '3', to: 'medium' },
      { classification: 'protected_b', category: 'sexual', from: '3', to: 'low' },
      { classification: 'protected_b', category: 'violence', from: 'high', to: '7' },
    ]);
    expect(changes.map(isContentSafetyThresholdLoosened)).toEqual([
      true,
      true,
      false,
      false,
      true,
      false,
      true,
    ]);
  });
});
