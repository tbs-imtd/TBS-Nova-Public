const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, res, next) => {
    if (req.headers['x-auth'] === 'false') {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    req.user = {
      id: 'test-user-id',
      _id: '507f1f77bcf86cd799439011',
    };
    return next();
  },
  checkAdmin: (req, res, next) => {
    if (req.headers['x-admin'] !== 'true') {
      return res.status(403).json({ message: 'Forbidden' });
    }
    return next();
  },
}));

const KnowledgeBaseDisplayName = require('~/models/KnowledgeBaseDisplayName');
const knowledgeBaseAdminRouter = require('../admin/knowledgeBases');

describe('Admin Knowledge Base Routes', () => {
  let app;
  let mongoServer;

  beforeAll(async () => {
    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    app = express();
    app.use(express.json());
    app.use('/api/admin/knowledge-bases', knowledgeBaseAdminRouter);
  });

  afterAll(async () => {
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    await KnowledgeBaseDisplayName.deleteMany({});
  });

  it('returns 401 when request is unauthenticated', async () => {
    const response = await request(app).get('/api/admin/knowledge-bases').set('x-auth', 'false');
    expect(response.status).toBe(401);
  });

  it('returns 403 when user is not admin', async () => {
    const response = await request(app).get('/api/admin/knowledge-bases');
    expect(response.status).toBe(403);
  });

  it('creates a knowledge base with visibility and query params', async () => {
    const response = await request(app)
      .post('/api/admin/knowledge-bases')
      .set('x-admin', 'true')
      .send({
        kbId: 'kb-finance',
        displayNameEn: 'Finance',
        displayNameFr: 'Finances',
        isVisible: false,
        dataClassification: 'protected_b',
        queryParamsJson: '{"department":"finance","topK":3}',
      });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      id: expect.any(String),
      kbId: 'kb-finance',
      displayNameEn: 'Finance',
      displayNameFr: 'Finances',
      isVisible: false,
      dataClassification: ['protected_b'],
      queryParamsJson: '{"department":"finance","topK":3}',
    });
  });

  it('rejects invalid query params JSON', async () => {
    const response = await request(app)
      .post('/api/admin/knowledge-bases')
      .set('x-admin', 'true')
      .send({
        kbId: 'kb-invalid',
        queryParamsJson: '{"bad_json"',
      });

    expect(response.status).toBe(400);
    expect(response.body.message).toContain('Invalid queryParamsJson');
  });

  it('allows duplicate knowledge base IDs when query params differ', async () => {
    await KnowledgeBaseDisplayName.create({
      kbId: 'kb-duplicate',
      displayNameEn: 'Existing',
      displayNameFr: '',
      isVisible: true,
      dataClassification: 'unclassified',
      queryParamsJson: '',
    });

    const response = await request(app)
      .post('/api/admin/knowledge-bases')
      .set('x-admin', 'true')
      .send({
        kbId: 'kb-duplicate',
        queryParamsJson: '{"mode":"test"}',
      });

    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      id: expect.any(String),
      kbId: 'kb-duplicate',
      queryParamsJson: '{"mode":"test"}',
    });
  });

  it('rejects exact duplicate knowledge base variants', async () => {
    await KnowledgeBaseDisplayName.create({
      kbId: 'kb-duplicate',
      displayNameEn: 'Existing',
      displayNameFr: '',
      isVisible: true,
      dataClassification: 'unclassified',
      queryParamsJson: '{"mode":"test"}',
    });

    const response = await request(app)
      .post('/api/admin/knowledge-bases')
      .set('x-admin', 'true')
      .send({
        kbId: 'kb-duplicate',
        queryParamsJson: '{"mode":"test"}',
      });

    expect(response.status).toBe(409);
  });

  it('updates knowledge base fields', async () => {
    const knowledgeBase = await KnowledgeBaseDisplayName.create({
      kbId: 'kb-update',
      displayNameEn: 'Old EN',
      displayNameFr: 'Old FR',
      isVisible: true,
      dataClassification: 'unclassified',
      queryParamsJson: '',
    });

    const response = await request(app)
      .put(`/api/admin/knowledge-bases/${knowledgeBase._id.toString()}`)
      .set('x-admin', 'true')
      .send({
        displayNameEn: 'New EN',
        isVisible: false,
        dataClassification: 'protected_b',
        queryParamsJson: '{"k":2}',
      });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      kbId: 'kb-update',
      displayNameEn: 'New EN',
      displayNameFr: 'Old FR',
      isVisible: false,
      dataClassification: ['protected_b'],
      queryParamsJson: '{"k":2}',
    });
  });

  it('lists all knowledge bases', async () => {
    await KnowledgeBaseDisplayName.create([
      {
        kbId: 'kb-b',
        displayNameEn: 'B',
        displayNameFr: 'B',
        isVisible: true,
        dataClassification: 'protected_b',
        queryParamsJson: '',
      },
      {
        kbId: 'kb-a',
        displayNameEn: 'A',
        displayNameFr: 'A',
        isVisible: false,
        dataClassification: 'unclassified',
        queryParamsJson: '{"scope":"all"}',
      },
    ]);

    const response = await request(app).get('/api/admin/knowledge-bases').set('x-admin', 'true');

    expect(response.status).toBe(200);
    expect(response.body.knowledgeBases).toHaveLength(2);
    expect(response.body.knowledgeBases[0].id).toEqual(expect.any(String));
    expect(response.body.knowledgeBases[0].kbId).toBe('kb-a');
    expect(response.body.knowledgeBases[0].dataClassification).toEqual(['unclassified']);
    expect(response.body.knowledgeBases[1].kbId).toBe('kb-b');
    expect(response.body.knowledgeBases[1].dataClassification).toEqual(['protected_b']);
  });

  it('deletes a knowledge base', async () => {
    const knowledgeBase = await KnowledgeBaseDisplayName.create({
      kbId: 'kb-delete',
      displayNameEn: 'Delete me',
      displayNameFr: '',
      isVisible: true,
      dataClassification: 'unclassified',
      queryParamsJson: '',
    });

    const response = await request(app)
      .delete(`/api/admin/knowledge-bases/${knowledgeBase._id.toString()}`)
      .set('x-admin', 'true');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({
      id: knowledgeBase._id.toString(),
      kbId: 'kb-delete',
      removed: true,
    });
  });

  it('creates and updates knowledge bases with multiple classifications', async () => {
    const createResponse = await request(app)
      .post('/api/admin/knowledge-bases')
      .set('x-admin', 'true')
      .send({
        kbId: 'kb-both',
        displayNameEn: 'Both EN',
        displayNameFr: 'Both FR',
        dataClassification: ['unclassified', 'protected_b'],
      });

    expect(createResponse.status).toBe(201);
    expect(createResponse.body.dataClassification).toEqual(['unclassified', 'protected_b']);

    const stored = await KnowledgeBaseDisplayName.findById(createResponse.body.id).lean();
    expect(stored.dataClassification).toEqual(['unclassified', 'protected_b']);

    const updateResponse = await request(app)
      .put(`/api/admin/knowledge-bases/${createResponse.body.id}`)
      .set('x-admin', 'true')
      .send({
        displayNameEn: 'Both EN Updated',
        dataClassification: ['unclassified', 'protected_b'],
      });

    expect(updateResponse.status).toBe(200);
    expect(updateResponse.body.dataClassification).toEqual(['unclassified', 'protected_b']);
  });

  it('rejects invalid dataClassification values', async () => {
    const response = await request(app)
      .post('/api/admin/knowledge-bases')
      .set('x-admin', 'true')
      .send({
        kbId: 'kb-invalid-class',
        dataClassification: ['secret'],
      });

    expect(response.status).toBe(400);
    expect(response.body.message).toMatch(/dataClassification must be a non-empty array/);
  });
});
