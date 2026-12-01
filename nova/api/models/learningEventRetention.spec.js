const {
  DEFAULT_LEARNING_EVENT_RETENTION_DAYS,
  MIN_LEARNING_EVENT_RETENTION_DAYS,
  MAX_LEARNING_EVENT_RETENTION_DAYS,
  normalizeLearningEventRetentionDays,
} = require('./learningEventRetention');

describe('learning event retention configuration', () => {
  test.each([undefined, '', 'invalid', '90.5', NaN])(
    'uses the default for an invalid value (%p)',
    (value) => {
      expect(normalizeLearningEventRetentionDays(value)).toBe(
        DEFAULT_LEARNING_EVENT_RETENTION_DAYS,
      );
    },
  );

  it('accepts a whole-number retention period', () => {
    expect(normalizeLearningEventRetentionDays('120')).toBe(120);
  });

  it('clamps the retention period to the supported range', () => {
    expect(normalizeLearningEventRetentionDays('0')).toBe(MIN_LEARNING_EVENT_RETENTION_DAYS);
    expect(normalizeLearningEventRetentionDays('1000')).toBe(MAX_LEARNING_EVENT_RETENTION_DAYS);
  });
});
