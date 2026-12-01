const mockAxiosPost = jest.fn();
const mockGenerateShortLivedToken = jest.fn(() => 'short-token');
const mockGetBalanceConfig = jest.fn(() => ({ enabled: true }));
const mockGetTransactionsConfig = jest.fn(() => ({ enabled: true }));
const mockRecordCollectedUsage = jest.fn();
const mockSpendTokens = jest.fn();
const mockSpendStructuredTokens = jest.fn();
const mockClaimRagServiceUsageBilling = jest.fn();
const mockCreateRagMeteringRequest = jest.fn();
const mockFinalizeRagServiceUsageBilling = jest.fn();
const mockRecordRagServiceUsage = jest.fn();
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
const mockGetEffectiveModelAssignment = jest.fn();

jest.mock('axios', () => ({
  post: (...args) => mockAxiosPost(...args),
}));

jest.mock('@librechat/api', () => ({
  getBalanceConfig: (...args) => mockGetBalanceConfig(...args),
  getTransactionsConfig: (...args) => mockGetTransactionsConfig(...args),
  generateShortLivedToken: (...args) => mockGenerateShortLivedToken(...args),
  recordCollectedUsage: (...args) => mockRecordCollectedUsage(...args),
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

jest.mock('~/models', () => ({
  spendTokens: (...args) => mockSpendTokens(...args),
  spendStructuredTokens: (...args) => mockSpendStructuredTokens(...args),
}));

jest.mock('~/server/services/ServiceUsageService', () => ({
  claimRagServiceUsageBilling: (...args) => mockClaimRagServiceUsageBilling(...args),
  createRagMeteringRequest: (...args) => mockCreateRagMeteringRequest(...args),
  finalizeRagServiceUsageBilling: (...args) => mockFinalizeRagServiceUsageBilling(...args),
  recordRagServiceUsage: (...args) => mockRecordRagServiceUsage(...args),
}));

jest.mock('~/server/services/ModelPolicyService', () => ({
  getEffectiveModelAssignment: (...args) => mockGetEffectiveModelAssignment(...args),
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
    mockCreateRagMeteringRequest.mockImplementation((_req, operation) => ({
      eventId: `meter-${mockCreateRagMeteringRequest.mock.calls.length}`,
      operation,
      headers: {
        'X-Nova-Metering-Event-Id': `meter-${mockCreateRagMeteringRequest.mock.calls.length}`,
      },
    }));
    mockRecordRagServiceUsage.mockResolvedValue({
      isNew: true,
      record: { billingStatus: 'pending' },
      modelCalls: [],
    });
    mockClaimRagServiceUsageBilling.mockResolvedValue({ billingStatus: 'processing' });
    mockFinalizeRagServiceUsageBilling.mockResolvedValue({ billingStatus: 'recorded' });
    mockRecordCollectedUsage.mockResolvedValue({ input_tokens: 0, output_tokens: 0 });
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

  it('charges every completed KB model call across a failed attempt and successful retry', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'kb-a',
        queryParamsJson: '{"lm_model":"gpt-5.4"}',
      },
    ]);
    mockAxiosPost
      .mockRejectedValueOnce({
        message: 'pipeline failed after router',
        response: { status: 502, headers: {} },
      })
      .mockResolvedValueOnce({
        status: 200,
        headers: {},
        data: { answer: 'completed context' },
      });
    mockRecordRagServiceUsage
      .mockResolvedValueOnce({
        isNew: true,
        modelCalls: [
          {
            model: 'gpt-5.4',
            provider: 'azureOpenAI',
            input_tokens: 80,
            output_tokens: 10,
            total_tokens: 90,
          },
        ],
      })
      .mockResolvedValueOnce({
        isNew: true,
        modelCalls: [
          {
            model: 'gpt-5.4',
            provider: 'azureOpenAI',
            input_tokens: 120,
            output_tokens: 30,
            total_tokens: 150,
          },
        ],
      });

    await queryKnowledgeBaseAnswers({
      req: {
        user: { id: 'user-1', tenantId: 'tenant-1' },
        config: {},
      },
      query: 'summarize',
      kbIds: ['kb-a'],
      billingContext: {
        context: 'deep_research_kb_prefetch',
        conversationId: 'conversation-1',
        messageId: 'message-1',
      },
    });

    expect(mockAxiosPost).toHaveBeenCalledTimes(2);
    expect(mockRecordRagServiceUsage).toHaveBeenCalledTimes(2);
    expect(mockRecordRagServiceUsage).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ strict: true }),
    );
    expect(mockRecordCollectedUsage).toHaveBeenCalledTimes(2);
    expect(mockRecordCollectedUsage).toHaveBeenNthCalledWith(
      1,
      expect.any(Object),
      expect.objectContaining({
        context: 'deep_research_kb_prefetch',
        conversationId: 'conversation-1',
        messageId: 'message-1:meter-1',
        collectedUsage: [expect.objectContaining({ input_tokens: 80, output_tokens: 10 })],
        awaitWrites: true,
      }),
    );
    expect(mockRecordCollectedUsage).toHaveBeenNthCalledWith(
      2,
      expect.any(Object),
      expect.objectContaining({
        messageId: 'message-1:meter-2',
        collectedUsage: [expect.objectContaining({ input_tokens: 120, output_tokens: 30 })],
      }),
    );
  });

  it('does not charge a failed KB attempt without a completed model call', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'kb-a',
      },
    ]);
    mockAxiosPost.mockRejectedValue({
      message: 'provider crashed',
      response: { status: 502, headers: {} },
    });
    mockRecordRagServiceUsage.mockResolvedValue({
      isNew: true,
      modelCalls: [],
    });

    await queryKnowledgeBaseAnswers({
      req: { user: { id: 'user-1' }, config: {} },
      query: 'summarize',
      kbIds: ['kb-a'],
      billingContext: {
        context: 'deep_research_kb_prefetch',
        conversationId: 'conversation-1',
        messageId: 'message-1',
      },
    });

    expect(mockAxiosPost).toHaveBeenCalledTimes(2);
    expect(mockRecordCollectedUsage).not.toHaveBeenCalled();
  });

  it('propagates strict metering failures from unclassified Deep Research prefetch', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'kb-a',
      },
    ]);
    mockAxiosPost.mockResolvedValue({
      status: 200,
      headers: {},
      data: { answer: 'context that cannot be billed' },
    });
    mockRecordRagServiceUsage.mockRejectedValue(new Error('missing measured header'));

    await expect(
      queryKnowledgeBaseAnswers({
        req: { user: { id: 'user-1' }, config: {} },
        query: 'summarize',
        kbIds: ['kb-a'],
        billingContext: {
          context: 'deep_research_kb_prefetch',
          conversationId: 'conversation-1',
          messageId: 'message-1',
        },
      }),
    ).rejects.toMatchObject({
      code: 'agentic_rag_billing_failed',
      message: 'missing measured header',
    });
  });

  it('marks the billing event failed when confirmed transaction writes fail', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'kb-a',
      },
    ]);
    mockAxiosPost.mockResolvedValue({
      status: 200,
      headers: {},
      data: { answer: 'completed context' },
    });
    mockRecordRagServiceUsage.mockResolvedValue({
      isNew: true,
      record: { billingStatus: 'pending' },
      modelCalls: [
        {
          model: 'gpt-5.4',
          provider: 'azureOpenAI',
          input_tokens: 80,
          output_tokens: 10,
          total_tokens: 90,
        },
      ],
    });
    mockRecordCollectedUsage.mockRejectedValue(new Error('transaction unavailable'));

    await expect(
      queryKnowledgeBaseAnswers({
        req: { user: { id: 'user-1' }, config: {} },
        query: 'summarize',
        kbIds: ['kb-a'],
        billingContext: {
          context: 'deep_research_kb_prefetch',
          conversationId: 'conversation-1',
          messageId: 'message-1',
        },
      }),
    ).rejects.toMatchObject({
      code: 'agentic_rag_billing_failed',
      message: 'transaction unavailable',
    });
    expect(mockFinalizeRagServiceUsageBilling).toHaveBeenCalledWith({
      eventId: 'meter-1',
      status: 'failed',
    });
  });

  it('restricts source-restricted Protected B lookups to Protected B KB records', async () => {
    mockModelMetadataLean.mockResolvedValue({ ragLlmCode: 'gpt-5.4' });
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'pb-kb',
        dataClassification: 'protected_b',
        queryParamsJson: '{"lm_model":"gpt-5.4"}',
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
      modelKey: 'agent_NOVA_PROTECTED_B_v1_2026',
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
    expect(mockModelMetadataFindOne).not.toHaveBeenCalled();
    expect(mockAxiosPost).toHaveBeenCalledWith(
      'https://kb-rag.example.com/agentic/rag-query',
      expect.objectContaining({
        lm_model: 'gpt-5.1',
      }),
      expect.any(Object),
    );
  });

  it('derives Protected B-only retrieval from request classification without a source restriction', async () => {
    mockModelMetadataLean.mockResolvedValue({ ragLlmCode: 'gpt-5.4' });
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'pb-kb',
        dataClassification: 'protected_b',
        queryParamsJson: '{"lm_model":"gpt-5.4"}',
      },
    ]);
    mockAxiosPost.mockResolvedValueOnce({
      status: 200,
      data: { answer: 'protected context' },
    });

    await queryKnowledgeBaseAnswers({
      req: {
        user: { id: 'user-1' },
        body: { classification: 'protected_b' },
      },
      query: 'summarize',
      kbIds: ['pb-kb'],
      modelKey: 'gpt-5.4',
    });

    expect(mockFind).toHaveBeenCalledWith({
      $and: [
        { $or: [{ kbId: { $in: ['pb-kb'] } }] },
        { $or: [{ isVisible: true }, { isVisible: { $exists: false } }] },
        {
          $or: [{ dataClassification: 'protected_b' }, { dataClassification: 'both' }],
        },
      ],
    });
    expect(mockModelMetadataFindOne).not.toHaveBeenCalled();
    expect(mockAxiosPost).toHaveBeenCalledWith(
      'https://kb-rag.example.com/agentic/rag-query',
      expect.objectContaining({ lm_model: 'gpt-5.1' }),
      expect.any(Object),
    );
  });

  it('includes multi-classification records for unclassified and Protected B lookups', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'kb-both',
        dataClassification: ['unclassified', 'protected_b'],
        queryParamsJson: '',
      },
    ]);
    mockAxiosPost.mockResolvedValue({ status: 200, data: { answer: 'both context' } });

    await queryKnowledgeBaseAnswers({
      req: { user: { id: 'user-1' } },
      query: 'summarize',
      kbIds: ['kb-both'],
    });

    expect(mockFind).toHaveBeenCalledWith({
      $and: [
        { $or: [{ kbId: { $in: ['kb-both'] } }] },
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

    mockFind.mockClear();
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'kb-both',
        dataClassification: ['unclassified', 'protected_b'],
        queryParamsJson: '',
      },
    ]);

    await queryKnowledgeBaseAnswers({
      req: {
        user: { id: 'user-1' },
        body: { dataClassification: 'protected_b' },
      },
      query: 'summarize',
      kbIds: ['kb-both'],
      sourceRestriction: 'protected_b_only',
    });

    expect(mockFind).toHaveBeenCalledWith({
      $and: [
        { $or: [{ kbId: { $in: ['kb-both'] } }] },
        { $or: [{ isVisible: true }, { isVisible: { $exists: false } }] },
        {
          $or: [{ dataClassification: 'protected_b' }, { dataClassification: 'both' }],
        },
      ],
    });
  });

  it('uses the effective Protected B knowledge-base assignment when policy is configured', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'pb-kb',
        dataClassification: 'protected_b',
      },
    ]);
    mockGetEffectiveModelAssignment.mockResolvedValue({
      model: { model: 'gpt-5.1-ptu-deployment' },
    });
    mockAxiosPost.mockResolvedValueOnce({ status: 200, data: { answer: 'protected context' } });
    const req = {
      config: { config: { modelPolicy: {} } },
      user: { id: 'user-1' },
      body: { dataClassification: 'protected_b' },
    };

    await queryKnowledgeBaseAnswers({ req, query: 'summarize', kbIds: ['pb-kb'] });

    expect(mockGetEffectiveModelAssignment).toHaveBeenCalledWith({
      req,
      assignmentKey: 'protected_b_knowledge_base',
    });
    expect(mockAxiosPost).toHaveBeenCalledWith(
      'https://kb-rag.example.com/agentic/rag-query',
      expect.objectContaining({ lm_model: 'gpt-5.1-ptu-deployment' }),
      expect.any(Object),
    );
  });

  it('fails closed when the Protected B knowledge-base assignment cannot resolve', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'pb-kb',
        dataClassification: 'protected_b',
      },
    ]);
    mockGetEffectiveModelAssignment.mockRejectedValue(new Error('policy unavailable'));

    await expect(
      queryKnowledgeBaseAnswers({
        req: {
          config: { config: { modelPolicy: {} } },
          user: { id: 'user-1' },
          body: { dataClassification: 'protected_b' },
        },
        query: 'summarize',
        kbIds: ['pb-kb'],
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'protected_b_knowledge_base_unavailable',
    });
    expect(mockAxiosPost).not.toHaveBeenCalled();
  });

  it('fails closed with a typed 503 when Protected B RAG is not configured', async () => {
    delete process.env.KB_RAG_API_URL;
    delete process.env.RAG_API_URL;

    await expect(
      queryKnowledgeBaseAnswers({
        req: {
          user: { id: 'user-1' },
          body: { dataClassification: 'protected_b' },
        },
        query: 'summarize',
        kbIds: ['pb-kb'],
      }),
    ).rejects.toMatchObject({
      message: 'Protected B knowledge-base content is currently unavailable.',
      statusCode: 503,
      code: 'protected_b_knowledge_base_unavailable',
    });
    expect(mockFind).not.toHaveBeenCalled();
  });

  it('fails closed with a typed 503 when Protected B RAG returns a 5xx error', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'pb-kb',
        dataClassification: 'protected_b',
      },
    ]);
    mockAxiosPost.mockRejectedValue({
      message: 'service unavailable',
      response: { status: 503, data: { error: 'unavailable' } },
    });

    await expect(
      queryKnowledgeBaseAnswers({
        req: {
          user: { id: 'user-1' },
          body: { dataClassification: 'protected_b' },
        },
        query: 'summarize',
        kbIds: ['pb-kb'],
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'protected_b_knowledge_base_unavailable',
    });
    expect(mockAxiosPost).toHaveBeenCalledTimes(2);
  });

  it('fails closed with a typed 503 when a Protected B RAG response has no content', async () => {
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439011',
        kbId: 'pb-kb',
        dataClassification: 'protected_b',
      },
    ]);
    mockAxiosPost.mockResolvedValueOnce({ status: 200, data: {} });

    await expect(
      queryKnowledgeBaseAnswers({
        req: {
          user: { id: 'user-1' },
          body: { dataClassification: 'protected_b' },
        },
        query: 'summarize',
        kbIds: ['pb-kb'],
      }),
    ).rejects.toMatchObject({
      statusCode: 503,
      code: 'protected_b_knowledge_base_unavailable',
    });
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

  it('lets RAG use its default model for the unsupported generic GPT-5 mapping', async () => {
    mockModelMetadataLean.mockResolvedValue({ ragLlmCode: 'azure/gpt-5' });
    mockLean.mockResolvedValue([
      {
        _id: '507f1f77bcf86cd799439014',
        kbId: 'kb-a',
        queryParamsJson: '{"knowledge_base_name":"tbs-policies","lm_model":"gpt-5"}',
      },
    ]);
    mockAxiosPost.mockResolvedValue({
      status: 200,
      data: { answer: 'default model context' },
    });

    await queryKnowledgeBaseContext({
      req: { user: { id: 'user-4' }, headers: {} },
      query: 'hello',
      kbIds: ['kb-a'],
      modelKey: 'gpt-5',
    });

    const [, body] = mockAxiosPost.mock.calls[0];
    expect(body).toEqual({
      question: 'hello',
      knowledge_base_name: 'tbs-policies',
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
