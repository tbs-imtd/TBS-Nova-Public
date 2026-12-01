const express = require('express');
const request = require('supertest');

const mockCreateMemory = jest.fn();
const mockGetAllUserMemories = jest.fn();
const mockSetMemory = jest.fn();

jest.mock('@librechat/api', () => ({
  Tokenizer: {
    getTokenCount: jest.fn(() => 4),
  },
  generateCheckAccess: () => (_req, _res, next) => next(),
}));

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (_req, _res, next) => next(),
  configMiddleware: (req, _res, next) => {
    req.config = { memory: { charLimit: 10000, tokenLimit: 10000 } };
    next();
  },
}));

jest.mock('~/models', () => ({
  getRoleByName: jest.fn(),
  createMemory: (...args) => mockCreateMemory(...args),
  getAllUserMemories: (...args) => mockGetAllUserMemories(...args),
  setMemory: (...args) => mockSetMemory(...args),
  deleteMemory: jest.fn(),
  toggleUserMemories: jest.fn(),
}));

const memoriesRouter = require('../memories');

function createApp() {
  const app = express();
  app.use((req, _res, next) => {
    req.user = { id: '507f1f77bcf86cd799439011', role: 'USER' };
    next();
  });
  app.use('/api/memories', memoriesRouter);
  return app;
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe('memory route key validation', () => {
  it('returns 400 before create when a memory key contains invalid characters', async () => {
    const app = createApp();

    const res = await request(app)
      .post('/api/memories')
      .send({ key: 'qa_language_123', value: 'Remember this.' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Key must only contain lowercase letters and underscores.');
    expect(mockCreateMemory).not.toHaveBeenCalled();
  });

  it('creates a memory when the key only contains lowercase letters and underscores', async () => {
    const app = createApp();
    const memory = {
      key: 'qa_language_alpha',
      value: 'The user prefers English.',
      tokenCount: 4,
    };
    mockCreateMemory.mockResolvedValue({ ok: true });
    mockGetAllUserMemories.mockResolvedValue([memory]);

    const res = await request(app)
      .post('/api/memories')
      .send({ key: 'qa_language_alpha', value: 'The user prefers English.' });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ created: true, memory });
    expect(mockCreateMemory).toHaveBeenCalledWith({
      userId: '507f1f77bcf86cd799439011',
      key: 'qa_language_alpha',
      value: 'The user prefers English.',
      tokenCount: 4,
    });
  });

  it('returns 400 before update when a replacement key contains invalid characters', async () => {
    const app = createApp();

    const res = await request(app)
      .patch('/api/memories/qa_language_alpha')
      .send({ key: 'qa_language_123', value: 'Updated value.' });

    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Key must only contain lowercase letters and underscores.');
    expect(mockSetMemory).not.toHaveBeenCalled();
  });
});
