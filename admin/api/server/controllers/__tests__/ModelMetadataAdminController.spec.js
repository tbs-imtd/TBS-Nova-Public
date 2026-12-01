const { formatModelMetadata } = require('../ModelMetadataAdminController');

describe('ModelMetadataAdminController', () => {
  const modelMetadata = {
    _id: { toString: () => 'metadata-id' },
    modelKey: 'gpt-5',
    qualityTier: 'best',
    costTier: '$$',
    capabilities: ['reasoning'],
    descriptionEn: 'English description',
    descriptionFr: 'French description',
    ragLlmCode: 'rag-safe-model',
  };

  it('omits the RAG LLM code by default', () => {
    expect(formatModelMetadata(modelMetadata)).toEqual({
      id: 'metadata-id',
      modelKey: 'gpt-5',
      qualityTier: 'best',
      costTier: '$$',
      capabilities: ['reasoning'],
      descriptionEn: 'English description',
      descriptionFr: 'French description',
    });
  });

  it('includes the RAG LLM code for admin metadata responses', () => {
    expect(formatModelMetadata(modelMetadata, { includeRagLlmCode: true })).toEqual({
      id: 'metadata-id',
      modelKey: 'gpt-5',
      qualityTier: 'best',
      costTier: '$$',
      capabilities: ['reasoning'],
      descriptionEn: 'English description',
      descriptionFr: 'French description',
      ragLlmCode: 'rag-safe-model',
    });
  });
});
