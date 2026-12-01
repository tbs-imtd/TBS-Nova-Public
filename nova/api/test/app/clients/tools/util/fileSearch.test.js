const axios = require('axios');
const fs = require('fs');
const os = require('os');
const path = require('path');

jest.mock('axios');
jest.mock('@librechat/api', () => ({
  generateShortLivedToken: jest.fn(),
}));

jest.mock('@librechat/data-schemas', () => ({
  logger: {
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

jest.mock('~/models', () => ({
  getFiles: jest.fn().mockResolvedValue([]),
}));

jest.mock('~/server/services/Files/permissions', () => ({
  filterFilesByAgentAccess: jest.fn((options) => Promise.resolve(options.files)),
}));

const {
  createFileSearchTool,
  primeFiles,
  getFileSearchConfig,
  resolveFileSearchResultLimits,
} = require('~/app/clients/tools/util/fileSearch');
const { generateShortLivedToken } = require('@librechat/api');
const { getFiles } = require('~/models');

describe('fileSearch.js - tuple return validation', () => {
  let tempPayIndexDir;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.RAG_API_URL = 'http://localhost:8000';
    tempPayIndexDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cba-pay-index-'));
  });

  afterEach(() => {
    delete process.env.TBS_CBA_PAY_INDEX_PATH;
    delete process.env.CBA_CORPUS_AGENT_ID;
    delete process.env.FILE_SEARCH_MULTI_K;
    delete process.env.FILE_SEARCH_MAX_RESULTS_PER_SOURCE;
    delete process.env.FILE_SEARCH_SINGLE_FILE_MAX_RESULTS;
    delete process.env.FILE_SEARCH_SINGLE_FILE_MAX_PER_SOURCE;
    if (tempPayIndexDir && fs.existsSync(tempPayIndexDir)) {
      fs.rmSync(tempPayIndexDir, { recursive: true, force: true });
    }
  });

  describe('result limit configuration', () => {
    it('uses higher per-source limits for a single indexed file', () => {
      const config = getFileSearchConfig();
      const limits = resolveFileSearchResultLimits(1, config, false);

      expect(limits.maxResults).toBe(12);
      expect(limits.maxResultsPerSource).toBe(8);
      expect(limits.queryMultipleK).toBeGreaterThanOrEqual(40);
    });

    it('keeps conservative per-source limits for multiple files', () => {
      const config = getFileSearchConfig();
      const limits = resolveFileSearchResultLimits(3, config, false);

      expect(limits.maxResults).toBe(10);
      expect(limits.maxResultsPerSource).toBe(2);
    });
  });

  function writePayIndex(payload) {
    const payIndexPath = path.join(tempPayIndexDir, 'pay-rates.json');
    fs.writeFileSync(payIndexPath, JSON.stringify(payload, null, 2), 'utf8');
    process.env.TBS_CBA_PAY_INDEX_PATH = payIndexPath;
    return payIndexPath;
  }

  describe('error cases should return tuple with undefined as second value', () => {
    it('should return tuple when no files provided', async () => {
      const fileSearchTool = await createFileSearchTool({
        userId: 'user1',
        files: [],
      });

      const result = await fileSearchTool.func({ query: 'test query' });

      expect(Array.isArray(result)).toBe(true);
      expect(result).toHaveLength(2);
      expect(result[0]).toBe('No files to search. Instruct the user to add files for the search.');
      expect(result[1]).toBeUndefined();
    });

    it('should return tuple when JWT token generation fails', async () => {
      generateShortLivedToken.mockReturnValue(null);

      const fileSearchTool = await createFileSearchTool({
        userId: 'user1',
        files: [{ file_id: 'file-1', filename: 'test.pdf' }],
      });

      const result = await fileSearchTool.func({ query: 'test query' });

      expect(Array.isArray(result)).toBe(true);
      expect(result).toHaveLength(2);
      expect(result[0]).toBe('There was an error authenticating the file search request.');
      expect(result[1]).toBeUndefined();
    });

    it('should return tuple when no valid results found', async () => {
      generateShortLivedToken.mockReturnValue('mock-jwt-token');
      axios.post.mockRejectedValue(new Error('API Error'));

      const fileSearchTool = await createFileSearchTool({
        userId: 'user1',
        files: [{ file_id: 'file-1', filename: 'test.pdf' }],
      });

      const result = await fileSearchTool.func({ query: 'test query' });

      expect(Array.isArray(result)).toBe(true);
      expect(result).toHaveLength(2);
      expect(result[0]).toBe('No results found or errors occurred while searching the files.');
      expect(result[1]).toBeUndefined();
    });
  });

  describe('success cases should return tuple with artifact object', () => {
    it('should return tuple with formatted results and sources artifact', async () => {
      generateShortLivedToken.mockReturnValue('mock-jwt-token');

      const mockApiResponse = {
        data: [
          [
            {
              page_content: 'This is test content from the document',
              metadata: { source: '/path/to/test.pdf', page: 1, file_id: 'file-123' },
            },
            0.2,
          ],
          [
            {
              page_content: 'Additional relevant content',
              metadata: { source: '/path/to/test.pdf', page: 2, file_id: 'file-123' },
            },
            0.35,
          ],
        ],
      };

      axios.post.mockResolvedValue(mockApiResponse);

      const fileSearchTool = await createFileSearchTool({
        userId: 'user1',
        files: [{ file_id: 'file-123', filename: 'test.pdf' }],
        entity_id: 'agent-456',
      });

      const result = await fileSearchTool.func({ query: 'test query' });

      expect(Array.isArray(result)).toBe(true);
      expect(result).toHaveLength(2);

      const [formattedString, artifact] = result;

      expect(typeof formattedString).toBe('string');
      expect(formattedString).toContain('Source: test.pdf');
      expect(formattedString).toContain('Relevance:');
      expect(formattedString).toContain('This is test content from the document');
      expect(formattedString).toContain('Additional relevant content');

      expect(artifact).toBeDefined();
      expect(artifact).toHaveProperty('file_search');
      expect(artifact.file_search).toHaveProperty('sources');
      expect(artifact.file_search).toHaveProperty('fileCitations', false);
      expect(Array.isArray(artifact.file_search.sources)).toBe(true);
      expect(artifact.file_search.sources.length).toBe(2);

      const source = artifact.file_search.sources[0];
      expect(source).toMatchObject({
        type: 'file',
        fileId: 'file-123',
        fileName: 'test.pdf',
        content: expect.any(String),
        relevance: expect.any(Number),
        pages: [1],
        pageRelevance: { 1: expect.any(Number) },
      });

      expect(axios.post).toHaveBeenCalledWith(
        'http://localhost:8000/query_multiple',
        expect.objectContaining({
          file_ids: ['file-123'],
          k: 40,
        }),
        expect.any(Object),
      );
    });

    it('returns up to eight excerpts for one large document', async () => {
      generateShortLivedToken.mockReturnValue('mock-jwt-token');
      axios.post.mockResolvedValue({
        data: Array.from({ length: 10 }, (_, index) => [
          {
            page_content: `Excerpt from page ${index + 1}`,
            metadata: { source: '/path/to/large.pdf', page: index + 1, file_id: 'file-large' },
          },
          0.1 + index * 0.01,
        ]),
      });

      const fileSearchTool = await createFileSearchTool({
        userId: 'user1',
        files: [{ file_id: 'file-large', filename: 'large.pdf' }],
      });

      const result = await fileSearchTool.func({ query: 'summarize the document' });

      expect(result[1].file_search.sources).toHaveLength(8);
      expect(result[0]).toContain('Excerpt from page 1');
      expect(result[0]).toContain('Excerpt from page 8');
      expect(result[0]).not.toContain('Excerpt from page 10');
    });

    it('should include file citations in description when enabled', async () => {
      generateShortLivedToken.mockReturnValue('mock-jwt-token');

      const mockApiResponse = {
        data: [
          [
            {
              page_content: 'Content with citations',
              metadata: { source: '/path/to/doc.pdf', page: 3, file_id: 'file-789' },
            },
            0.15,
          ],
        ],
      };

      axios.post.mockResolvedValue(mockApiResponse);

      const fileSearchTool = await createFileSearchTool({
        userId: 'user1',
        files: [{ file_id: 'file-789', filename: 'doc.pdf' }],
        fileCitations: true,
      });

      const result = await fileSearchTool.func({ query: 'test query' });

      expect(Array.isArray(result)).toBe(true);
      expect(result).toHaveLength(2);

      const [formattedString, artifact] = result;

      expect(formattedString).toContain('Anchor:');
      expect(formattedString).toContain('Anchor: \\ue202turn0file0');
      expect(artifact.file_search.fileCitations).toBe(true);
    });

    it('should handle multiple files correctly', async () => {
      generateShortLivedToken.mockReturnValue('mock-jwt-token');

      const mockResponse = {
        data: [
          [
            {
              page_content: 'Content from file 1',
              metadata: { source: '/path/to/file1.pdf', page: 1, file_id: 'file-1' },
            },
            0.25,
          ],
          [
            {
              page_content: 'Content from file 2',
              metadata: { source: '/path/to/file2.pdf', page: 1, file_id: 'file-2' },
            },
            0.15,
          ],
        ],
      };

      axios.post.mockResolvedValue(mockResponse);

      const fileSearchTool = await createFileSearchTool({
        userId: 'user1',
        files: [
          { file_id: 'file-1', filename: 'file1.pdf' },
          { file_id: 'file-2', filename: 'file2.pdf' },
        ],
      });

      const result = await fileSearchTool.func({ query: 'test query' });

      expect(Array.isArray(result)).toBe(true);
      expect(result).toHaveLength(2);

      const [formattedString, artifact] = result;

      expect(formattedString).toContain('file1.pdf');
      expect(formattedString).toContain('file2.pdf');
      expect(artifact.file_search.sources).toHaveLength(2);
      expect(axios.post).toHaveBeenCalledWith(
        'http://localhost:8000/query_multiple',
        expect.objectContaining({
          query: 'test query',
          file_ids: ['file-1', 'file-2'],
        }),
        expect.any(Object),
      );
      // Results are sorted by distance (ascending), so file-2 (0.15) comes before file-1 (0.25)
      expect(artifact.file_search.sources[0].fileId).toBe('file-2');
      expect(artifact.file_search.sources[1].fileId).toBe('file-1');
    });

    it('should de-duplicate repeated file IDs before query_multiple', async () => {
      generateShortLivedToken.mockReturnValue('mock-jwt-token');
      axios.post.mockResolvedValue({
        data: [
          [
            {
              page_content: 'Single file content',
              metadata: { source: '/path/to/file1.pdf', page: 1, file_id: 'file-1' },
            },
            0.2,
          ],
        ],
      });

      const fileSearchTool = await createFileSearchTool({
        userId: 'user1',
        files: [
          { file_id: 'file-1', filename: 'file1.pdf' },
          // Duplicate file entry can happen when resources merge tool files + just-attached files.
          { file_id: 'file-1', filename: 'file1-copy.pdf' },
        ],
      });

      await fileSearchTool.func({ query: 'test query' });

      expect(axios.post).toHaveBeenCalledWith(
        'http://localhost:8000/query_multiple',
        expect.objectContaining({
          query: 'test query',
          file_ids: ['file-1'],
        }),
        expect.any(Object),
      );
    });

    it('should stop runaway repeated searches and reuse last successful results', async () => {
      generateShortLivedToken.mockReturnValue('mock-jwt-token');
      axios.post.mockResolvedValue({
        data: [
          [
            {
              page_content: 'Policy excerpt content',
              metadata: { source: '/path/to/policy.pdf', page: 3, file_id: 'file-policy' },
            },
            0.1,
          ],
        ],
      });

      const fileSearchTool = await createFileSearchTool({
        userId: 'user1',
        files: [{ file_id: 'file-policy', filename: 'policy.pdf' }],
      });

      // First two identical queries are allowed; the third triggers the loop guard.
      await fileSearchTool.func({ query: 'policy obligations' });
      await fileSearchTool.func({ query: 'policy obligations' });
      const guardedResult = await fileSearchTool.func({ query: 'policy obligations' });

      expect(Array.isArray(guardedResult)).toBe(true);
      expect(guardedResult).toHaveLength(2);
      expect(guardedResult[0]).toContain('Search limit reached for this response');
      expect(guardedResult[0]).toContain('Latest retrieved results:');
      expect(guardedResult[1]).toMatchObject({
        file_search: {
          fileCitations: false,
          sources: expect.arrayContaining([
            expect.objectContaining({
              fileId: 'file-policy',
              fileName: 'policy.pdf',
            }),
          ]),
        },
      });
    });

    it('should prefer citation title for source labels when available', async () => {
      generateShortLivedToken.mockReturnValue('mock-jwt-token');

      const mockApiResponse = {
        data: [
          [
            {
              page_content: 'Policy excerpt',
              metadata: { source: '/tmp/chunk-001.txt', file_id: 'file-policy-1' },
            },
            0.1,
          ],
        ],
      };

      axios.post.mockResolvedValue(mockApiResponse);

      const fileSearchTool = await createFileSearchTool({
        userId: 'user1',
        files: [
          {
            file_id: 'file-policy-1',
            filename: 'chunk-001.txt',
            citationTitle: 'Directive on Something - Canada.ca',
            citationUrl: 'https://www.tbs-sct.canada.ca/pol/doc-eng.aspx',
          },
        ],
      });

      const [formattedString, artifact] = await fileSearchTool.func({ query: 'directive scope' });

      expect(formattedString).toContain('Source: Directive on Something - Canada.ca');
      expect(formattedString).not.toContain('chunk-001.txt');
      expect(artifact.file_search.sources[0]).toMatchObject({
        fileName: 'Directive on Something - Canada.ca',
        citationTitle: 'Directive on Something - Canada.ca',
        citationUrl: 'https://www.tbs-sct.canada.ca/pol/doc-eng.aspx',
      });
    });

    it('should resolve CBA pay lookups deterministically without semantic calls', async () => {
      generateShortLivedToken.mockReturnValue('mock-jwt-token');

      const itUrl =
        'https://www.canada.ca/en/treasury-board-secretariat/topics/pay/collective-agreements/it.html';
      writePayIndex({
        pages: [
          {
            url: itUrl,
            title: 'Information Technology (IT) - Canada.ca',
            aliases: ['IT'],
            aliasesNormalized: ['it'],
            classifications: ['IT-05'],
          },
        ],
        payRates: [
          {
            sourceUrl: itUrl,
            title: 'Information Technology (IT) - Canada.ca',
            language: 'en',
            classification: 'IT-05',
            step: 1,
            amount: 133582,
            displayAmount: '133,582',
            effectiveLabel: 'Z) December 22, 2024 – Wage Adjustment',
            effectiveYear: 2024,
            tableOrder: 1,
            rowOrder: 1,
          },
        ],
        lookups: {
          aliasMap: {
            it: [itUrl],
          },
          classificationMap: {
            'IT-05': [itUrl],
          },
        },
      });

      process.env.CBA_CORPUS_AGENT_ID = 'agent_test_cba';

      const fileSearchTool = await createFileSearchTool({
        userId: 'user1',
        agentId: process.env.CBA_CORPUS_AGENT_ID,
        files: [
          {
            file_id: 'file-it',
            filename: 'it-pay.txt',
            citationUrl: itUrl,
            citationTitle: 'Information Technology (IT) - Canada.ca',
            language: 'en',
          },
        ],
        fileCitations: true,
      });

      const [formattedString, artifact] = await fileSearchTool.func({
        query: 'What is IT-05 step 1 salary?',
      });

      expect(axios.post).not.toHaveBeenCalled();
      expect(formattedString).toContain('Step 1: $133,582');
      expect(formattedString).toContain('Anchor: \\ue202turn0file0');
      expect(artifact.file_search.sources[0]).toMatchObject({
        fileId: 'file-it',
        citationUrl: itUrl,
        citationTitle: 'Information Technology (IT) - Canada.ca',
      });
    });

    it('should prefilter CBA searches to matching agreement pages', async () => {
      generateShortLivedToken.mockReturnValue('mock-jwt-token');
      process.env.CBA_CORPUS_AGENT_ID = 'agent_test_cba';

      const itUrl =
        'https://www.canada.ca/en/treasury-board-secretariat/topics/pay/collective-agreements/it.html';
      const paUrl =
        'https://www.canada.ca/en/treasury-board-secretariat/topics/pay/collective-agreements/pa.html';
      writePayIndex({
        pages: [
          {
            url: itUrl,
            title: 'Information Technology (IT) - Canada.ca',
            aliases: ['IT'],
            aliasesNormalized: ['it'],
            classifications: ['IT-05'],
          },
          {
            url: paUrl,
            title: 'Program and Administrative Services (PA) - Canada.ca',
            aliases: ['PA'],
            aliasesNormalized: ['pa'],
            classifications: ['PA-01'],
          },
        ],
        payRates: [
          {
            sourceUrl: itUrl,
            title: 'Information Technology (IT) - Canada.ca',
            language: 'en',
            classification: 'IT-05',
            step: 1,
            amount: 133582,
            displayAmount: '133,582',
            effectiveLabel: 'Z) December 22, 2024 – Wage Adjustment',
            effectiveYear: 2024,
            tableOrder: 1,
            rowOrder: 1,
          },
        ],
        lookups: {
          aliasMap: {
            it: [itUrl],
            pa: [paUrl],
          },
          classificationMap: {
            'IT-05': [itUrl],
          },
        },
      });

      axios.post.mockResolvedValue({
        data: [
          [
            {
              page_content: 'Article 9 overtime details',
              metadata: { source: '/path/to/it.txt', page: 9, file_id: 'file-it' },
            },
            0.15,
          ],
        ],
      });

      const fileSearchTool = await createFileSearchTool({
        userId: 'user1',
        agentId: process.env.CBA_CORPUS_AGENT_ID,
        files: [
          {
            file_id: 'file-it',
            filename: 'it.txt',
            citationUrl: itUrl,
            citationTitle: 'Information Technology (IT) - Canada.ca',
            language: 'en',
          },
          {
            file_id: 'file-pa',
            filename: 'pa.txt',
            citationUrl: paUrl,
            citationTitle: 'Program and Administrative Services (PA) - Canada.ca',
            language: 'en',
          },
        ],
      });

      await fileSearchTool.func({
        query: 'What does the IT collective agreement say about overtime?',
      });

      expect(axios.post).toHaveBeenCalledWith(
        'http://localhost:8000/query_multiple',
        expect.objectContaining({
          file_ids: ['file-it'],
        }),
        expect.any(Object),
      );
    });

    it('should fail fast when the RAG API is unreachable', async () => {
      generateShortLivedToken.mockReturnValue('mock-jwt-token');
      axios.post.mockRejectedValue(
        Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:8000'), {
          code: 'ECONNREFUSED',
        }),
      );

      const fileSearchTool = await createFileSearchTool({
        userId: 'user1',
        files: [{ file_id: 'file-1', filename: 'test.pdf' }],
      });

      const first = await fileSearchTool.func({ query: 'sick leave article' });
      expect(first[0]).toContain('temporarily unavailable');
      expect(axios.post).toHaveBeenCalledTimes(1);

      const second = await fileSearchTool.func({ query: 'follow-up question' });
      expect(second[0]).toContain('temporarily unavailable');
      expect(axios.post).toHaveBeenCalledTimes(1);
    });
  });
});

describe('entity_id scoping by file origin', () => {
  const ORIGINAL_RAG_API_URL = process.env.RAG_API_URL;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.RAG_API_URL = 'http://localhost:8000';
    generateShortLivedToken.mockReturnValue('mock-jwt-token');
    axios.post.mockImplementation((url) => {
      if (String(url).endsWith('/query_multiple')) {
        return Promise.reject(new Error('query_multiple unavailable'));
      }
      return Promise.resolve({ data: [] });
    });
  });

  afterEach(() => {
    if (ORIGINAL_RAG_API_URL === undefined) {
      delete process.env.RAG_API_URL;
    } else {
      process.env.RAG_API_URL = ORIGINAL_RAG_API_URL;
    }
  });

  function bodiesSent() {
    return axios.post.mock.calls
      .filter(([url]) => String(url).endsWith('/query'))
      .map(([, body]) => body);
  }

  it('marks only agent knowledge-base files for entity scoping', async () => {
    getFiles.mockResolvedValueOnce([{ file_id: 'kb-1', filename: 'kb.pdf' }]);

    const { files } = await primeFiles({
      req: { user: { id: 'user1', role: 'USER' } },
      agentId: 'agent_123',
      tool_resources: {
        file_search: {
          file_ids: ['kb-1'],
          files: [{ file_id: 'user-1', filename: 'attachment.txt' }],
        },
      },
    });

    expect(files.find((file) => file.file_id === 'kb-1').fromAgent).toBe(true);
    expect(files.find((file) => file.file_id === 'user-1').fromAgent).toBe(false);
  });

  it('sends entity_id only for agent knowledge-base files', async () => {
    const tool = await createFileSearchTool({
      userId: 'user1',
      entity_id: 'agent_123',
      files: [
        { file_id: 'kb-1', filename: 'kb.pdf', fromAgent: true },
        { file_id: 'user-1', filename: 'attachment.txt', fromAgent: false },
      ],
    });
    await tool.func({ query: 'q' });

    const bodies = bodiesSent();
    expect(bodies.find((b) => b.file_id === 'kb-1').entity_id).toBe('agent_123');
    expect(bodies.find((b) => b.file_id === 'user-1').entity_id).toBeUndefined();
  });

  it('omits entity_id when fromAgent is not set (safe default)', async () => {
    const tool = await createFileSearchTool({
      userId: 'user1',
      entity_id: 'agent_123',
      files: [{ file_id: 'legacy-1', filename: 'legacy.pdf' }],
    });
    await tool.func({ query: 'q' });
    expect(bodiesSent()[0].entity_id).toBeUndefined();
  });

  it('sends no entity_id when none is provided', async () => {
    const tool = await createFileSearchTool({
      userId: 'user1',
      files: [{ file_id: 'f1', filename: 'a.txt', fromAgent: true }],
    });
    await tool.func({ query: 'q' });
    expect(bodiesSent()[0].entity_id).toBeUndefined();
  });
});
