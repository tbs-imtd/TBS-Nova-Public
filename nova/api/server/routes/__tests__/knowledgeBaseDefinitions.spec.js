const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (req, res, next) => {
    if (req.headers['x-auth'] === 'false') {
      return res.status(401).json({ message: 'Unauthorized' });
    }
    req.user = { id: 'test-user-id' };
    return next();
  },
}));

jest.mock('~/models/Conversation', () => ({
  getConvo: jest.fn(),
}));

jest.mock('~/models/Agent', () => ({
  getAgent: jest.fn(),
}));

jest.mock('~/server/services/ProtectedBService', () => ({
  getProtectedBConfig: jest.fn().mockResolvedValue({
    enabled: true,
    defaultAgentId: 'agent-protected',
  }),
  isProtectedBClassification: jest.fn((value) => value === 'protected_b'),
  resolveConversationClassificationState: jest.fn(({ conversation, agent, body }) => {
    const isProtected =
      conversation?.dataClassification === 'protected_b' ||
      agent?.dataClassification === 'protected_b' ||
      body?.agent_id === 'agent-protected';

    return {
      classificationMode: isProtected ? 'protected_b' : 'unclassified',
      dataClassification: isProtected ? 'protected_b' : 'unclassified',
    };
  }),
}));

const KnowledgeBaseDisplayName = require('~/models/KnowledgeBaseDisplayName');
const { getConvo } = require('~/models/Conversation');
const { getAgent } = require('~/models/Agent');
const knowledgeBaseDefinitionsRouter = require('../knowledgeBaseDefinitions');

describe('Knowledge Base Definitions Route', () => {
  let app;
  let mongoServer;
  let originalKbRagUrl;
  let originalRagUrl;

  beforeAll(async () => {
    originalKbRagUrl = process.env.KB_RAG_API_URL;
    originalRagUrl = process.env.RAG_API_URL;

    mongoServer = await MongoMemoryServer.create();
    await mongoose.connect(mongoServer.getUri());

    app = express();
    app.use(express.json());
    app.use('/api/knowledgebases', knowledgeBaseDefinitionsRouter);
  });

  afterAll(async () => {
    process.env.KB_RAG_API_URL = originalKbRagUrl;
    process.env.RAG_API_URL = originalRagUrl;
    await mongoose.disconnect();
    await mongoServer.stop();
  });

  beforeEach(async () => {
    process.env.KB_RAG_API_URL = 'https://kb-rag.example.com';
    await KnowledgeBaseDisplayName.deleteMany({});
    getConvo.mockResolvedValue(null);
    getAgent.mockResolvedValue(null);
  });

  it('returns only visible knowledge bases with locale-aware names', async () => {
    await KnowledgeBaseDisplayName.create([
      {
        kbId: 'kb-budget',
        displayNameEn: 'Budget',
        displayNameFr: 'Budget FR',
        isVisible: true,
        dataClassification: 'unclassified',
        queryParamsJson: '',
      },
      {
        kbId: 'kb-policy',
        displayNameEn: 'Policy',
        displayNameFr: '',
        isVisible: true,
        dataClassification: 'protected_b',
        queryParamsJson: '',
      },
      {
        kbId: 'kb-hidden',
        displayNameEn: 'Hidden',
        displayNameFr: 'Cache',
        isVisible: false,
        dataClassification: 'unclassified',
        queryParamsJson: '',
      },
    ]);

    const frenchResponse = await request(app)
      .get('/api/knowledgebases')
      .set('Accept-Language', 'fr-CA');
    expect(frenchResponse.status).toBe(200);
    expect(frenchResponse.body).toHaveLength(1);
    expect(frenchResponse.body.map((kb) => kb.kbId)).toEqual(['kb-budget']);
    expect(frenchResponse.body[0].id).toEqual(expect.any(String));
    expect(frenchResponse.body[0].nameKey).toBe('Budget FR');
    expect(frenchResponse.body[0].dataClassification).toBe('unclassified');

    const englishResponse = await request(app)
      .get('/api/knowledgebases')
      .set('Accept-Language', 'en-US');
    expect(englishResponse.status).toBe(200);
    expect(englishResponse.body).toHaveLength(1);
    expect(englishResponse.body[0].nameKey).toBe('Budget');
    expect(englishResponse.body[0].category).toBe('private');
    expect(englishResponse.body[0].global).toBe(true);
  });

  it('returns visible KBs even when KB RAG URL is not configured', async () => {
    delete process.env.KB_RAG_API_URL;
    delete process.env.RAG_API_URL;

    await KnowledgeBaseDisplayName.create({
      kbId: 'kb-budget',
      displayNameEn: 'Budget',
      displayNameFr: 'Budget FR',
      isVisible: true,
      dataClassification: 'unclassified',
      queryParamsJson: '',
    });

    const response = await request(app).get('/api/knowledgebases');
    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(1);
    expect(response.body[0].kbId).toBe('kb-budget');
  });

  it('returns only the classification-matching kbId variants as attachable definitions', async () => {
    getAgent.mockResolvedValue({ id: 'agent-protected', dataClassification: 'protected_b' });
    const [, secondVariant] = await KnowledgeBaseDisplayName.create([
      {
        kbId: 'kb-budget',
        displayNameEn: 'Budget Default',
        displayNameFr: '',
        isVisible: true,
        dataClassification: 'unclassified',
        queryParamsJson: '',
      },
      {
        kbId: 'kb-budget',
        displayNameEn: 'Budget Strict',
        displayNameFr: '',
        isVisible: true,
        dataClassification: 'protected_b',
        queryParamsJson: '{"mode":"strict"}',
      },
    ]);

    const response = await request(app).get('/api/knowledgebases?agentId=agent-protected');
    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(1);
    expect(response.body.every((kb) => kb.kbId === 'kb-budget')).toBe(true);
    expect(new Set(response.body.map((kb) => kb.id))).toEqual(
      new Set([secondVariant._id.toString()]),
    );
  });

  it('returns only knowledge bases matching the request classification', async () => {
    await KnowledgeBaseDisplayName.create([
      {
        kbId: 'kb-unclassified',
        displayNameEn: 'Unclassified',
        isVisible: true,
        dataClassification: 'unclassified',
        queryParamsJson: '',
      },
      {
        kbId: 'kb-protected',
        displayNameEn: 'Protected',
        isVisible: true,
        dataClassification: 'protected_b',
        queryParamsJson: '',
      },
    ]);

    const unclassifiedResponse = await request(app).get('/api/knowledgebases');
    expect(unclassifiedResponse.status).toBe(200);
    expect(unclassifiedResponse.body.map((kb) => kb.kbId)).toEqual(['kb-unclassified']);

    getAgent.mockResolvedValue({ id: 'agent-protected', dataClassification: 'protected_b' });
    const protectedBResponse = await request(app).get(
      '/api/knowledgebases?agentId=agent-protected',
    );
    expect(protectedBResponse.status).toBe(200);
    expect(protectedBResponse.body.map((kb) => kb.kbId)).toEqual(['kb-protected']);
  });

  it('returns multi-classification knowledge bases for unclassified and Protected B', async () => {
    await KnowledgeBaseDisplayName.create([
      {
        kbId: 'kb-both',
        displayNameEn: 'Both',
        isVisible: true,
        dataClassification: ['unclassified', 'protected_b'],
        queryParamsJson: '',
      },
      {
        kbId: 'kb-unclassified',
        displayNameEn: 'Unclassified',
        isVisible: true,
        dataClassification: ['unclassified'],
        queryParamsJson: '',
      },
      {
        kbId: 'kb-protected',
        displayNameEn: 'Protected',
        isVisible: true,
        dataClassification: ['protected_b'],
        queryParamsJson: '',
      },
    ]);

    const unclassifiedResponse = await request(app).get('/api/knowledgebases');
    expect(unclassifiedResponse.status).toBe(200);
    expect(unclassifiedResponse.body.map((kb) => kb.kbId).sort()).toEqual([
      'kb-both',
      'kb-unclassified',
    ]);
    expect(unclassifiedResponse.body.find((kb) => kb.kbId === 'kb-both').dataClassification).toBe(
      'unclassified',
    );

    getAgent.mockResolvedValue({ id: 'agent-protected', dataClassification: 'protected_b' });
    const protectedBResponse = await request(app).get(
      '/api/knowledgebases?agentId=agent-protected',
    );
    expect(protectedBResponse.status).toBe(200);
    expect(protectedBResponse.body.map((kb) => kb.kbId).sort()).toEqual([
      'kb-both',
      'kb-protected',
    ]);
    expect(protectedBResponse.body.find((kb) => kb.kbId === 'kb-both').dataClassification).toBe(
      'protected_b',
    );
  });
});
