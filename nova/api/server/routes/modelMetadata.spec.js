const express = require('express');
const request = require('supertest');

const mockLean = jest.fn();
const mockSort = jest.fn(() => ({ lean: mockLean }));
const mockSelect = jest.fn(() => ({ sort: mockSort }));
const mockFind = jest.fn(() => ({ select: mockSelect }));

jest.mock('~/server/middleware', () => ({
  requireJwtAuth: (_req, _res, next) => next(),
}));

jest.mock('~/models/ModelMetadata', () => ({
  find: (...args) => mockFind(...args),
}));

jest.mock('@librechat/data-schemas', () => ({
  logger: { error: jest.fn() },
}));

const modelMetadataRouter = require('./modelMetadata');

describe('model metadata public API', () => {
  let app;

  beforeEach(() => {
    jest.clearAllMocks();
    app = express();
    app.use('/', modelMetadataRouter);
  });

  it('returns optional bilingual display names without exposing the RAG model code', async () => {
    mockLean.mockResolvedValue([
      {
        _id: { toString: () => 'metadata-1' },
        modelKey: 'gpt-5.6-sol',
        qualityTier: 'best',
        costTier: '$$$',
        capabilities: ['reasoning', 'code'],
        descriptionEn: 'Complex work',
        descriptionFr: 'Travail complexe',
        displayNameEn: 'TBS Nova Sol',
        displayNameFr: 'SCT Nova Sol',
        ragLlmCode: 'private-rag-model',
      },
      {
        _id: { toString: () => 'metadata-2' },
        modelKey: 'gpt-5.6-terra',
        displayNameEn: '',
      },
    ]);

    const response = await request(app).get('/');

    expect(response.status).toBe(200);
    expect(mockSelect).toHaveBeenCalledWith(
      'modelKey qualityTier costTier capabilities descriptionEn descriptionFr displayNameEn displayNameFr',
    );
    expect(response.body.modelMetadata[0]).toEqual({
      id: 'metadata-1',
      modelKey: 'gpt-5.6-sol',
      qualityTier: 'best',
      costTier: '$$$',
      capabilities: ['reasoning', 'code'],
      descriptionEn: 'Complex work',
      descriptionFr: 'Travail complexe',
      displayNameEn: 'TBS Nova Sol',
      displayNameFr: 'SCT Nova Sol',
    });
    expect(response.body.modelMetadata[0]).not.toHaveProperty('ragLlmCode');
    expect(response.body.modelMetadata[1]).not.toHaveProperty('displayNameEn');
    expect(response.body.modelMetadata[1]).not.toHaveProperty('displayNameFr');
  });
});
