const { logger } = require('@librechat/data-schemas');
const LearningEvent = require('~/models/LearningEvent');
const {
  LEARNING_EVENT_RETENTION_INDEX_NAME,
  learningEventRetentionDays,
  learningEventRetentionSeconds,
} = require('~/models/learningEventRetention');

const isMissingCollectionError = (error) =>
  error?.code === 26 || error?.codeName === 'NamespaceNotFound';

const getRetentionIndex = async () => {
  try {
    const indexes = await LearningEvent.collection.indexes();
    return indexes.find((index) => index.name === LEARNING_EVENT_RETENTION_INDEX_NAME) ?? null;
  } catch (error) {
    if (isMissingCollectionError(error)) {
      return null;
    }
    throw error;
  }
};

const createRetentionIndex = () =>
  LearningEvent.collection.createIndex(
    { createdAt: 1 },
    {
      name: LEARNING_EVENT_RETENTION_INDEX_NAME,
      expireAfterSeconds: learningEventRetentionSeconds,
    },
  );

const updateRetentionIndex = () =>
  LearningEvent.db.db.command({
    collMod: LearningEvent.collection.collectionName,
    index: {
      name: LEARNING_EVENT_RETENTION_INDEX_NAME,
      expireAfterSeconds: learningEventRetentionSeconds,
    },
  });

const ensureLearningEventRetentionIndex = async () => {
  const existingIndex = await getRetentionIndex();

  if (!existingIndex) {
    await createRetentionIndex();
  } else if (existingIndex.expireAfterSeconds !== learningEventRetentionSeconds) {
    await updateRetentionIndex();
  }

  logger.info(
    `[LearningEventRetention] Learning events expire after ${learningEventRetentionDays} days.`,
  );
};

module.exports = {
  ensureLearningEventRetentionIndex,
};
