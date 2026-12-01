const axios = require('axios');
const { Constants } = require('@librechat/agents');
const { createSearxngSnippetSearchTool } = require('./searxngSnippetSearch');

jest.mock('axios');

const createRunnableConfig = () => ({
  toolCall: {
    id: 'call_search',
    name: 'web_search',
    turn: 3,
  },
  metadata: {
    user_id: 'user_123',
    thread_id: 'thread_123',
    run_id: 'run_123',
  },
});

const createLogger = () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
});

describe('createSearxngSnippetSearchTool', () => {
  const savedMaxResults = process.env.SEARXNG_MAX_RESULTS;
  const savedTimeout = process.env.SEARXNG_SEARCH_TIMEOUT_MS;

  beforeEach(() => {
    jest.clearAllMocks();
    delete process.env.SEARXNG_MAX_RESULTS;
    delete process.env.SEARXNG_SEARCH_TIMEOUT_MS;
  });

  afterEach(() => {
    if (savedMaxResults === undefined) {
      delete process.env.SEARXNG_MAX_RESULTS;
    } else {
      process.env.SEARXNG_MAX_RESULTS = savedMaxResults;
    }

    if (savedTimeout === undefined) {
      delete process.env.SEARXNG_SEARCH_TIMEOUT_MS;
    } else {
      process.env.SEARXNG_SEARCH_TIMEOUT_MS = savedTimeout;
    }
  });

  it('returns snippet-only SearXNG results with references and metrics', async () => {
    const logger = createLogger();
    const onSearchResults = jest.fn();
    axios.get.mockResolvedValue({
      data: {
        results: [
          {
            title: 'Canada AI policy',
            url: 'https://ised-isde.canada.ca/example',
            content: 'A policy update summary',
            publishedDate: '2026-05-01',
          },
        ],
        suggestions: ['Canada AI strategy'],
      },
    });

    const searchTool = createSearxngSnippetSearchTool({
      searxngInstanceUrl: 'http://searxng:8080',
      onSearchResults,
      logger,
    });
    const [content, artifact] = await searchTool.func(
      { query: 'Canada AI policy' },
      undefined,
      createRunnableConfig(),
    );

    expect(content).toContain('Canada AI policy');
    expect(artifact[Constants.WEB_SEARCH].organic).toHaveLength(1);
    expect(artifact[Constants.WEB_SEARCH].references).toEqual([
      {
        type: 'link',
        link: 'https://ised-isde.canada.ca/example',
        title: 'Canada AI policy',
        attribution: 'ised-isde.canada.ca',
      },
    ]);
    expect(onSearchResults).toHaveBeenCalledWith(
      expect.objectContaining({ success: true }),
      expect.any(Object),
    );
    expect(logger.info).toHaveBeenCalledWith(
      '[SearXNG snippet search]',
      expect.objectContaining({ status: 'success', resultCount: 1 }),
    );
  });

  it('caps result count and applies configured timeout', async () => {
    process.env.SEARXNG_MAX_RESULTS = '2';
    process.env.SEARXNG_SEARCH_TIMEOUT_MS = '9500';
    axios.get.mockResolvedValue({
      data: {
        results: [
          { title: 'One', url: 'https://example.com/1', content: 'one' },
          { title: 'Two', url: 'https://example.com/2', content: 'two' },
          { title: 'Three', url: 'https://example.com/3', content: 'three' },
        ],
      },
    });

    const searchTool = createSearxngSnippetSearchTool({
      searxngInstanceUrl: 'http://searxng:8080',
      logger: createLogger(),
    });
    const [, artifact] = await searchTool.func(
      { query: 'test', news: true },
      undefined,
      createRunnableConfig(),
    );

    expect(artifact[Constants.WEB_SEARCH].organic).toHaveLength(2);
    expect(axios.get).toHaveBeenCalledWith(
      'http://searxng:8080/search',
      expect.objectContaining({
        timeout: 9500,
        params: expect.objectContaining({ categories: 'news' }),
      }),
    );
  });

  it('uses explicit maxResults before the environment default', async () => {
    process.env.SEARXNG_MAX_RESULTS = '2';
    axios.get.mockResolvedValue({
      data: {
        results: Array.from({ length: 6 }, (_, index) => ({
          title: `Result ${index + 1}`,
          url: `https://example.com/${index + 1}`,
          content: `summary ${index + 1}`,
        })),
      },
    });

    const searchTool = createSearxngSnippetSearchTool({
      searxngInstanceUrl: 'http://searxng:8080',
      maxResults: 4,
      logger: createLogger(),
    });
    const [, artifact] = await searchTool.func(
      { query: 'test' },
      undefined,
      createRunnableConfig(),
    );

    expect(artifact[Constants.WEB_SEARCH].organic).toHaveLength(4);
  });

  it('handles malformed and empty result payloads without throwing', async () => {
    axios.get.mockResolvedValue({ data: { results: { invalid: true } } });

    const searchTool = createSearxngSnippetSearchTool({
      searxngInstanceUrl: 'http://searxng:8080',
      logger: createLogger(),
    });
    const [content, artifact] = await searchTool.func(
      { query: 'test' },
      undefined,
      createRunnableConfig(),
    );

    expect(content).toBe('No SearXNG results were found for this query.');
    expect(artifact[Constants.WEB_SEARCH].organic).toEqual([]);
  });

  it('returns a clear unavailable state for upstream timeouts without logging the query', async () => {
    const logger = createLogger();
    const onSearchResults = jest.fn();
    axios.get.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout of 7500ms exceeded' });

    const searchTool = createSearxngSnippetSearchTool({
      searxngInstanceUrl: 'http://searxng:8080',
      onSearchResults,
      logger,
    });
    const [content, artifact] = await searchTool.func(
      { query: 'sensitive search text' },
      undefined,
      createRunnableConfig(),
    );

    expect(content).toContain('SearXNG search timed out');
    expect(artifact[Constants.WEB_SEARCH].error).toBe(
      'SearXNG search timed out. Please try again.',
    );
    expect(logger.warn).toHaveBeenCalledWith(
      '[SearXNG snippet search] failed',
      expect.not.objectContaining({ query: 'sensitive search text' }),
    );
    expect(logger.error).not.toHaveBeenCalled();
    expect(onSearchResults).toHaveBeenCalledWith(
      expect.objectContaining({ success: false }),
      expect.any(Object),
    );
  });

  it('rejects unsupported query input before calling SearXNG', async () => {
    const searchTool = createSearxngSnippetSearchTool({
      searxngInstanceUrl: 'http://searxng:8080',
      logger: createLogger(),
    });
    const [content] = await searchTool.func({ query: `test${String.fromCharCode(0)}` });

    expect(content).toBe('Search query contains unsupported control characters.');
    expect(axios.get).not.toHaveBeenCalled();
  });
});
