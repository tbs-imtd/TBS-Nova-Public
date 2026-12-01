const LearningEvent = require('./LearningEvent');
const {
  LEARNING_EVENT_RETENTION_INDEX_NAME,
  learningEventRetentionSeconds,
} = require('./learningEventRetention');

describe('LearningEvent model indexes', () => {
  it('declares the configured TTL index on creation time', () => {
    const retentionIndex = LearningEvent.schema
      .indexes()
      .find(([, options]) => options.name === LEARNING_EVENT_RETENTION_INDEX_NAME);

    expect(retentionIndex).toEqual([
      { createdAt: 1 },
      {
        name: LEARNING_EVENT_RETENTION_INDEX_NAME,
        expireAfterSeconds: learningEventRetentionSeconds,
        background: true,
      },
    ]);
  });
});
