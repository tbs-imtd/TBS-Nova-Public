const LearningEvent = require('~/models/LearningEvent');
const { ensureLearningEventRetentionIndex } = require('./LearningEventRetentionService');
const {
  LEARNING_EVENT_RETENTION_INDEX_NAME,
  learningEventRetentionSeconds,
} = require('~/models/learningEventRetention');

jest.mock('@librechat/data-schemas', () => ({
  logger: { info: jest.fn() },
}));

jest.mock('~/models/LearningEvent', () => ({
  collection: {
    collectionName: 'learningevents',
    indexes: jest.fn(),
    createIndex: jest.fn(),
  },
  db: {
    db: {
      command: jest.fn(),
    },
  },
}));

describe('LearningEventRetentionService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    LearningEvent.collection.createIndex.mockResolvedValue(LEARNING_EVENT_RETENTION_INDEX_NAME);
    LearningEvent.db.db.command.mockResolvedValue({ ok: 1 });
  });

  it('creates the TTL index when the collection has no retention index', async () => {
    LearningEvent.collection.indexes.mockResolvedValue([{ name: '_id_' }]);

    await ensureLearningEventRetentionIndex();

    expect(LearningEvent.collection.createIndex).toHaveBeenCalledWith(
      { createdAt: 1 },
      {
        name: LEARNING_EVENT_RETENTION_INDEX_NAME,
        expireAfterSeconds: learningEventRetentionSeconds,
      },
    );
    expect(LearningEvent.db.db.command).not.toHaveBeenCalled();
  });

  it('creates the TTL index when the collection does not exist yet', async () => {
    LearningEvent.collection.indexes.mockRejectedValue({
      code: 26,
      codeName: 'NamespaceNotFound',
    });

    await ensureLearningEventRetentionIndex();

    expect(LearningEvent.collection.createIndex).toHaveBeenCalledTimes(1);
  });

  it('updates an existing TTL index when the retention period changes', async () => {
    LearningEvent.collection.indexes.mockResolvedValue([
      {
        name: LEARNING_EVENT_RETENTION_INDEX_NAME,
        expireAfterSeconds: learningEventRetentionSeconds + 1,
      },
    ]);

    await ensureLearningEventRetentionIndex();

    expect(LearningEvent.db.db.command).toHaveBeenCalledWith({
      collMod: 'learningevents',
      index: {
        name: LEARNING_EVENT_RETENTION_INDEX_NAME,
        expireAfterSeconds: learningEventRetentionSeconds,
      },
    });
    expect(LearningEvent.collection.createIndex).not.toHaveBeenCalled();
  });

  it('leaves a matching TTL index unchanged', async () => {
    LearningEvent.collection.indexes.mockResolvedValue([
      {
        name: LEARNING_EVENT_RETENTION_INDEX_NAME,
        expireAfterSeconds: learningEventRetentionSeconds,
      },
    ]);

    await ensureLearningEventRetentionIndex();

    expect(LearningEvent.collection.createIndex).not.toHaveBeenCalled();
    expect(LearningEvent.db.db.command).not.toHaveBeenCalled();
  });

  it('fails closed when the database cannot verify the index', async () => {
    LearningEvent.collection.indexes.mockRejectedValue(new Error('permission denied'));

    await expect(ensureLearningEventRetentionIndex()).rejects.toThrow('permission denied');
    expect(LearningEvent.collection.createIndex).not.toHaveBeenCalled();
  });
});
