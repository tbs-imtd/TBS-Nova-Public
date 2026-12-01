const requireLearningProgressSync = require('./requireLearningProgressSync');

const createRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe('requireLearningProgressSync', () => {
  afterEach(() => {
    delete process.env.LEARNING_PROGRESS_SYNC;
  });

  it('rejects writes while the rollout flag is disabled', () => {
    const res = createRes();
    const next = jest.fn();
    requireLearningProgressSync({}, res, next);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'LEARNING_PROGRESS_SYNC_DISABLED' }),
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('allows writes only when the rollout flag is enabled', () => {
    process.env.LEARNING_PROGRESS_SYNC = 'true';
    const res = createRes();
    const next = jest.fn();
    requireLearningProgressSync({}, res, next);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
