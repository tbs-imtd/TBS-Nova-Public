const express = require('express');
const request = require('supertest');

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, res, next) => {
    if (!req.headers.authorization) {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    req.user = { id: '507f1f77bcf86cd799439011' };
    next();
  },
}));

jest.mock('~/server/middleware/roles/capabilities', () => ({
  requireCapability: (capability) => (req, res, next) => {
    const header = capability === 'access:admin' ? 'x-admin-access' : 'x-read-usage';
    if (req.headers[header] !== 'true') {
      return res.status(403).json({ message: 'Forbidden' });
    }
    next();
  },
}));

jest.mock('~/server/middleware/limiters/learningEventLimiter', () => ({
  learningEventLimiter: (req, res, next) => {
    if (req.headers['x-learning-event-limited'] === 'true') {
      return res.status(429).json({ message: 'Too many learning event requests. Try again later' });
    }
    next();
  },
}));

jest.mock('~/server/middleware/limiters/learningProgressLimiter', () => ({
  learningProgressLimiter: (req, res, next) => {
    if (req.headers['x-learning-progress-limited'] === 'true') {
      return res
        .status(429)
        .json({ message: 'Too many learning progress requests. Try again later' });
    }
    next();
  },
}));

jest.mock('~/server/controllers/LearningController', () => ({
  recordLearningEvent: (_req, res) => res.status(201).json({ success: true }),
  getAdminLearningSummary: (_req, res) => res.status(200).json({ totals: { events: 0 } }),
}));

jest.mock('~/server/controllers/LearningProgressController', () => ({
  getLearningProgress: (_req, res) => res.status(200).json({ progress: null }),
  applyLearningProgressOperations: (_req, res) =>
    res.status(200).json({ progress: { schemaVersion: 2 } }),
  resetLearningProgress: (_req, res) =>
    res.status(200).json({ progress: { schemaVersion: 2, generation: 1 } }),
  migrateLearningProgressV1: (_req, res) =>
    res.status(200).json({ progress: { schemaVersion: 2 } }),
  syncLegacyLearningProgress: (_req, res) =>
    res.status(200).json({ progress: { schemaVersion: 2 } }),
}));

const router = require('./learning');

const app = express();
app.use(express.json());
app.use('/api/learning', router);

describe('learning routes', () => {
  beforeAll(() => {
    process.env.LEARNING_PROGRESS_SYNC = 'true';
  });

  afterAll(() => {
    delete process.env.LEARNING_PROGRESS_SYNC;
  });

  it('requires authentication to record events', async () => {
    const res = await request(app)
      .post('/api/learning/events')
      .send({ eventName: 'hub_opened' })
      .expect(401);

    expect(res.body).toEqual({ message: 'Unauthorized' });
  });

  it('allows authenticated users to record events', async () => {
    const res = await request(app)
      .post('/api/learning/events')
      .set('Authorization', 'Bearer test')
      .send({ eventName: 'hub_opened' })
      .expect(201);

    expect(res.body).toEqual({ success: true });
  });

  it('rate limits excessive learning event writes', async () => {
    const res = await request(app)
      .post('/api/learning/events')
      .set('Authorization', 'Bearer test')
      .set('X-Learning-Event-Limited', 'true')
      .send({ eventName: 'hub_opened' })
      .expect(429);

    expect(res.body).toEqual({
      message: 'Too many learning event requests. Try again later',
    });
  });

  it('requires authentication to read learning progress', async () => {
    const res = await request(app).get('/api/learning/progress').expect(401);

    expect(res.body).toEqual({ message: 'Unauthorized' });
  });

  it('allows authenticated users to read their learning progress', async () => {
    const res = await request(app)
      .get('/api/learning/progress')
      .set('Authorization', 'Bearer test')
      .expect(200);

    expect(res.body).toEqual({ progress: null });
  });

  it('requires authentication to sync learning progress', async () => {
    const res = await request(app)
      .post('/api/learning/progress/operations')
      .send({ generation: 0, mutationId: 'test', operations: [] })
      .expect(401);

    expect(res.body).toEqual({ message: 'Unauthorized' });
  });

  it('allows authenticated users to sync learning progress', async () => {
    const res = await request(app)
      .post('/api/learning/progress/operations')
      .set('Authorization', 'Bearer test')
      .send({ generation: 0, mutationId: 'test', operations: [] })
      .expect(200);

    expect(res.body).toEqual({ progress: { schemaVersion: 2 } });
  });

  it('keeps the gated legacy PUT available during the deployment transition', async () => {
    const res = await request(app)
      .put('/api/learning/progress')
      .set('Authorization', 'Bearer test')
      .send({ checklistByModule: { 'getting-started': ['item-1'] } })
      .expect(200);

    expect(res.body).toEqual({ progress: { schemaVersion: 2 } });
  });

  it('rate limits excessive learning progress writes', async () => {
    const res = await request(app)
      .post('/api/learning/progress/operations')
      .set('Authorization', 'Bearer test')
      .set('X-Learning-Progress-Limited', 'true')
      .send({ generation: 0, mutationId: 'test', operations: [] })
      .expect(429);

    expect(res.body).toEqual({
      message: 'Too many learning progress requests. Try again later',
    });
  });

  it('requires admin-surface access to read learning summaries', async () => {
    const res = await request(app)
      .get('/api/learning/summary')
      .set('Authorization', 'Bearer test')
      .expect(403);

    expect(res.body).toEqual({ message: 'Forbidden' });
  });

  it('does not let usage-read access bypass the admin boundary', async () => {
    const res = await request(app)
      .get('/api/learning/summary')
      .set('Authorization', 'Bearer test')
      .set('X-Read-Usage', 'true')
      .expect(403);

    expect(res.body).toEqual({ message: 'Forbidden' });
  });

  it('requires usage-read access within the admin surface', async () => {
    const res = await request(app)
      .get('/api/learning/summary')
      .set('Authorization', 'Bearer test')
      .set('X-Admin-Access', 'true')
      .expect(403);

    expect(res.body).toEqual({ message: 'Forbidden' });
  });

  it('allows authorized admins to read learning summaries', async () => {
    const res = await request(app)
      .get('/api/learning/summary')
      .set('Authorization', 'Bearer test')
      .set('X-Admin-Access', 'true')
      .set('X-Read-Usage', 'true')
      .expect(200);

    expect(res.body).toEqual({ totals: { events: 0 } });
  });
});
