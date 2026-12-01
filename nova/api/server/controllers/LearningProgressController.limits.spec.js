const {
  applyLearningProgressOperations,
  migrateLearningProgressV1,
} = require('./LearningProgressController');

jest.mock('~/models/LearningProgress');

const createRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe('learning progress request limits', () => {
  it('rejects more than 100 operations before reading storage', async () => {
    const res = createRes();
    await applyLearningProgressOperations(
      {
        user: { id: '507f1f77bcf86cd799439011' },
        body: {
          generation: 0,
          mutationId: 'oversized',
          mutationCreatedAt: Date.now(),
          operations: Array.from({ length: 101 }, () => ({
            type: 'path_started',
            pathId: 'everyday-nova',
          })),
        },
      },
      res,
    );
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('rejects malformed mutation envelopes before reading storage', async () => {
    const res = createRes();
    await migrateLearningProgressV1(
      {
        user: { id: '507f1f77bcf86cd799439011' },
        body: { generation: -1, mutationId: '' },
      },
      res,
    );
    expect(res.status).toHaveBeenCalledWith(400);
  });
});
