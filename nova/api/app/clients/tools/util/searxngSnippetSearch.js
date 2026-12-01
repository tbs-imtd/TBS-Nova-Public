const axios = require('axios');
const { tool } = require('@langchain/core/tools');
const { Constants } = require('@librechat/agents');
const { Tools, SafeSearchTypes } = require('librechat-data-provider');

const DEFAULT_MAX_RESULTS = 5;
const MAX_RESULTS_LIMIT = 20;
const DEFAULT_SEARCH_TIMEOUT_MS = 7500;
const MAX_SEARCH_TIMEOUT_MS = 10000;
const MAX_QUERY_LENGTH = 500;

const searxngSearchJsonSchema = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description: 'Search query for public web results',
    },
    images: {
      type: 'boolean',
      description: 'Whether to search image results',
    },
    videos: {
      type: 'boolean',
      description: 'Whether to search video results',
    },
    news: {
      type: 'boolean',
      description: 'Whether to search news results',
    },
  },
  required: ['query'],
};

function getBoundedInteger(value, fallback, min, max) {
  const parsed = Number.parseInt(value, 10);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  return Math.max(min, Math.min(parsed, max));
}

function normalizeSearchUrl(instanceUrl) {
  if (!instanceUrl) {
    throw new Error('SEARXNG_INSTANCE_URL is not configured.');
  }

  return instanceUrl.endsWith('/search') ? instanceUrl : `${instanceUrl.replace(/\/$/, '')}/search`;
}

function getHostname(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

function getCategory({ images, videos, news }) {
  if (images === true) {
    return 'images';
  }
  if (videos === true) {
    return 'videos';
  }
  if (news === true) {
    return 'news';
  }
  return 'general';
}

function validateQuery(query) {
  if (!query) {
    return 'A search query is required.';
  }
  if (query.length > MAX_QUERY_LENGTH) {
    return `Search query is too long. Keep it under ${MAX_QUERY_LENGTH} characters.`;
  }

  for (let i = 0; i < query.length; i++) {
    const charCode = query.charCodeAt(i);
    if (charCode < 32 || charCode === 127) {
      return 'Search query contains unsupported control characters.';
    }
  }

  return null;
}

function toOrganicResult(result, index) {
  const link = result.url ?? '';
  return {
    position: index + 1,
    title: result.title ?? '',
    link,
    snippet: result.content ?? '',
    date: result.publishedDate ?? '',
    attribution: getHostname(link),
    processed: false,
  };
}

function buildReferences(results) {
  return results
    .filter((result) => result.link)
    .map((result) => ({
      type: 'link',
      link: result.link,
      title: result.title,
      attribution: result.attribution,
    }));
}

function formatResultsForLLM(turn, results) {
  if (results.organic.length === 0) {
    return 'No SearXNG results were found for this query.';
  }

  const output = [`=== Web Results, Turn ${turn} ===`, ''];
  for (let i = 0; i < results.organic.length; i++) {
    const result = results.organic[i];
    output.push(`# Search ${i}: ${result.title ? `"${result.title}"` : '(no title)'}`);
    output.push(`Anchor: \\ue202turn${turn}search${i}`);
    output.push(`URL: ${result.link}`);
    if (result.snippet) {
      output.push(`Summary: ${result.snippet}`);
    }
    if (result.date) {
      output.push(`Date: ${result.date}`);
    }
    if (result.attribution) {
      output.push(`Source: ${result.attribution}`);
    }
    output.push('');
  }

  return output.join('\n');
}

function getSearchErrorMessage(error) {
  if (error?.code === 'ECONNABORTED') {
    return 'SearXNG search timed out. Please try again.';
  }

  const status = error?.response?.status;
  if (status === 429) {
    return 'SearXNG search is rate limited. Please try again shortly.';
  }
  if (status >= 500) {
    return 'SearXNG search is temporarily unavailable. Please try again shortly.';
  }
  if (status >= 400) {
    return 'SearXNG rejected the search request.';
  }

  return 'SearXNG search is temporarily unavailable. Please try again shortly.';
}

function logSearchMetric(logger, status, metric) {
  logger?.info?.('[SearXNG snippet search]', { status, ...metric });
}

function logSearchFailure(logger, error, metric) {
  logger?.warn?.('[SearXNG snippet search] failed', {
    ...metric,
    code: error?.code,
    httpStatus: error?.response?.status,
  });
}

function createSearxngSnippetSearchTool({
  searxngInstanceUrl,
  searxngApiKey,
  scraperTimeout,
  maxResults,
  safeSearch = SafeSearchTypes.MODERATE,
  onSearchResults,
  logger,
}) {
  const searchUrl = normalizeSearchUrl(searxngInstanceUrl);
  const timeout = getBoundedInteger(
    scraperTimeout ?? process.env.SEARXNG_SEARCH_TIMEOUT_MS,
    DEFAULT_SEARCH_TIMEOUT_MS,
    1,
    MAX_SEARCH_TIMEOUT_MS,
  );
  const resultLimit = getBoundedInteger(
    maxResults ?? process.env.SEARXNG_MAX_RESULTS,
    DEFAULT_MAX_RESULTS,
    1,
    MAX_RESULTS_LIMIT,
  );

  return tool(
    async (rawParams, runnableConfig) => {
      const params = rawParams ?? {};
      const query = typeof params.query === 'string' ? params.query.trim() : '';
      const validationError = validateQuery(query);
      if (validationError) {
        return [validationError, { [Constants.WEB_SEARCH]: { turn: 0 } }];
      }

      const headers = {};
      if (searxngApiKey) {
        headers['X-API-Key'] = searxngApiKey;
      }

      const startedAt = Date.now();
      const category = getCategory(params);

      try {
        const response = await axios.get(searchUrl, {
          headers,
          timeout,
          params: {
            q: query,
            format: 'json',
            pageno: 1,
            language: 'all',
            safesearch: safeSearch,
            categories: category,
            engines: 'google,bing,duckduckgo',
          },
        });

        const rawResults = Array.isArray(response.data?.results) ? response.data.results : [];
        const organic = rawResults.slice(0, resultLimit).map(toOrganicResult);
        const resultData = {
          organic,
          topStories: [],
          images: [],
          videos: [],
          news: [],
          relatedSearches: Array.isArray(response.data?.suggestions)
            ? response.data.suggestions.map((suggestion) => ({ query: suggestion }))
            : [],
          places: [],
          shopping: [],
          peopleAlsoAsk: [],
        };
        const turn = runnableConfig?.toolCall?.turn ?? 0;
        const references = buildReferences(organic);
        const data = { turn, ...resultData, references };
        if (runnableConfig) {
          onSearchResults?.({ success: true, data: resultData }, runnableConfig);
        }
        logSearchMetric(logger, 'success', {
          durationMs: Date.now() - startedAt,
          resultCount: organic.length,
          category,
        });
        return [formatResultsForLLM(turn, resultData), { [Constants.WEB_SEARCH]: data }];
      } catch (error) {
        const message = getSearchErrorMessage(error);
        const metric = {
          durationMs: Date.now() - startedAt,
          resultCount: 0,
          category,
        };
        logSearchFailure(logger, error, metric);
        if (runnableConfig) {
          onSearchResults?.({ success: false, error: message }, runnableConfig);
        }
        return [
          `SearXNG search failed: ${message}`,
          {
            [Constants.WEB_SEARCH]: {
              turn: runnableConfig?.toolCall?.turn ?? 0,
              organic: [],
              references: [],
              error: message,
            },
          },
        ];
      }
    },
    {
      name: Tools.web_search,
      description: 'Search the public web using the local SearXNG instance.',
      schema: searxngSearchJsonSchema,
      responseFormat: Constants.CONTENT_AND_ARTIFACT,
    },
  );
}

module.exports = { createSearxngSnippetSearchTool, normalizeSearchUrl };
