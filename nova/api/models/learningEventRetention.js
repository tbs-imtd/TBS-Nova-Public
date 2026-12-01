const DEFAULT_LEARNING_EVENT_RETENTION_DAYS = 90;
const MIN_LEARNING_EVENT_RETENTION_DAYS = 1;
const MAX_LEARNING_EVENT_RETENTION_DAYS = 365;
const LEARNING_EVENT_RETENTION_INDEX_NAME = 'learning_event_retention_ttl';
const SECONDS_PER_DAY = 24 * 60 * 60;

const normalizeLearningEventRetentionDays = (value) => {
  if (value == null || String(value).trim() === '') {
    return DEFAULT_LEARNING_EVENT_RETENTION_DAYS;
  }

  const parsed = Number(value);
  if (!Number.isInteger(parsed)) {
    return DEFAULT_LEARNING_EVENT_RETENTION_DAYS;
  }

  return Math.min(
    MAX_LEARNING_EVENT_RETENTION_DAYS,
    Math.max(MIN_LEARNING_EVENT_RETENTION_DAYS, parsed),
  );
};

const learningEventRetentionDays = normalizeLearningEventRetentionDays(
  process.env.LEARNING_EVENT_RETENTION_DAYS,
);
const learningEventRetentionSeconds = learningEventRetentionDays * SECONDS_PER_DAY;

module.exports = {
  DEFAULT_LEARNING_EVENT_RETENTION_DAYS,
  MIN_LEARNING_EVENT_RETENTION_DAYS,
  MAX_LEARNING_EVENT_RETENTION_DAYS,
  LEARNING_EVENT_RETENTION_INDEX_NAME,
  learningEventRetentionDays,
  learningEventRetentionSeconds,
  normalizeLearningEventRetentionDays,
};
