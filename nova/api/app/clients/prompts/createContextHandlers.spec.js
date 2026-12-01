jest.mock('~/server/services/knowledgeBases/rag', () => ({
  isKnowledgeBaseRagConfigured: () => false,
  queryKnowledgeBaseContext: jest.fn(),
}));
jest.mock('~/server/services/ServiceUsageService', () => ({
  createRagMeteringRequest: () => ({ headers: {} }),
  recordRagServiceUsage: jest.fn(),
}));

const axios = require('axios');
const createContextHandlers = require('./createContextHandlers');

describe('createContextHandlers', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env.RAG_API_URL = 'http://rag.invalid';
    process.env.JWT_SECRET = 'synthetic-jwt-secret';
    delete process.env.RAG_USE_FULL_CONTEXT;
    jest.spyOn(axios, 'post').mockResolvedValue({
      status: 200,
      headers: {},
      data: [[{ page_content: 'Synthetic excerpt about travel rates.' }]],
    });
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    jest.restoreAllMocks();
  });

  it('ends the attached-file context with facts, not orders to the model', async () => {
    const handlers = createContextHandlers(
      { user: { id: 'user-1' }, body: {} },
      'What is the rate?',
    );
    await handlers.processFile({
      file_id: 'file-1',
      filename: 'synthetic.pdf',
      type: 'application/pdf',
      embedded: true,
    });

    const context = await handlers.createContext();

    expect(context).toContain('Synthetic excerpt about travel rates.');
    const footer = context.slice(context.lastIndexOf('</context>'));
    expect(footer).toContain('reference material retrieved from the files attached');
    /* Orders after retrieved excerpts read as an injected document to Prompt Shields, which
     * stopped benign questions about attached files (replayed on the DEV resource). */
    expect(footer).not.toMatch(
      /\b(?:use the context|learned knowledge|remember to|follow these|guidelines|avoid mentioning|you must|do not|don't)\b/i,
    );
  });
});
