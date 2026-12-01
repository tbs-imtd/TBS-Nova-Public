const { logger } = require('@librechat/data-schemas');
const LearningEvent = require('~/models/LearningEvent');
const { recordLearningEvent, getAdminLearningSummary } = require('./LearningController');

jest.mock('@librechat/data-schemas', () => ({
  logger: {
    error: jest.fn(),
  },
}));

jest.mock('~/models/LearningEvent', () => ({
  create: jest.fn(),
  countDocuments: jest.fn(),
  aggregate: jest.fn(),
}));

const createRes = () => {
  const res = {};
  res.status = jest.fn().mockReturnValue(res);
  res.json = jest.fn().mockReturnValue(res);
  return res;
};

describe('LearningController', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    LearningEvent.aggregate.mockResolvedValue([]);
    LearningEvent.countDocuments.mockResolvedValue(0);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('recordLearningEvent', () => {
    it('returns 401 when user is missing', async () => {
      const req = { body: { eventName: 'hub_opened' } };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ message: 'Unauthorized' });
      expect(LearningEvent.create).not.toHaveBeenCalled();
    });

    it('returns 400 for invalid eventName', async () => {
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: { eventName: 'Invalid Event Name' },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Invalid eventName' });
      expect(LearningEvent.create).not.toHaveBeenCalled();
    });

    it('returns 400 for invalid metadata shape', async () => {
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: {
          eventName: 'hub_opened',
          metadata: 'invalid',
        },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Invalid metadata' });
      expect(LearningEvent.create).not.toHaveBeenCalled();
    });

    it('returns 400 for oversized metadata payload', async () => {
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: {
          eventName: 'hub_opened',
          metadata: { payload: 'a'.repeat(4100) },
        },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(res.json).toHaveBeenCalledWith({ message: 'Invalid metadata' });
      expect(LearningEvent.create).not.toHaveBeenCalled();
    });

    it('creates event and returns event id for valid payload', async () => {
      LearningEvent.create.mockResolvedValue({
        _id: '679fba2a571f208f66ea7cca',
      });

      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: {
          eventName: 'module_opened',
          moduleId: 'getting-started',
          audience: 'beginner',
          metadata: { templateId: 'tmpl-1' },
        },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(LearningEvent.create).toHaveBeenCalledWith({
        user: '507f1f77bcf86cd799439011',
        eventName: 'module_opened',
        moduleId: 'getting-started',
        audience: 'beginner',
        source: 'learning_hub',
        locale: null,
        metadata: { templateId: 'tmpl-1' },
      });
      expect(res.status).toHaveBeenCalledWith(201);
      expect(res.json).toHaveBeenCalledWith({
        success: true,
        eventId: '679fba2a571f208f66ea7cca',
      });
    });

    it('returns 500 when create throws', async () => {
      LearningEvent.create.mockRejectedValue(new Error('db down'));
      const req = {
        user: { id: '507f1f77bcf86cd799439011' },
        body: { eventName: 'hub_opened' },
      };
      const res = createRes();

      await recordLearningEvent(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ message: 'Error recording learning event' });
      expect(logger.error).toHaveBeenCalled();
    });
  });

  describe('getAdminLearningSummary', () => {
    it('clamps days to max window and returns aggregate payload', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-02-09T00:00:00.000Z').getTime());
      LearningEvent.countDocuments.mockResolvedValue(12);
      LearningEvent.aggregate
        .mockResolvedValueOnce([{ total: 3 }])
        .mockResolvedValueOnce([{ key: 'hub_opened', count: 7 }])
        .mockResolvedValueOnce([{ key: 'getting-started', count: 4 }])
        .mockResolvedValueOnce([{ key: 'beginner', count: 6 }])
        .mockResolvedValueOnce([{ date: '2026-02-08', count: 2 }]);

      const req = { query: { days: '999' } };
      const res = createRes();

      await getAdminLearningSummary(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      const payload = res.json.mock.calls[0][0];
      expect(payload.windowDays).toBe(365);
      expect(payload.totals).toEqual({ events: 12, uniqueUsers: 3 });
      expect(payload.byEvent).toEqual([{ key: 'hub_opened', count: 7 }]);
      expect(payload.byModule).toEqual([{ key: 'getting-started', count: 4 }]);
      expect(payload.byAudience).toEqual([{ key: 'beginner', count: 6 }]);
      expect(payload.daily).toEqual([{ date: '2026-02-08', count: 2 }]);

      const matchStage = LearningEvent.countDocuments.mock.calls[0][0];
      expect(matchStage.source).toBe('learning_hub');
      expect(matchStage.createdAt.$gte).toBeInstanceOf(Date);
    });

    it('uses 30 day default when days is invalid', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(new Date('2026-02-09T00:00:00.000Z').getTime());
      const req = { query: { days: 'invalid' } };
      const res = createRes();

      await getAdminLearningSummary(req, res);

      expect(res.status).toHaveBeenCalledWith(200);
      const payload = res.json.mock.calls[0][0];
      expect(payload.windowDays).toBe(30);
      expect(payload.totals.uniqueUsers).toBe(0);
    });

    it('returns 500 when aggregate query fails', async () => {
      LearningEvent.countDocuments.mockRejectedValue(new Error('aggregate failed'));
      const req = { query: {} };
      const res = createRes();

      await getAdminLearningSummary(req, res);

      expect(res.status).toHaveBeenCalledWith(500);
      expect(res.json).toHaveBeenCalledWith({ message: 'Error fetching learning summary' });
      expect(logger.error).toHaveBeenCalled();
    });
  });
});
