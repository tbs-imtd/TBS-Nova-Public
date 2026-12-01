const mockAxiosPost = jest.fn();
const mockGenerateShortLivedToken = jest.fn(() => 'short-token');
const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};
const mockLean = jest.fn();
const mockSort = jest.fn(() => ({ lean: mockLean }));
const mockSelect = jest.fn(() => ({ sort: mockSort }));
const mockFind = jest.fn(() => ({ select: mockSelect }));
const mockModelMetadataLean = jest.fn();
const mockModelMetadataSelect = jest.fn(() => ({ lean: mockModelMetadataLean }));
const mockModelMetadataFindOne = jest.fn(() => ({ select: mockModelMetadataSelect }));

jest.mock('axios', () => ({
  post: (...args) => mockAxiosPost(...args),
}));

jest.mock('@librechat/api', () => ({
  generateShortLivedToken: (...args) => mockGenerateShortLivedToken(...args),
}));

jest.mock('@librechat/data-schemas', () => ({
  logger: mockLogger,
}));

jest.mock('~/models/KnowledgeBaseDisplayName', () => ({
  find: (...args) => mockFind(...args),
}));

jest.mock('~/models/ModelMetadata', () => ({
  findOne: (...args) => mockModelMetadataFindOne(...args),
}));

const {
  getKnowledgeBaseRagConfig,
  queryKnowledgeBaseAnswers,
  queryKnowledgeBaseContext,
  parseKnowledgeBaseQueryParams,
} = require('../rag');

describe('Knowledge Base RAG Service', () => {
  let originalKbRagUrl;
  let originalRagUrl;
  let originalKbRagPath;
  let originalKbQueryParamsMaxChars;

  beforeAll(() => {
    originalKbRagUrl = process.env.KB_RAG_API_URL;
    originalRagUrl = process.env.RAG_API_URL;
    originalKbRagPath = process.env.KB_RAG_QUERY_PATH;
    originalKbQueryParamsMaxChars = process.env.KB_QUERY_PARAMS_MAX_CHARS;
  });

  afterAll(() => {
    if (originalKbRagUrl == null) {
      delete process.env.KB_RAG_API_URL;
    } else {
      process.env.KB_RAG_API_URL = originalKbRagUrl;
    }

    if (originalRagUrl == null) {
      delete process.env.RAG_API_URL;
    } else {
      process.env.RAG_API_URL = originalRagUrl;
    }

    if (originalKbRagPath == null) {
      delete process.env.KB_RAG_QUERY_PATH;
    } else {
      process.env.KB_RAG_QUERY_PATH = originalKbRagPath;
    }

    if (originalKbQueryParamsMaxChars == null) {
      delete process.env.KB_QUERY_PARAMS_MAX_CHARS;
    } else {
      process.env.KB_QUERY_PARAMS_MAX_CHARS = originalKbQueryParamsMaxChars;
    }
  });

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.KB_RAG_API_URL = 'https://kb-rag.example.com';
    delete process.env.RAG_API_URL;
    delete process.env.KB_RAG_QUERY_PATH;
    process.env.KB_QUERY_PARAMS_MAX_CHARS = '20000';
    mockModelMetadataLean.mockResolvedValue(null);
  });

  it('normalizes the unsupported single-call KB route back to the agentic route', () => {
    process.env.KB_RAG_QUERY_PATH = '/knowledge-bases/query';

    expect(getKnowledgeBaseRagConfig()).toMatchObject({
      baseUrl: 'https://kb-rag.example.com',
      queryPath: '/agentic/rag-query',
    });
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('KB_RAG_QUERY_PATH=/knowledge-bases/query is no longer supported'),
    );
  });

  it('builds one agentic KB RAG request per selected KB and logs each request/response', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'kb-a',
        queryParamsJson:
          '{"knowledge_base_name":"tbs-policies","docs_dir":"data/policies","lm_model":"gpt-4o-mini","topK":3}',
      },
      {
        _id: '507f1f77bcf86cd799439012',
        kbId: 'kb-b',
        queryParamsJson: '',
      },
    ]);

    mockAxiosPost
      .mockResolvedValueOnce({
        status: 200,
        data: {
          answer: 'alpha context',
        },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: {
          answer: 'beta context',
        },
      });

    const result = await queryKnowledgeBaseContext({
      req: {
        user: { id: 'user-1' },
        cookies: { lang: 'fr' },
        headers: { 'accept-language': 'fr-CA' },
      },
      query: 'what is the budget policy',
      kbIds: ['kb-a', 'kb-b', 'kb-a'],
      modelKey: 'gpt-5',
    });

    expect(mockModelMetadataFindOne).toHaveBeenCalledWith({ modelKey: 'gpt-5' });

    expect(mockFind).toHaveBeenCalledWith({
      $and: [
        {
          $or: [{ kbId: { $in: ['kb-a', 'kb-b'] } }],
        },
        { $or: [{ isVisible: true }, { isVisible: { $exists: false } }] },
        {
          $or: [
            { dataClassification: 'unclassified' },
            { dataClassification: 'both' },
            { dataClassification: { $exists: false } },
          ],
        },
      ],
    });

    expect(mockAxiosPost).toHaveBeenCalledTimes(2);

    const [firstUrl, firstBody, firstOptions] = mockAxiosPost.mock.calls[0];
    expect(firstUrl).toBe('https://kb-rag.example.com/agentic/rag-query');
    expect(firstBody).toEqual({
      question: 'what is the budget policy',
      knowledge_base_name: 'tbs-policies',
      docs_dir: 'data/policies',
      lm_model: 'gpt-4o-mini',
      k: 3,
    });
    expect(firstOptions.headers.Authorization).toBe('Bearer short-token');

    const [, secondBody] = mockAxiosPost.mock.calls[1];
    expect(secondBody).toEqual({
      question: 'what is the budget policy',
      knowledge_base_name: 'kb-b',
    });

    const requestLogs = mockLogger.info.mock.calls.filter(
      ([message]) => message === '[knowledgeBases] KB RAG request',
    );
    expect(requestLogs).toHaveLength(2);
    expect(requestLogs[0][1]).toEqual(
      expect.objectContaining({
        url: 'https://kb-rag.example.com/agentic/rag-query',
        kbId: 'kb-a',
        recordId: '507f1f77bcf86cd799439011',
        headers: expect.objectContaining({ Authorization: '[REDACTED]' }),
        body: firstBody,
      }),
    );

    const responseLogs = mockLogger.info.mock.calls.filter(
      ([message]) => message === '[knowledgeBases] KB RAG response',
    );
    expect(responseLogs).toHaveLength(2);
    expect(responseLogs[1][1]).toEqual(
      expect.objectContaining({
        url: 'https://kb-rag.example.com/agentic/rag-query',
        kbId: 'kb-b',
        recordId: '507f1f77bcf86cd799439012',
        status: 200,
        data: { answer: 'beta context' },
      }),
    );

    expect(result).toBe(
      'Knowledge base (kb-a):\nalpha context\n\nKnowledge base (kb-b):\nbeta context',
    );
  });

  it('restricts source-restricted Protected B lookups to Protected B KB records', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'pb-kb',
        dataClassification: 'protected_b',
        queryParamsJson: '',
      },
    ]);
    mockAxiosPost.mockResolvedValueOnce({
      status: 200,
      data: {
        answer: 'protected context',
      },
    });

    await queryKnowledgeBaseAnswers({
      req: {
        user: { id: 'user-1' },
        body: { dataClassification: 'protected_b' },
      },
      query: 'summarize',
      kbIds: ['pb-kb'],
      sourceRestriction: 'protected_b_only',
    });

    expect(mockFind).toHaveBeenCalledWith({
      $and: [
        {
          $or: [{ kbId: { $in: ['pb-kb'] } }],
        },
        { $or: [{ isVisible: true }, { isVisible: { $exists: false } }] },
        {
          $or: [{ dataClassification: 'protected_b' }, { dataClassification: 'both' }],
        },
      ],
    });
  });

  it('includes both-classified KB records under Protected B source restriction', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439099',
        kbId: 'both-kb',
        dataClassification: ['unclassified', 'protected_b'],
        queryParamsJson: '',
      },
    ]);
    mockAxiosPost.mockResolvedValueOnce({
      status: 200,
      data: {
        answer: 'both context',
      },
    });

    const result = await queryKnowledgeBaseAnswers({
      req: {
        user: { id: 'user-1' },
        body: { dataClassification: 'protected_b' },
      },
      query: 'summarize both',
      kbIds: ['both-kb'],
      sourceRestriction: 'protected_b_only',
    });

    expect(mockFind).toHaveBeenCalledWith({
      $and: [
        {
          $or: [{ kbId: { $in: ['both-kb'] } }],
        },
        { $or: [{ isVisible: true }, { isVisible: { $exists: false } }] },
        {
          $or: [{ dataClassification: 'protected_b' }, { dataClassification: 'both' }],
        },
      ],
    });
    expect(result).toEqual([
      expect.objectContaining({
        kbId: 'both-kb',
        answer: 'both context',
      }),
    ]);
  });

  it('uses the selected model metadata RAG LLM code over the KB default model', async () => {
    mockModelMetadataLean.mockResolvedValue({ ragLlmCode: 'rag-safe-model' });
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439014',
        kbId: 'kb-a',
        queryParamsJson: '{"knowledge_base_name":"tbs-policies","lm_model":"legacy-model"}',
      },
    ]);

    mockAxiosPost.mockResolvedValue({
      status: 200,
      data: { answer: 'metadata-selected context' },
    });

    await queryKnowledgeBaseContext({
      req: { user: { id: 'user-4' }, headers: {} },
      query: 'hello',
      kbIds: ['kb-a'],
      modelKey: 'gpt-4.1',
    });

    const [, body] = mockAxiosPost.mock.calls[0];
    expect(body).toEqual({
      question: 'hello',
      knowledge_base_name: 'tbs-policies',
      lm_model: 'rag-safe-model',
    });
  });

  it('swaps -en docs_dir suffix to -fr when the request locale is French', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439015',
        kbId: 'kb-a',
        queryParamsJson:
          '{"knowledge_base_name":"agreements","docs_dir":"data-kb/collective-agreements-en"}',
      },
    ]);

    mockAxiosPost.mockResolvedValue({
      status: 200,
      data: { answer: 'french context' },
    });

    await queryKnowledgeBaseContext({
      req: { user: { id: 'user-fr' }, cookies: { lang: 'fr-CA' }, headers: {} },
      query: 'bonjour',
      kbIds: ['kb-a'],
    });

    const [, body] = mockAxiosPost.mock.calls[0];
    expect(body.docs_dir).toBe('data-kb/collective-agreements-fr');
  });

  it('keeps the -en docs_dir suffix when the locale is not French', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439016',
        kbId: 'kb-a',
        queryParamsJson:
          '{"knowledge_base_name":"agreements","docs_dir":"data-kb/collective-agreements-en"}',
      },
    ]);

    mockAxiosPost.mockResolvedValue({
      status: 200,
      data: { answer: 'english context' },
    });

    await queryKnowledgeBaseContext({
      req: { user: { id: 'user-en' }, headers: { 'accept-language': 'en-CA' } },
      query: 'hello',
      kbIds: ['kb-a'],
    });

    const [, body] = mockAxiosPost.mock.calls[0];
    expect(body.docs_dir).toBe('data-kb/collective-agreements-en');
  });

  it('ignores malformed query params JSON and still queries KB RAG endpoint', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439013',
        kbId: 'kb-invalid',
        queryParamsJson: '{"department":',
      },
    ]);

    mockAxiosPost.mockResolvedValue({
      status: 200,
      data: {
        answer: 'fallback single kb context',
      },
    });

    const result = await queryKnowledgeBaseContext({
      req: { user: { id: 'user-2' }, headers: {} },
      query: 'hello',
      kbIds: ['kb-invalid'],
    });

    const [, body] = mockAxiosPost.mock.calls[0];
    expect(body).toEqual({
      question: 'hello',
      knowledge_base_name: 'kb-invalid',
    });
    expect(mockLogger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Invalid queryParamsJson for kb-invalid'),
    );
    expect(result).toBe('Knowledge base (kb-invalid):\nfallback single kb context');
  });

  it('resolves selected record IDs so duplicate kbId variants can be queried separately', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'kb-shared',
        queryParamsJson: '{"k":2}',
      },
      {
        _id: '507f1f77bcf86cd799439012',
        kbId: 'kb-shared',
        queryParamsJson: '{"docs_dir":"data/strict","lm_model":"gpt-4.1-mini","top_k":7}',
      },
    ]);

    mockAxiosPost
      .mockResolvedValueOnce({
        status: 200,
        data: { answer: 'default context' },
      })
      .mockResolvedValueOnce({
        status: 200,
        data: { answer: 'strict context' },
      });

    await queryKnowledgeBaseContext({
      req: { user: { id: 'user-3' }, headers: {} },
      query: 'hello',
      kbIds: ['507f1f77bcf86cd799439011', '507f1f77bcf86cd799439012'],
    });

    expect(mockFind).toHaveBeenCalledWith({
      $and: [
        {
          $or: [
            { kbId: { $in: ['507f1f77bcf86cd799439011', '507f1f77bcf86cd799439012'] } },
            { _id: { $in: ['507f1f77bcf86cd799439011', '507f1f77bcf86cd799439012'] } },
          ],
        },
        { $or: [{ isVisible: true }, { isVisible: { $exists: false } }] },
        {
          $or: [
            { dataClassification: 'unclassified' },
            { dataClassification: 'both' },
            { dataClassification: { $exists: false } },
          ],
        },
      ],
    });

    expect(mockAxiosPost).toHaveBeenCalledTimes(2);
    expect(mockAxiosPost.mock.calls[0][1]).toEqual({
      question: 'hello',
      knowledge_base_name: 'kb-shared',
      k: 2,
    });
    expect(mockAxiosPost.mock.calls[1][1]).toEqual({
      question: 'hello',
      knowledge_base_name: 'kb-shared',
      docs_dir: 'data/strict',
      lm_model: 'gpt-4.1-mini',
      k: 7,
    });
  });

  it('parses valid query params JSON payload', () => {
    expect(
      parseKnowledgeBaseQueryParams({
        kbId: 'kb-parse',
        queryParamsJson: '{"scope":"all"}',
      }),
    ).toEqual({
      params: {
        scope: 'all',
      },
    });
  });
});
