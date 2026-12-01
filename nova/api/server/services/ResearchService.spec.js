const axios = require('axios');
const dns = require('dns').promises;
const mockGetEffectiveModelAssignment = jest.fn();

jest.mock('~/server/services/ModelPolicyService', () => ({
  getEffectiveModelAssignment: (...args) => mockGetEffectiveModelAssignment(...args),
}));

const {
  buildWorkerRequest,
  buildAzureDeepResearchRequest,
  buildAzureDeepResearchClarificationRequest,
  buildResearchMarkdown,
  callAzureDeepResearch,
  callAzureDeepResearchClarification,
  prepareAzureDeepResearch,
  prepareAzureDeepResearchClarification,
  normalizeAzureDeepResearchResponse,
  normalizeDeepResearchClarificationPreflight,
  resolveAzureDeepResearchClientConfig,
  resolveProtectedBSourceAnalysisClientConfig,
  buildAzureDeepResearchClientOptions,
  formatDeepResearchErrorMessage,
  serializeDeepResearchError,
  buildDeepResearchSearchQueries,
  resolveIncludeWeb,
  resolveResearchMode,
  resolveReportDepth,
  resolveSourceProfile,
  resolveSearchProvider,
  classifySourceBadge,
  resolveFileSourceContent,
  assertWorkerConfig,
  assertAllowedClassification,
  assertProtectedBSourceAnalysisRequest,
  assertSelectedSourceScope,
  resolveResearchKind,
  normalizeFileSources,
  normalizeSearxngResults,
  resolveKnowledgeBaseSourceContent,
  resolveProtectedBSourceAnalysisSources,
  normalizeKnowledgeBaseSources,
  summarizeActivitySources,
  summarizeActivityEvidence,
  dedupeAndRankSearchSources,
  filterRelevantSearchSources,
  scoreSearchSourceRelevance,
  fetchSourceContent,
  splitSourcesByDomainPolicy,
} = require('./ResearchService');

function createMappedAzureAppConfig({ includeProtectedBModel = true } = {}) {
  const modelNames = ['gpt-5.4', ...(includeProtectedBModel ? ['gpt-5.1'] : [])];
  return {
    endpoints: {
      azureOpenAI: {
        modelNames,
        modelGroupMap: {
          'gpt-5.4': { group: 'general-models' },
          ...(includeProtectedBModel ? { 'gpt-5.1': { group: 'protected-b-models' } } : {}),
        },
        groupMap: {
          'general-models': {
            apiKey: 'general-key',
            baseURL: 'https://general-resource.openai.azure.com/openai/v1/',
            deploymentName: 'gpt-5.4-general',
            serverless: true,
            models: { 'gpt-5.4': true },
          },
          ...(includeProtectedBModel
            ? {
                'protected-b-models': {
                  apiKey: 'protected-b-key',
                  baseURL: 'https://protected-b-resource.openai.azure.com/openai/v1/',
                  deploymentName: 'gpt-5.1-certified-ptu',
                  serverless: true,
                  models: { 'gpt-5.1': true },
                },
              }
            : {}),
        },
      },
    },
  };
}

describe('ResearchService', () => {
  it('fails closed for an invalid identity group even when an environment key is available', () => {
    const appConfig = createMappedAzureAppConfig();
    appConfig.endpoints.azureOpenAI.groupMap['general-models'].authType = 'managedIdentity';
    expect(() =>
      resolveAzureDeepResearchClientConfig({ appConfig, env: { AZURE_API_KEY: 'fallback-key' } }),
    ).toThrow('Invalid Foundry identity');
  });

  it('uses identity auth for research and Protected B source analysis without environment-key fallback', () => {
    const appConfig = createMappedAzureAppConfig();
    for (const group of Object.values(appConfig.endpoints.azureOpenAI.groupMap)) {
      delete group.apiKey;
      group.authType = 'managedIdentity';
    }
    const research = resolveAzureDeepResearchClientConfig({
      appConfig,
      env: { AZURE_API_KEY: 'ignored-key' },
    });
    const sourceAnalysis = resolveProtectedBSourceAnalysisClientConfig({ appConfig, env: {} });
    for (const config of [research, sourceAnalysis]) {
      expect(config.apiKey).toBeUndefined();
      expect(config.authType).toBe('managedIdentity');
      expect(config.defaultHeaders).not.toHaveProperty('api-key');
      const options = buildAzureDeepResearchClientOptions(config, {});
      expect(options.apiKey).toEqual(expect.any(Function));
      expect(options.fetch).toEqual(expect.any(Function));
    }
    expect(sourceAnalysis.model).toBe('gpt-5.1-certified-ptu');
  });

  beforeEach(() => {
    mockGetEffectiveModelAssignment.mockReset();
  });

  describe('resolveSearchProvider', () => {
    it('defaults to Azure Deep Research', () => {
      expect(resolveSearchProvider(undefined, {})).toBe('azure_deep_research');
    });

    it('keeps Nova SearXNG available as a fallback provider', () => {
      expect(resolveSearchProvider('nova_searxng', {})).toBe('nova_searxng');
    });

    it('normalizes the legacy Azure web search provider to Azure Deep Research', () => {
      expect(resolveSearchProvider('azure_web_search', {})).toBe('azure_deep_research');
    });

    it('rejects unsupported providers', () => {
      expect(() => resolveSearchProvider('unsupported', {})).toThrow(
        'Unsupported Deep Research search provider',
      );
    });
  });

  describe('resolveReportDepth', () => {
    it('defaults to standard reports', () => {
      expect(resolveReportDepth(undefined, {})).toBe('standard');
    });

    it('allows supported report depths', () => {
      expect(resolveReportDepth('standard', {})).toBe('standard');
    });

    it('falls back to the configured report depth', () => {
      expect(resolveReportDepth('invalid', { DEEP_RESEARCH_DEFAULT_REPORT_DEPTH: 'brief' })).toBe(
        'brief',
      );
    });
  });

  describe('resolveResearchMode', () => {
    it('defaults to standard research mode', () => {
      expect(resolveResearchMode(undefined, {})).toBe('default');
    });

    it('allows supported research modes', () => {
      expect(resolveResearchMode('lite', {})).toBe('lite');
    });
  });

  describe('resolveSourceProfile', () => {
    it('defaults to Canada-first source profile', () => {
      expect(resolveSourceProfile(undefined, {})).toBe('canada_first');
    });

    it('allows broad web source profile', () => {
      expect(resolveSourceProfile('broad', {})).toBe('broad');
    });
  });

  describe('resolveIncludeWeb', () => {
    it('defaults to web search enabled', () => {
      expect(resolveIncludeWeb(undefined)).toBe(true);
    });

    it('allows web search to be disabled explicitly', () => {
      expect(resolveIncludeWeb(false)).toBe(false);
    });
  });

  describe('assertWorkerConfig', () => {
    it('rejects missing worker settings', () => {
      expect(() => assertWorkerConfig({})).toThrow('worker is not configured');
    });
  });

  describe('assertAllowedClassification', () => {
    it('rejects Protected B request classifications', () => {
      expect(() => assertAllowedClassification({ dataClassification: 'protected_b' })).toThrow(
        'Unclassified',
      );
    });

    it('rejects Protected B conversation classifications', () => {
      expect(() => assertAllowedClassification({}, { dataClassification: 'protected_b' })).toThrow(
        'Unclassified',
      );
    });

    it('never lets a client classification downgrade a persisted Protected B conversation', () => {
      expect(() =>
        assertAllowedClassification(
          { dataClassification: 'unclassified', classificationMode: 'unclassified' },
          { dataClassification: 'protected_b' },
        ),
      ).toThrow('Unclassified');
    });

    it('allows Protected B Source Analysis only for Protected B classifications', () => {
      expect(() =>
        assertAllowedClassification({
          dataClassification: 'protected_b',
          deepResearch: { researchKind: 'protected_b_sources' },
        }),
      ).not.toThrow();
      expect(() =>
        assertAllowedClassification({
          dataClassification: 'unclassified',
          deepResearch: { researchKind: 'protected_b_sources' },
        }),
      ).toThrow('Protected B conversations');
    });
  });

  describe('resolveResearchKind', () => {
    it('defaults to unclassified web research', () => {
      expect(resolveResearchKind({})).toBe('unclassified_web');
    });

    it('keeps explicit Protected B source analysis kind', () => {
      expect(resolveResearchKind({ deepResearch: { researchKind: 'protected_b_sources' } })).toBe(
        'protected_b_sources',
      );
    });
  });

  describe('assertProtectedBSourceAnalysisRequest', () => {
    it('rejects web search and web sources', () => {
      expect(() =>
        assertProtectedBSourceAnalysisRequest({
          body: { deepResearch: { includeWeb: true } },
          workerPayload: { include_web: false, sources: [{ id: 'file-1', type: 'file' }] },
        }),
      ).toThrow('cannot use web search');
      expect(() =>
        assertProtectedBSourceAnalysisRequest({
          body: { deepResearch: { includeWeb: false } },
          workerPayload: {
            include_web: false,
            sources: [{ id: 'web:1', type: 'web', url: 'https://example.test' }],
          },
        }),
      ).toThrow('selected files and knowledge bases');
    });

    it('requires at least one selected file or knowledge base', () => {
      expect(() =>
        assertProtectedBSourceAnalysisRequest({
          body: { deepResearch: { includeWeb: false } },
          workerPayload: { include_web: false, sources: [] },
        }),
      ).toThrow('at least one approved Protected B');
    });
  });

  describe('assertSelectedSourceScope', () => {
    it('allows web-only research', () => {
      expect(() => assertSelectedSourceScope({ includeWeb: true, sources: [] })).not.toThrow();
    });

    it('allows selected-source-only research', () => {
      expect(() =>
        assertSelectedSourceScope({
          includeWeb: false,
          sources: [{ id: 'file-1', type: 'file' }],
        }),
      ).not.toThrow();
    });

    it('rejects runs with web disabled and no selected sources', () => {
      expect(() => assertSelectedSourceScope({ includeWeb: false, sources: [] })).toThrow(
        'web search or at least one selected file',
      );
    });
  });

  describe('source normalization', () => {
    it('only passes selected files from the request body', () => {
      expect(
        normalizeFileSources([
          { file_id: 'file-1', filepath: 'a.pdf', type: 'application/pdf' },
          { filepath: 'missing-id.pdf' },
        ]),
      ).toEqual([
        {
          id: 'file-1',
          type: 'file',
          title: 'a.pdf',
          file_id: 'file-1',
          metadata: {
            filepath: 'a.pdf',
            mimeType: 'application/pdf',
          },
        },
      ]);
    });

    it('deduplicates selected knowledge bases', () => {
      expect(normalizeKnowledgeBaseSources(['kb-1', 'kb-1', 'kb-2'])).toEqual([
        {
          id: 'kb-1',
          type: 'knowledge_base',
          title: 'kb-1',
          knowledge_base_id: 'kb-1',
        },
        {
          id: 'kb-2',
          type: 'knowledge_base',
          title: 'kb-2',
          knowledge_base_id: 'kb-2',
        },
      ]);
    });

    it('normalizes Nova SearXNG results as web sources', () => {
      expect(
        normalizeSearxngResults({
          results: [{ title: 'Result', url: 'https://example.test', content: 'Snippet' }],
        }),
      ).toEqual([
        expect.objectContaining({
          type: 'web',
          title: 'Result',
          url: 'https://example.test',
          snippet: 'Snippet',
        }),
      ]);
    });

    it('removes SearXNG missing-term diagnostics from snippets', () => {
      expect(
        normalizeSearxngResults({
          results: [
            {
              title: 'Result',
              url: 'https://example.test',
              content: 'Useful source summary. Missing: Deep smoke snippet 2 bullets.',
            },
          ],
        })[0].snippet,
      ).toBe('Useful source summary');
    });

    it('builds worker payload with selected sources and provider', () => {
      const payload = buildWorkerRequest({
        body: {
          text: 'Assess this',
          deepResearch: {
            allowedDomains: ['https://Canada.ca/en', 'gc.ca', 'canada.ca'],
            blockedDomains: ['facebook.com', 'https://x.com/some/path'],
          },
          files: [{ file_id: 'file-1', filepath: 'a.pdf' }],
          kbAttachments: ['kb-1'],
        },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'nova_searxng',
      });

      expect(payload).toMatchObject({
        run_id: 'convo-1',
        user_id: 'user-1',
        query: 'Assess this',
        message_id: 'message-1',
        conversation_id: 'convo-1',
        search_provider: 'nova_searxng',
        include_web: true,
        mode: 'default',
        report_depth: 'standard',
        source_profile: 'canada_first',
        source_policy: {
          allowed_domains: ['canada.ca', 'gc.ca'],
          blocked_domains: ['facebook.com', 'x.com'],
        },
        web_search: {
          search_context_size: 'medium',
          user_location: { type: 'approximate', country: 'CA' },
          filters: {
            allowed_domains: ['canada.ca', 'gc.ca'],
            blocked_domains: ['facebook.com', 'x.com'],
          },
        },
        sources: [
          expect.objectContaining({ id: 'file-1', type: 'file' }),
          expect.objectContaining({ id: 'kb-1', type: 'knowledge_base' }),
        ],
      });
    });

    it('uses trusted admin domain policy when the client omits Deep Research filters', () => {
      const payload = buildWorkerRequest({
        body: {
          text: 'Assess this',
          deepResearch: {},
        },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'azure_deep_research',
        env: {
          DEEP_RESEARCH_ALLOWED_DOMAINS: JSON.stringify(['canada.ca', 'gc.ca']),
          DEEP_RESEARCH_BLOCKED_DOMAINS: JSON.stringify(['facebook.com']),
        },
      });

      expect(payload.source_policy).toEqual({
        allowed_domains: ['canada.ca', 'gc.ca'],
        blocked_domains: ['facebook.com'],
      });
      expect(payload.web_search.filters).toEqual({
        allowed_domains: ['canada.ca', 'gc.ca'],
        blocked_domains: ['facebook.com'],
      });
    });

    it('does not let client Deep Research filters widen admin allowed domains', () => {
      expect(() =>
        buildWorkerRequest({
          body: {
            text: 'Assess this',
            deepResearch: {
              allowedDomains: ['example.com'],
            },
          },
          userId: 'user-1',
          conversationId: 'convo-1',
          messageId: 'message-1',
          searchProvider: 'azure_deep_research',
          env: {
            DEEP_RESEARCH_ALLOWED_DOMAINS: JSON.stringify(['canada.ca']),
          },
        }),
      ).toThrow(
        'Requested allowedDomains must be within admin-configured Deep Research allowed domains.',
      );
    });

    it('lets client Deep Research filters narrow within admin allowed domains', () => {
      const payload = buildWorkerRequest({
        body: {
          text: 'Assess this',
          deepResearch: {
            allowedDomains: ['statcan.gc.ca'],
            blockedDomains: ['reddit.com'],
          },
        },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'azure_deep_research',
        env: {
          DEEP_RESEARCH_ALLOWED_DOMAINS: JSON.stringify(['gc.ca', 'canada.ca']),
          DEEP_RESEARCH_BLOCKED_DOMAINS: JSON.stringify(['facebook.com']),
        },
      });

      expect(payload.source_policy).toEqual({
        allowed_domains: ['statcan.gc.ca'],
        blocked_domains: ['facebook.com', 'reddit.com'],
      });
      expect(payload.web_search.filters).toEqual({
        allowed_domains: ['statcan.gc.ca'],
        blocked_domains: ['facebook.com', 'reddit.com'],
      });
    });

    it('splits SearXNG sources by resolved Deep Research domain policy', () => {
      const { acceptedSources, rejectedSources } = splitSourcesByDomainPolicy(
        [
          { id: 'allowed', url: 'https://www.canada.ca/news', title: 'Allowed' },
          { id: 'subdomain', url: 'https://open.canada.ca/data', title: 'Subdomain' },
          { id: 'blocked', url: 'https://facebook.com/post', title: 'Blocked' },
          { id: 'outside', url: 'https://example.com/report', title: 'Outside' },
          { id: 'invalid', url: '', title: 'Invalid' },
        ],
        {
          allowed_domains: ['canada.ca'],
          blocked_domains: ['facebook.com'],
        },
      );

      expect(acceptedSources.map((source) => source.id)).toEqual(['allowed', 'subdomain']);
      expect(rejectedSources.map((source) => source.id)).toEqual(['blocked', 'outside', 'invalid']);
    });

    it('uses clarified Deep Research prompt for the worker while preserving the original query', () => {
      const payload = buildWorkerRequest({
        body: {
          text: 'Research AI safety in the GC',
          deepResearch: {
            clarification: {
              originalQuery: 'Research AI safety in the GC',
              refinedPrompt:
                'Original request: Research AI safety in the GC\nClarifications:\n- GC means Government of Canada.',
              defaultsApplied: false,
              answers: [
                {
                  id: 'term',
                  question: 'Should GC mean Government of Canada?',
                  answer: 'Yes, Government of Canada.',
                  defaulted: false,
                },
              ],
            },
          },
        },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'azure_deep_research',
      });

      expect(payload.query).toContain('Clarifications:');
      expect(payload.original_query).toBe('Research AI safety in the GC');
      expect(payload.clarification.answers).toEqual([
        expect.objectContaining({
          id: 'term',
          answer: 'Yes, Government of Canada.',
        }),
      ]);
      expect(payload.metadata.clarification.originalQuery).toBe('Research AI safety in the GC');
    });

    it('builds worker payload with web search disabled', () => {
      const payload = buildWorkerRequest({
        body: {
          text: 'Assess this file only',
          files: [{ file_id: 'file-1', filepath: 'a.pdf' }],
          deepResearch: { includeWeb: false },
        },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'nova_searxng',
      });

      expect(payload.include_web).toBe(false);
      expect(payload.sources).toHaveLength(1);
    });

    it('builds Protected B Source Analysis payloads with web disabled', () => {
      const payload = buildWorkerRequest({
        body: {
          text: 'Analyze selected sources',
          dataClassification: 'protected_b',
          files: [{ file_id: 'file-1', filepath: 'a.pdf' }],
          deepResearch: {
            researchKind: 'protected_b_sources',
          },
        },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'azure_deep_research',
      });

      expect(payload).toMatchObject({
        research_kind: 'protected_b_sources',
        classification: 'protected_b',
        include_web: false,
        metadata: {
          research_kind: 'protected_b_sources',
          classification: 'protected_b',
        },
      });
    });

    it('maps Lite mode to brief depth and low web-search context', () => {
      const payload = buildWorkerRequest({
        body: {
          text: 'Assess this',
          deepResearch: { mode: 'lite', sourceProfile: 'broad' },
        },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'azure_deep_research',
      });

      expect(payload).toMatchObject({
        mode: 'lite',
        report_depth: 'brief',
        source_profile: 'broad',
        web_search: { search_context_size: 'low' },
      });
      expect(payload.web_search.user_location).toBeUndefined();
    });

    it('builds Azure Responses research requests with web search only by default', () => {
      const payload = buildWorkerRequest({
        body: {
          text: 'Assess this',
          deepResearch: {
            allowedDomains: ['canada.ca'],
            blockedDomains: ['facebook.com'],
          },
          files: [{ file_id: 'file-1', filepath: 'a.pdf' }],
        },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'azure_deep_research',
      });
      payload.sources[0].content = 'Extracted file content';

      expect(
        buildAzureDeepResearchRequest({
          payload,
          model: 'gpt-5.4',
          env: {
            CODE_INTERPRETER_ENABLED: 'true',
            CODE_INTERPRETER_PROVIDER: 'azure_code_interpreter',
            CODE_INTERPRETER_MAX_TOOL_CALLS: '6',
          },
        }),
      ).toMatchObject({
        model: 'gpt-5.4',
        tools: [
          {
            type: 'web_search',
            search_context_size: 'medium',
            user_location: { type: 'approximate', country: 'CA' },
            filters: {
              allowed_domains: ['canada.ca'],
              blocked_domains: ['facebook.com'],
            },
          },
        ],
      });
    });

    it('does not add Azure Code Interpreter to Deep Research even when legacy env flags are set', () => {
      const payload = buildWorkerRequest({
        body: {
          text: 'Assess this',
          files: [{ file_id: 'file-1', filepath: 'a.pdf' }],
        },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'azure_deep_research',
      });
      payload.sources[0].content = 'Extracted file content';

      expect(
        buildAzureDeepResearchRequest({
          payload,
          model: 'gpt-5.4',
          env: {
            DEEP_RESEARCH_CODE_INTERPRETER_ENABLED: 'true',
            DEEP_RESEARCH_MAX_TOOL_CALLS: '6',
            CODE_INTERPRETER_ENABLED: 'true',
            CODE_INTERPRETER_PROVIDER: 'azure_code_interpreter',
          },
        }),
      ).toMatchObject({
        model: 'gpt-5.4',
        tools: [
          {
            type: 'web_search',
            search_context_size: 'medium',
            user_location: { type: 'approximate', country: 'CA' },
          },
        ],
        max_tool_calls: 6,
      });
    });

    it('builds Source Analysis Azure requests without web search or code interpreter tools', () => {
      const payload = buildWorkerRequest({
        body: {
          text: 'Analyze selected sources',
          dataClassification: 'protected_b',
          files: [{ file_id: 'file-1', filepath: 'a.pdf' }],
          deepResearch: {
            researchKind: 'protected_b_sources',
            includeWeb: false,
          },
        },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'azure_deep_research',
      });
      payload.sources[0].content = 'Protected B file content';

      const request = buildAzureDeepResearchRequest({
        payload,
        model: 'gpt-5.4',
        env: {
          CODE_INTERPRETER_ENABLED: 'true',
          CODE_INTERPRETER_PROVIDER: 'azure_code_interpreter',
        },
      });

      expect(request.tools).toEqual([]);
      expect(request.input).toContain('Protected B source-restricted analysis');
      expect(request.input).toContain('Do not search the web');
    });

    it('normalizes Source Analysis responses as selected internal sources', () => {
      const payload = buildWorkerRequest({
        body: {
          text: 'Analyze selected sources',
          dataClassification: 'protected_b',
          files: [{ file_id: 'file-1', filepath: 'a.pdf' }],
          deepResearch: {
            researchKind: 'protected_b_sources',
            includeWeb: false,
          },
        },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'azure_deep_research',
      });
      payload.sources[0].title = 'Protected file.pdf';
      payload.sources[0].content = 'Protected B file content';

      const result = normalizeAzureDeepResearchResponse({
        payload,
        request: { model: 'gpt-5.4', tools: [] },
        config: { model: 'gpt-5.4', engine: 'azure_responses_research' },
        response: {
          id: 'resp-1',
          status: 'completed',
          output_text: 'Source Analysis report.',
        },
      });

      expect(result.sources).toEqual([
        expect.objectContaining({
          id: 'file-1',
          type: 'file',
          title: 'Protected file.pdf',
          metadata: expect.objectContaining({
            protectedBSource: true,
            citationNumber: 1,
            citationLabel: '[1]',
          }),
        }),
      ]);
      expect(result.evidence).toEqual([
        expect.objectContaining({
          source_id: 'file-1',
          relevance: 'selected_protected_b_source',
        }),
      ]);
    });

    it('normalizes Source Analysis filename source lines into numbered references', () => {
      const payload = buildWorkerRequest({
        body: {
          text: 'Analyze selected sources',
          dataClassification: 'protected_b',
          files: [
            { file_id: 'file-1', filepath: 'policy.md' },
            { file_id: 'file-2', filepath: 'notes.txt' },
          ],
          deepResearch: {
            researchKind: 'protected_b_sources',
            includeWeb: false,
          },
        },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'azure_deep_research',
      });
      payload.sources[0].title = 'nova-source-analysis-policy-brief.md';
      payload.sources[0].content = 'Protected B policy content';
      payload.sources[1].title = 'nova-source-analysis-meeting-notes.txt';
      payload.sources[1].content = 'Protected B meeting content';

      const result = normalizeAzureDeepResearchResponse({
        payload,
        request: { model: 'gpt-5.4', tools: [] },
        config: { model: 'gpt-5.4', engine: 'azure_responses_research' },
        response: {
          id: 'resp-1',
          status: 'completed',
          output_text: [
            '## Findings',
            '',
            'The pilot is limited to selected Protected B sources.',
            '',
            'Sources: nova-source-analysis-policy-brief.md, nova-source-analysis-meeting-notes.txt',
          ].join('\n'),
        },
      });
      const markdown = buildResearchMarkdown(result);

      expect(result.markdown).toContain('Sources: [1], [2]');
      expect(result.markdown).toContain('## Source References');
      expect(result.markdown).toContain(
        '| [1] | nova-source-analysis-policy-brief.md | file | file-1 |',
      );
      expect(result.markdown).toContain(
        '| [2] | nova-source-analysis-meeting-notes.txt | file | file-2 |',
      );
      expect(markdown).toContain('| [1] nova-source-analysis-policy-brief.md |');
    });

    it('uses background polling for Azure Deep Research and GPT-5.4 Responses deployments', () => {
      const payload = buildWorkerRequest({
        body: { text: 'Assess this' },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'azure_deep_research',
      });

      expect(
        buildAzureDeepResearchRequest({
          payload,
          model: 'o3-deep-research',
          engine: 'azure_native_deep_research',
          env: {},
        }),
      ).toMatchObject({
        model: 'o3-deep-research',
        background: true,
        store: true,
      });
      expect(
        buildAzureDeepResearchRequest({
          payload,
          model: 'gpt-5.4',
          engine: 'azure_responses_research',
          env: {},
        }),
      ).toMatchObject({
        model: 'gpt-5.4',
        background: true,
        store: true,
      });
    });

    it('can disable Azure background polling with configuration', () => {
      const payload = buildWorkerRequest({
        body: { text: 'Assess this' },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'azure_deep_research',
      });

      const request = buildAzureDeepResearchRequest({
        payload,
        model: 'gpt-5.4',
        engine: 'azure_responses_research',
        env: { DEEP_RESEARCH_AZURE_BACKGROUND: 'false' },
      });
      expect(request.background).toBeUndefined();
      expect(request.store).toBeUndefined();
    });
  });

  describe('Azure Deep Research helpers', () => {
    it('resolves Protected B Source Analysis only through the mapped GPT-5.1 deployment', () => {
      const config = resolveProtectedBSourceAnalysisClientConfig({
        appConfig: createMappedAzureAppConfig(),
        env: {
          DEEP_RESEARCH_AZURE_MODEL: 'o3-deep-research',
          DEEP_RESEARCH_REQUEST_TIMEOUT_MS: '901000',
        },
      });

      expect(config).toMatchObject({
        apiKey: 'protected-b-key',
        baseURL: 'https://protected-b-resource.openai.azure.com/openai/v1/',
        model: 'gpt-5.1-certified-ptu',
        timeoutMs: 901000,
        engine: 'azure_responses_research',
        nativeDeepResearchModel: null,
        defaultHeaders: { 'api-key': 'protected-b-key' },
      });
    });

    it('fails closed when Protected B Source Analysis has no mapped GPT-5.1 deployment', () => {
      let thrownError;
      try {
        resolveProtectedBSourceAnalysisClientConfig({
          appConfig: createMappedAzureAppConfig({ includeProtectedBModel: false }),
          env: { DEEP_RESEARCH_AZURE_MODEL: 'o3-deep-research' },
        });
      } catch (error) {
        thrownError = error;
      }

      expect(thrownError).toMatchObject({
        message: 'Protected B Source Analysis requires a configured GPT-5.1 Azure deployment.',
        statusCode: 503,
      });
    });

    it('pins Protected B Source Analysis calls to GPT-5.1 without external tools', async () => {
      const calls = [];
      const onTerminalResponse = jest.fn();
      const payload = buildWorkerRequest({
        body: {
          text: 'Analyze this approved source',
          dataClassification: 'protected_b',
          files: [{ file_id: 'file-1', filepath: 'approved.txt' }],
          deepResearch: {
            researchKind: 'protected_b_sources',
            includeWeb: false,
          },
        },
        userId: 'user-1',
        conversationId: 'convo-1',
        messageId: 'message-1',
        searchProvider: 'azure_deep_research',
      });
      payload.sources[0].content = 'Approved Protected B source content.';

      await callAzureDeepResearch({
        appConfig: createMappedAzureAppConfig(),
        researchEnv: { DEEP_RESEARCH_AZURE_MODEL: 'o3-deep-research' },
        payload,
        clientFactory: (config) => ({
          responses: {
            create: async (request) => {
              calls.push({ config, request });
              return {
                id: 'resp_pb_1',
                status: 'completed',
                output_text: 'The approved source supports the finding [1].',
                usage: { input_tokens: 800, output_tokens: 200, total_tokens: 1000 },
              };
            },
          },
        }),
        onTerminalResponse,
      });

      expect(calls).toHaveLength(1);
      expect(calls[0].config).toMatchObject({
        model: 'gpt-5.1-certified-ptu',
        engine: 'azure_responses_research',
        nativeDeepResearchModel: null,
      });
      expect(calls[0].request).toMatchObject({
        model: 'gpt-5.1-certified-ptu',
        tools: [],
      });
      expect(onTerminalResponse).toHaveBeenCalledTimes(1);
      expect(onTerminalResponse).toHaveBeenCalledWith(
        expect.objectContaining({
          assignmentKey: 'protected_b_source_analysis',
          billing: { model: 'gpt-5.1-certified-ptu', provider: 'azureOpenAI' },
        }),
      );
    });

    it('uses the effective Deep Research assignment, deployment, and preset', async () => {
      const calls = [];
      const onTerminalResponse = jest.fn();
      const appConfig = {
        ...createMappedAzureAppConfig(),
        config: { modelPolicy: {} },
      };
      mockGetEffectiveModelAssignment.mockResolvedValue({
        assignment: {
          preset: {
            reasoningEffort: 'medium',
            verbosity: 'high',
            allowUserReasoningOverride: false,
            onUnavailable: 'fail_closed',
          },
        },
        model: {
          endpoint: 'azureOpenAI',
          model: 'gpt-5.4',
          capabilities: { supportsDeepResearch: true },
        },
      });

      const prepared = await prepareAzureDeepResearch({
        req: { config: appConfig },
        appConfig,
        researchEnv: {},
        payload: {
          query: 'Assess this',
          include_web: true,
          mode: 'full',
          report_depth: 'deep',
          source_profile: 'canada_first',
          sources: [],
        },
      });
      await callAzureDeepResearch({
        req: { config: appConfig },
        appConfig,
        researchEnv: {},
        payload: {
          query: 'Assess this',
          include_web: true,
          mode: 'full',
          report_depth: 'deep',
          source_profile: 'canada_first',
          sources: [],
        },
        preparedCall: prepared,
        onTerminalResponse,
        clientFactory: (config) => ({
          responses: {
            create: async (request) => {
              calls.push({ config, request });
              return {
                id: 'resp_policy',
                status: 'completed',
                output_text: 'Done.',
                usage: { input_tokens: 120, output_tokens: 30, total_tokens: 150 },
              };
            },
          },
        }),
      });

      expect(mockGetEffectiveModelAssignment).toHaveBeenCalledWith({
        req: expect.objectContaining({ config: appConfig }),
        appConfig,
        assignmentKey: 'deep_research',
      });
      expect(calls[0]).toMatchObject({
        config: { model: 'gpt-5.4-general' },
        request: {
          model: 'gpt-5.4-general',
          reasoning: { effort: 'medium' },
          text: { verbosity: 'high' },
        },
      });
      expect(prepared).toMatchObject({
        assignmentKey: 'deep_research',
        deployment: 'gpt-5.4-general',
        billing: { model: 'gpt-5.4', provider: 'azureOpenAI' },
      });
      expect(onTerminalResponse).toHaveBeenCalledTimes(1);
      expect(onTerminalResponse).toHaveBeenCalledWith(
        expect.objectContaining({
          assignmentKey: 'deep_research',
          billing: { model: 'gpt-5.4', provider: 'azureOpenAI' },
        }),
      );
    });

    it('fails closed when the assigned Deep Research model lacks the capability', async () => {
      const appConfig = { ...createMappedAzureAppConfig(), config: { modelPolicy: {} } };
      mockGetEffectiveModelAssignment.mockResolvedValue({
        assignment: { preset: {} },
        model: {
          endpoint: 'azureOpenAI',
          model: 'gpt-5.1',
          capabilities: { supportsDeepResearch: false },
        },
      });

      await expect(
        callAzureDeepResearch({
          req: { config: appConfig },
          appConfig,
          payload: { query: 'Assess this', include_web: true, sources: [] },
        }),
      ).rejects.toMatchObject({ statusCode: 503 });
    });

    it('preserves Azure AI Foundry project Responses URLs', () => {
      const config = resolveAzureDeepResearchClientConfig({
        appConfig: {
          endpoints: {
            azureOpenAI: {
              groups: [
                {
                  apiKey: '${AZURE_KEY}',
                  baseURL: '${AZURE_BASE_URL}',
                  serverless: true,
                  models: {
                    'gpt-5.6-sol': true,
                  },
                },
              ],
            },
          },
        },
        env: {
          AZURE_KEY: 'key',
          AZURE_BASE_URL: 'https://example.services.ai.azure.com/api/projects/ai-sandbox/openai/v1',
        },
      });

      expect(config.baseURL).toBe(
        'https://example.services.ai.azure.com/api/projects/ai-sandbox/openai/v1/',
      );
      expect(config.model).toBe('gpt-5.6-sol');
    });

    it('builds OpenAI client options with research timeouts and a proxy dispatcher', () => {
      const options = buildAzureDeepResearchClientOptions(
        {
          apiKey: 'key',
          baseURL: 'https://example.services.ai.azure.com/api/projects/ai-sandbox/openai/v1/',
          timeoutMs: 900000,
          defaultHeaders: { 'api-key': 'key' },
        },
        { PROXY: 'http://proxy.example:8080' },
      );

      expect(options).toMatchObject({
        apiKey: 'key',
        baseURL: 'https://example.services.ai.azure.com/api/projects/ai-sandbox/openai/v1/',
        timeout: 900000,
        maxRetries: 1,
        defaultHeaders: { 'api-key': 'key' },
      });
      expect(options.fetchOptions.headersTimeout).toBe(900000);
      expect(options.fetchOptions.bodyTimeout).toBe(900000);
      expect(options.fetchOptions.dispatcher).toBeDefined();
    });

    it('keeps transport causes out of user-facing Azure client error messages', () => {
      const error = new Error('Connection error.');
      error.cause = Object.assign(new Error('request to internal.proxy.canada.ca timed out'), {
        code: 'UND_ERR_HEADERS_TIMEOUT',
      });

      expect(formatDeepResearchErrorMessage(error)).toBe('Connection error.');
      expect(serializeDeepResearchError(error)).toMatchObject({
        message: 'Connection error.',
        cause: {
          code: 'UND_ERR_HEADERS_TIMEOUT',
          message: 'request to internal.proxy.canada.ca timed out',
        },
      });
    });

    it('resolves Azure Responses API client config from serverless app config', () => {
      const config = resolveAzureDeepResearchClientConfig({
        appConfig: {
          endpoints: {
            azureOpenAI: {
              groups: [
                {
                  apiKey: '${AZURE_KEY}',
                  baseURL: '${AZURE_BASE_URL}',
                  serverless: true,
                  additionalHeaders: { 'x-test': '1' },
                },
              ],
            },
          },
        },
        env: {
          AZURE_KEY: 'key',
          AZURE_BASE_URL: 'https://resource.openai.azure.com/openai/v1/',
          DEEP_RESEARCH_AZURE_MODEL: 'o3-deep-research',
        },
      });

      expect(config).toMatchObject({
        apiKey: 'key',
        baseURL: 'https://resource.openai.azure.com/openai/v1/',
        model: 'o3-deep-research',
        engine: 'azure_native_deep_research',
        nativeDeepResearchModel: 'o3-deep-research',
        defaultHeaders: { 'x-test': '1', 'api-key': 'key' },
      });
    });

    it('prefers the Azure Responses model for clarification preflight', () => {
      const config = resolveAzureDeepResearchClientConfig({
        appConfig: {
          endpoints: {
            azureOpenAI: {
              groups: [
                {
                  apiKey: '${AZURE_KEY}',
                  baseURL: '${AZURE_BASE_URL}',
                  serverless: true,
                  models: {
                    'gpt-5.4': true,
                  },
                },
              ],
            },
          },
        },
        env: {
          AZURE_KEY: 'key',
          AZURE_BASE_URL: 'https://resource.openai.azure.com/openai/v1/',
          DEEP_RESEARCH_AZURE_MODEL: 'o3-deep-research',
        },
        preferResponsesModel: true,
      });

      expect(config).toMatchObject({
        model: 'gpt-5.4',
        engine: 'azure_responses_research',
      });
      expect(config.nativeDeepResearchModel).toBeNull();
    });

    it('falls back to a configured Azure Responses model when native o3 is missing', () => {
      const config = resolveAzureDeepResearchClientConfig({
        appConfig: {
          memory: {
            agent: {
              model: 'gpt-5.4-memory',
            },
          },
          endpoints: {
            azureOpenAI: {
              groups: [
                {
                  apiKey: '${AZURE_KEY}',
                  baseURL: '${AZURE_BASE_URL}',
                  serverless: true,
                  models: {
                    'gpt-5.4': true,
                  },
                },
              ],
            },
          },
        },
        env: {
          AZURE_KEY: 'key',
          AZURE_BASE_URL: 'https://resource.openai.azure.com/openai/v1/',
        },
      });

      expect(config).toMatchObject({
        apiKey: 'key',
        baseURL: 'https://resource.openai.azure.com/openai/v1/',
        model: 'gpt-5.4',
        engine: 'azure_responses_research',
      });
      expect(config.nativeDeepResearchModel).toBeNull();
    });

    it('accepts Nova GPT 5.4 deployment env aliases for Azure Responses research', () => {
      const config = resolveAzureDeepResearchClientConfig({
        appConfig: {},
        env: {
          AZURE_KEY: 'key',
          AZURE_BASE_URL: 'https://resource.openai.azure.com/openai/v1/',
          AZGPT54_APIKEY: 'key',
          AZGPT54_BASEURL: 'https://resource.openai.azure.com/openai/v1/',
          AZGPT54_DEPLY_NAME: 'gpt-5.4',
        },
      });

      expect(config).toMatchObject({
        model: 'gpt-5.4',
        engine: 'azure_responses_research',
      });
    });

    it('builds a bounded Azure Responses clarification request without research tools', () => {
      const request = buildAzureDeepResearchClarificationRequest({
        model: 'gpt-5.4',
        researchEnv: {},
        body: {
          text: 'can you do research on AI safety in the GC.',
          language: 'fr-FR',
          deepResearch: {
            mode: 'full',
            reportDepth: 'deep',
            sourceProfile: 'canada_first',
            includeWeb: true,
          },
        },
      });

      expect(request).toMatchObject({
        model: 'gpt-5.4',
        max_output_tokens: 1200,
      });
      expect(request.tools).toBeUndefined();
      expect(request.input).toContain('Return only a JSON object');
      expect(request.input).toContain('Write all user-facing question text in French.');
      expect(request.input).toContain("preserve the user's requested output length");
      expect(request.input).toContain(
        'Do not expand a concise request into a broad omnibus study.',
      );
    });

    it('normalizes model-generated clarification questions', () => {
      const response = normalizeDeepResearchClarificationPreflight({
        originalQuery: 'research AI safety in the GC',
        responseText: JSON.stringify({
          shouldClarify: true,
          questions: [
            {
              id: 'Jurisdiction?',
              question: 'Should GC mean Government of Canada?',
              placeholder: 'Example: yes.',
              defaultAnswer: 'Yes, GC means Government of Canada.',
            },
            {
              id: 'missing-question',
              defaultAnswer: 'Ignored.',
            },
          ],
        }),
      });

      expect(response).toEqual({
        originalQuery: 'research AI safety in the GC',
        shouldClarify: true,
        source: 'llm',
        questions: [
          {
            id: 'jurisdiction',
            question: 'Should GC mean Government of Canada?',
            placeholder: 'Example: yes.',
            defaultAnswer: 'Yes, GC means Government of Canada.',
          },
        ],
      });
    });

    it('calls Azure Responses for clarification preflight without launching research tools', async () => {
      const calls = [];
      const onTerminalResponse = jest.fn();
      const preparedCall = await prepareAzureDeepResearchClarification({
        appConfig: {
          endpoints: {
            azureOpenAI: {
              groups: [
                {
                  apiKey: '${AZURE_KEY}',
                  baseURL: '${AZURE_BASE_URL}',
                  serverless: true,
                  models: { 'gpt-5.4': true },
                },
              ],
            },
          },
        },
        researchEnv: {
          AZURE_KEY: 'key',
          AZURE_BASE_URL: 'https://resource.openai.azure.com/openai/v1/',
        },
        body: { text: 'research AI safety in the GC' },
      });
      const result = await callAzureDeepResearchClarification({
        appConfig: {
          endpoints: {
            azureOpenAI: {
              groups: [
                {
                  apiKey: '${AZURE_KEY}',
                  baseURL: '${AZURE_BASE_URL}',
                  serverless: true,
                  models: {
                    'gpt-5.4': true,
                  },
                },
              ],
            },
          },
        },
        researchEnv: {
          AZURE_KEY: 'key',
          AZURE_BASE_URL: 'https://resource.openai.azure.com/openai/v1/',
        },
        body: {
          text: 'research AI safety in the GC',
          language: 'en-US',
          deepResearch: {
            mode: 'full',
            reportDepth: 'deep',
            sourceProfile: 'canada_first',
            includeWeb: true,
          },
        },
        preparedCall,
        onTerminalResponse,
        clientFactory: (config) => ({
          responses: {
            create: async (request, options) => {
              calls.push({ config, request, options });
              return {
                id: 'resp_clarification',
                usage: {
                  input_tokens: 90,
                  output_tokens: 20,
                  total_tokens: 110,
                  output_tokens_details: { reasoning_tokens: 5 },
                },
                output_text: JSON.stringify({
                  shouldClarify: true,
                  questions: [
                    {
                      id: 'jurisdiction',
                      question: 'Should GC mean Government of Canada?',
                      defaultAnswer: 'Yes, GC means Government of Canada.',
                    },
                  ],
                }),
              };
            },
          },
        }),
      });

      expect(calls).toHaveLength(1);
      expect(calls[0].config.model).toBe('gpt-5.4');
      expect(calls[0].config.timeoutMs).toBe(900000);
      expect(calls[0].options.timeout).toBe(900000);
      expect(calls[0].request.tools).toBeUndefined();
      expect(preparedCall).toMatchObject({
        assignmentKey: 'deep_research',
        deployment: 'gpt-5.4',
        billing: { model: 'gpt-5.4', provider: 'azureOpenAI' },
      });
      expect(onTerminalResponse).toHaveBeenCalledTimes(1);
      expect(result).toMatchObject({
        originalQuery: 'research AI safety in the GC',
        shouldClarify: true,
        questions: [
          {
            id: 'jurisdiction',
            question: 'Should GC mean Government of Canada?',
            defaultAnswer: 'Yes, GC means Government of Canada.',
          },
        ],
      });
    });

    it('passes the configured timeout to GPT-5.4 Azure Responses research calls', async () => {
      const calls = [];
      const onTerminalResponse = jest.fn();

      const result = await callAzureDeepResearch({
        appConfig: {
          endpoints: {
            azureOpenAI: {
              groups: [
                {
                  apiKey: '${AZURE_KEY}',
                  baseURL: '${AZURE_BASE_URL}',
                  serverless: true,
                  models: {
                    'gpt-5.4': true,
                  },
                },
              ],
            },
          },
        },
        researchEnv: {
          AZURE_KEY: 'key',
          AZURE_BASE_URL: 'https://resource.openai.azure.com/openai/v1/',
          DEEP_RESEARCH_REQUEST_TIMEOUT_MS: '901000',
          DEEP_RESEARCH_AZURE_POLL_INTERVAL_MS: '1',
        },
        payload: {
          query: 'Assess this',
          include_web: true,
          mode: 'full',
          report_depth: 'deep',
          source_profile: 'canada_first',
          sources: [],
        },
        onTerminalResponse,
        clientFactory: (config) => ({
          responses: {
            create: async (request, options) => {
              calls.push({ config, request, options });
              return { id: 'resp_1', status: 'queued' };
            },
            retrieve: async () => {
              return {
                id: 'resp_1',
                status: 'completed',
                output_text: '# Report\n\nCited findings.',
                usage: {
                  input_tokens: 500,
                  output_tokens: 100,
                  total_tokens: 600,
                  input_tokens_details: { cached_tokens: 200 },
                },
              };
            },
          },
        }),
      });

      expect(calls).toHaveLength(1);
      expect(calls[0].config).toMatchObject({
        model: 'gpt-5.4',
        engine: 'azure_responses_research',
        timeoutMs: 901000,
      });
      expect(calls[0].options.timeout).toBe(901000);
      expect(calls[0].request.background).toBe(true);
      expect(calls[0].request.store).toBe(true);
      expect(result.markdown).toContain('# Report');
      expect(result.usage).toMatchObject({
        input_tokens: 500,
        output_tokens: 100,
        input_token_details: { cache_read: 200 },
      });
      expect(onTerminalResponse).toHaveBeenCalledTimes(1);
    });

    it('cancels Azure background Deep Research when local polling is aborted', async () => {
      const abortController = new AbortController();
      const cancel = jest.fn().mockResolvedValue({ id: 'resp_1', status: 'cancelled' });
      const onTerminalResponse = jest.fn();

      await expect(
        callAzureDeepResearch({
          appConfig: {
            endpoints: {
              azureOpenAI: {
                groups: [
                  {
                    apiKey: '${AZURE_KEY}',
                    baseURL: '${AZURE_BASE_URL}',
                    serverless: true,
                  },
                ],
              },
            },
          },
          researchEnv: {
            AZURE_KEY: 'key',
            AZURE_BASE_URL: 'https://resource.openai.azure.com/openai/v1/',
            DEEP_RESEARCH_AZURE_MODEL: 'o3-deep-research',
            DEEP_RESEARCH_AZURE_POLL_INTERVAL_MS: '1',
          },
          payload: {
            query: 'Assess this',
            include_web: true,
            mode: 'full',
            report_depth: 'deep',
            source_profile: 'canada_first',
            sources: [],
          },
          signal: abortController.signal,
          onTerminalResponse,
          clientFactory: () => ({
            responses: {
              create: async () => {
                abortController.abort();
                return { id: 'resp_1', status: 'queued' };
              },
              retrieve: jest.fn(),
              cancel,
            },
          }),
        }),
      ).rejects.toThrow('Deep Research was cancelled.');

      expect(cancel).toHaveBeenCalledWith('resp_1');
      expect(onTerminalResponse).toHaveBeenCalledTimes(1);
      expect(onTerminalResponse).toHaveBeenCalledWith(
        expect.objectContaining({ response: { id: 'resp_1', status: 'cancelled' } }),
      );
    });

    it('cancels Azure background Deep Research when local polling times out', async () => {
      const cancel = jest.fn().mockResolvedValue({ id: 'resp_1', status: 'cancelled' });

      await expect(
        callAzureDeepResearch({
          appConfig: {
            endpoints: {
              azureOpenAI: {
                groups: [
                  {
                    apiKey: '${AZURE_KEY}',
                    baseURL: '${AZURE_BASE_URL}',
                    serverless: true,
                  },
                ],
              },
            },
          },
          researchEnv: {
            AZURE_KEY: 'key',
            AZURE_BASE_URL: 'https://resource.openai.azure.com/openai/v1/',
            DEEP_RESEARCH_AZURE_MODEL: 'o3-deep-research',
            DEEP_RESEARCH_REQUEST_TIMEOUT_MS: '-1',
          },
          payload: {
            query: 'Assess this',
            include_web: true,
            mode: 'full',
            report_depth: 'deep',
            source_profile: 'canada_first',
            sources: [],
          },
          clientFactory: () => ({
            responses: {
              create: async () => ({ id: 'resp_1', status: 'queued' }),
              retrieve: jest.fn(),
              cancel,
            },
          }),
        }),
      ).rejects.toThrow('Azure Deep Research timed out.');

      expect(cancel).toHaveBeenCalledWith('resp_1');
    });

    it('normalizes Azure responses into Nova report sources and evidence', () => {
      const result = normalizeAzureDeepResearchResponse({
        payload: {
          query: 'Assess this',
          mode: 'full',
          report_depth: 'deep',
          source_profile: 'canada_first',
          sources: [],
        },
        request: {
          model: 'o3-deep-research',
          background: true,
          tools: [{ type: 'web_search' }],
        },
        config: {
          model: 'o3-deep-research',
        },
        response: {
          id: 'resp_1',
          status: 'completed',
          usage: {
            input_tokens: 1000,
            output_tokens: 300,
            total_tokens: 1300,
            input_tokens_details: { cached_tokens: 400 },
            output_tokens_details: { reasoning_tokens: 200 },
          },
          output: [
            {
              id: 'ws_1',
              type: 'web_search_call',
              status: 'completed',
              action: { type: 'search', query: 'Assess this', sources: [{ url: 'x' }] },
            },
            {
              type: 'message',
              content: [
                {
                  type: 'output_text',
                  text: 'Finding from Canada.ca',
                  annotations: [
                    {
                      type: 'url_citation',
                      url: 'https://www.canada.ca/example',
                      title: 'Canada source',
                      start_index: 0,
                      end_index: 7,
                    },
                  ],
                },
              ],
            },
          ],
        },
      });

      expect(result.markdown).toBe('Finding from Canada.ca');
      expect(result.usage).toEqual({
        input_tokens: 1000,
        output_tokens: 300,
        total_tokens: 1300,
        input_token_details: { cache_read: 400 },
        output_token_details: { reasoning: 200 },
      });
      expect(result.sources).toEqual([
        expect.objectContaining({
          type: 'web',
          title: 'Canada source',
          url: 'https://www.canada.ca/example',
          sourceBadge: 'official_gc',
          sourceDomain: 'canada.ca',
        }),
      ]);
      expect(result.evidence[0]).toMatchObject({
        source_id: result.sources[0].id,
        relevance: 'cited_by_azure_responses_research',
      });
      expect(result.metrics.engine).toBe('azure_responses_research');
      expect(result.metrics.azure.toolCalls).toEqual([
        expect.objectContaining({
          type: 'web_search_call',
          query: 'Assess this',
          sourceCount: 1,
        }),
      ]);
    });

    it('extracts Azure citations from Markdown links when URL annotations are absent', () => {
      const result = normalizeAzureDeepResearchResponse({
        payload: {
          query: 'Assess TBS',
          mode: 'full',
          report_depth: 'deep',
          source_profile: 'canada_first',
          sources: [],
        },
        request: {
          model: 'gpt-5.4',
          tools: [{ type: 'web_search' }],
        },
        config: {
          model: 'gpt-5.4',
          engine: 'azure_responses_research',
        },
        response: {
          id: 'resp_1',
          status: 'completed',
          output: [
            {
              type: 'message',
              content: [
                {
                  type: 'output_text',
                  text: [
                    'Finding ([Canada.ca mandate](https://www.canada.ca/en/treasury-board-secretariat/corporate/mandate.html)).',
                    'More context: https://www.canada.ca/en/treasury-board-secretariat.html',
                  ].join('\n'),
                },
              ],
            },
          ],
        },
      });

      expect(result.sources.map((source) => source.url)).toEqual([
        'https://www.canada.ca/en/treasury-board-secretariat/corporate/mandate.html',
        'https://www.canada.ca/en/treasury-board-secretariat.html',
      ]);
      expect(result.sources).toEqual([
        expect.objectContaining({
          title: 'Canada.ca mandate',
          sourceBadge: 'official_gc',
        }),
        expect.objectContaining({
          sourceDomain: 'canada.ca',
        }),
      ]);
      expect(result.evidence).toHaveLength(2);
    });
  });

  describe('search quality helpers', () => {
    it('plans more search queries for deep reports', () => {
      expect(buildDeepResearchSearchQueries(' Canadian AI safety ', 'deep', {}, 'broad')).toEqual([
        'Canadian AI safety',
        'Canadian AI safety official source',
        'Canadian AI safety credible analysis',
        'Canadian AI safety recent developments',
        'Canadian AI safety report analysis evidence',
        'Canadian AI safety risks limitations criticism',
        'Canadian AI safety expert analysis institutional context',
      ]);
    });

    it('uses Deep Research query limits instead of regular SearXNG limits', () => {
      expect(
        buildDeepResearchSearchQueries(
          'Canadian AI safety',
          'deep',
          {
            DEEP_RESEARCH_MAX_SEARCH_QUERIES: '4',
          },
          'broad',
        ),
      ).toEqual([
        'Canadian AI safety',
        'Canadian AI safety official source',
        'Canadian AI safety credible analysis',
        'Canadian AI safety recent developments',
      ]);
    });

    it('keeps brief reports to one search query', () => {
      expect(buildDeepResearchSearchQueries('Canadian AI safety', 'brief', {}, 'broad')).toEqual([
        'Canadian AI safety',
      ]);
    });

    it('adds Canada-first source discovery queries by default', () => {
      expect(buildDeepResearchSearchQueries('AI procurement', 'standard')).toEqual([
        'AI procurement',
        'AI procurement site:canada.ca OR site:gc.ca',
        'AI procurement Government of Canada official',
        'AI procurement Canadian public sector',
        'AI procurement official source',
        'AI procurement credible analysis',
        'AI procurement recent developments',
      ]);
    });

    it('deduplicates search URLs and prioritizes official sources', () => {
      expect(
        dedupeAndRankSearchSources([
          {
            id: 'web:0:https://news.example/article',
            type: 'web',
            title: 'News',
            url: 'https://news.example/article',
          },
          {
            id: 'web:1:https://www.canada.ca/page',
            type: 'web',
            title: 'Canada',
            url: 'https://www.canada.ca/page',
          },
          {
            id: 'web:2:https://news.example/article#section',
            type: 'web',
            title: 'Duplicate',
            url: 'https://news.example/article#section',
          },
        ]),
      ).toEqual([
        expect.objectContaining({
          title: 'Canada',
          sourceBadge: 'official_gc',
          metadata: expect.objectContaining({
            officialSource: true,
            sourceBadge: 'official_gc',
            sourceDomain: 'canada.ca',
          }),
        }),
        expect.objectContaining({
          title: 'News',
          metadata: expect.objectContaining({ officialSource: false }),
        }),
      ]);
    });

    it('classifies source badges for Canadian public-sector and external domains', () => {
      expect(classifySourceBadge({ url: 'https://www.canada.ca/en/service.html' })).toEqual({
        badge: 'official_gc',
        host: 'canada.ca',
      });
      expect(classifySourceBadge({ url: 'https://www.ontario.ca/page/service' })).toEqual({
        badge: 'canadian_public_sector',
        host: 'ontario.ca',
      });
      expect(classifySourceBadge({ url: 'https://example.org/report' })).toEqual({
        badge: 'external',
        host: 'example.org',
      });
    });

    it('scores relevant official sources above unrelated sources', () => {
      const relevant = scoreSearchSourceRelevance(
        {
          id: 'web:0:https://www.canada.ca/ai-safety-institute',
          type: 'web',
          title: 'Canada launches Canadian Artificial Intelligence Safety Institute',
          url: 'https://www.canada.ca/en/news/canadian-artificial-intelligence-safety-institute.html',
          snippet: 'Government of Canada institute for safe and responsible AI development.',
        },
        'Canadian Artificial Intelligence Safety Institute',
      );
      const unrelated = scoreSearchSourceRelevance(
        {
          id: 'web:1:https://sports.example/hockey',
          type: 'web',
          title: 'Hockey scores and highlights',
          url: 'https://sports.example/hockey',
          snippet: 'Scores from last night.',
        },
        'Canadian Artificial Intelligence Safety Institute',
      );

      expect(relevant.score).toBeGreaterThan(0.7);
      expect(relevant.officialSource).toBe(true);
      expect(relevant.matchedTerms).toEqual(
        expect.arrayContaining(['canadian', 'artificial', 'intelligence', 'safety', 'institute']),
      );
      expect(unrelated.score).toBeLessThan(0.18);
    });

    it('filters irrelevant search hits before worker handoff', () => {
      const filtered = filterRelevantSearchSources(
        [
          {
            id: 'web:0:https://www.canada.ca/ai-safety-institute',
            type: 'web',
            title: 'Canada launches Canadian Artificial Intelligence Safety Institute',
            url: 'https://www.canada.ca/en/news/canadian-artificial-intelligence-safety-institute.html',
            snippet: 'Government of Canada institute for safe and responsible AI development.',
          },
          {
            id: 'web:1:https://ised-isde.canada.ca/aisi',
            type: 'web',
            title: 'Canadian Artificial Intelligence Safety Institute',
            url: 'https://ised-isde.canada.ca/site/ised/en/canadian-artificial-intelligence-safety-institute',
            snippet: 'CAISI studies advanced AI system risks and AI safety.',
          },
          {
            id: 'web:2:https://recipes.example/soup',
            type: 'web',
            title: 'Soup recipes for winter',
            url: 'https://recipes.example/soup',
            snippet: 'A collection of dinner recipes.',
          },
        ],
        'Canadian Artificial Intelligence Safety Institute',
        {
          DEEP_RESEARCH_MIN_SOURCE_RELEVANCE: '0.18',
          DEEP_RESEARCH_MIN_SEARCH_RESULTS: '2',
          DEEP_RESEARCH_MAX_FINAL_SOURCES: '5',
        },
      );

      expect(filtered.map((source) => source.url)).toEqual([
        'https://www.canada.ca/en/news/canadian-artificial-intelligence-safety-institute.html',
        'https://ised-isde.canada.ca/site/ised/en/canadian-artificial-intelligence-safety-institute',
      ]);
      expect(filtered[0].metadata).toMatchObject({
        relevanceDecision: 'kept_relevance_score',
        officialSource: true,
      });
    });

    it('keeps a minimum candidate floor when search is sparse', () => {
      const filtered = filterRelevantSearchSources(
        [
          {
            id: 'web:0:https://example.test/one',
            type: 'web',
            title: 'General policy overview',
            url: 'https://example.test/one',
            snippet: 'A general overview.',
          },
          {
            id: 'web:1:https://example.test/two',
            type: 'web',
            title: 'Background note',
            url: 'https://example.test/two',
            snippet: 'A background note.',
          },
        ],
        'semiconductor export controls',
        {
          DEEP_RESEARCH_MIN_SOURCE_RELEVANCE: '0.95',
          DEEP_RESEARCH_MIN_SEARCH_RESULTS: '2',
          DEEP_RESEARCH_MAX_FINAL_SOURCES: '5',
        },
      );

      expect(filtered).toHaveLength(2);
      expect(filtered.every((source) => source.metadata.relevanceDecision)).toBe(true);
      expect(filtered.map((source) => source.metadata.relevanceDecision)).toEqual([
        'kept_minimum_result_floor',
        'kept_minimum_result_floor',
      ]);
    });

    it('caps Deep Research search results per query separately from regular web search', () => {
      const normalized = normalizeSearxngResults(
        {
          results: Array.from({ length: 12 }, (_, index) => ({
            title: `Result ${index}`,
            url: `https://example.test/${index}`,
          })),
        },
        {
          SEARXNG_MAX_RESULTS: '2',
          DEEP_RESEARCH_SEARCH_RESULTS_PER_QUERY: '10',
        },
      );

      expect(normalized).toHaveLength(10);
    });

    it('caps candidate sources before relevance filtering using Deep Research settings', () => {
      const sources = Array.from({ length: 8 }, (_, index) => ({
        id: `web:${index}:https://example.test/${index}`,
        type: 'web',
        title: `Result ${index}`,
        url: `https://example.test/${index}`,
      }));

      expect(
        dedupeAndRankSearchSources(sources, {
          SEARXNG_MAX_RESULTS: '2',
          DEEP_RESEARCH_MAX_CANDIDATE_SOURCES: '6',
        }),
      ).toHaveLength(6);
    });
  });

  describe('source content fetching', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('does not fetch URLs that resolve to private addresses', async () => {
      const lookupSpy = jest.spyOn(dns, 'lookup').mockResolvedValue([{ address: '127.0.0.1' }]);
      const getSpy = jest.spyOn(axios, 'get').mockResolvedValue({});
      const source = {
        id: 'web:0:https://private.example.test',
        type: 'web',
        title: 'Private',
        url: 'https://private.example.test',
      };

      await expect(fetchSourceContent(source, {})).resolves.toBe(source);
      expect(lookupSpy).toHaveBeenCalledWith('private.example.test', {
        all: true,
        verbatim: true,
      });
      expect(getSpy).not.toHaveBeenCalled();
    });

    it('blocks redirects to private addresses before following them', async () => {
      jest.spyOn(dns, 'lookup').mockResolvedValue([{ address: '93.184.216.34' }]);
      const getSpy = jest.spyOn(axios, 'get').mockResolvedValue({
        status: 302,
        headers: { location: 'http://127.0.0.1/admin' },
      });
      const source = {
        id: 'web:0:https://public.example.test/start',
        type: 'web',
        title: 'Public',
        url: 'https://public.example.test/start',
      };

      await expect(fetchSourceContent(source, {})).resolves.toBe(source);
      expect(getSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('selected source content resolution', () => {
    it('resolves content only for selected user files', async () => {
      const getFilesFn = jest.fn().mockResolvedValue([
        {
          file_id: 'file-1',
          filename: 'Policy.pdf',
          filepath: '/uploads/policy.pdf',
          type: 'application/pdf',
          text: ' Selected file content with   extra whitespace. ',
        },
      ]);
      const sources = [
        {
          id: 'file-1',
          type: 'file',
          title: 'Original title',
          file_id: 'file-1',
        },
        {
          id: 'web:0:https://example.test',
          type: 'web',
          title: 'Example',
          url: 'https://example.test',
        },
      ];

      const resolved = await resolveFileSourceContent({
        sources,
        userId: 'user-1',
        getFilesFn,
      });

      expect(getFilesFn).toHaveBeenCalledWith(
        {
          user: 'user-1',
          file_id: { $in: ['file-1'] },
        },
        undefined,
        {
          file_id: 1,
          filename: 1,
          filepath: 1,
          type: 1,
          text: 1,
          metadata: 1,
          detectedClassification: 1,
          chatClassification: 1,
          classificationAccess: 1,
        },
      );
      expect(resolved[0]).toMatchObject({
        id: 'file-1',
        title: 'Policy.pdf',
        content: 'Selected file content with extra whitespace.',
        metadata: {
          filepath: '/uploads/policy.pdf',
          mimeType: 'application/pdf',
        },
      });
      expect(resolved[1]).toBe(sources[1]);
    });

    it('hydrates local text-like files when stored text is absent', async () => {
      const getFilesFn = jest.fn().mockResolvedValue([
        {
          file_id: 'file-1',
          filename: 'Protected note.md',
          filepath: '/uploads/user-1/file-1__protected-note.md',
          type: 'text/markdown',
          source: 'local',
          metadata: {
            chatClassification: 'protected_b',
            classificationAccess: true,
          },
        },
      ]);
      const getLocalFileTextFn = jest.fn().mockResolvedValue('Hydrated local markdown text.');
      const sources = [
        {
          id: 'file-1',
          type: 'file',
          title: 'Original title',
          file_id: 'file-1',
        },
      ];

      const resolved = await resolveFileSourceContent({
        sources,
        userId: 'user-1',
        req: { user: { id: 'user-1' }, config: { paths: { uploads: '/tmp/uploads' } } },
        sourceRestriction: 'protected_b_only',
        getFilesFn,
        getLocalFileTextFn,
      });

      expect(getLocalFileTextFn).toHaveBeenCalledWith({
        req: { user: { id: 'user-1' }, config: { paths: { uploads: '/tmp/uploads' } } },
        file: expect.objectContaining({ file_id: 'file-1' }),
        limit: expect.any(Number),
      });
      expect(resolved[0]).toMatchObject({
        id: 'file-1',
        title: 'Protected note.md',
        content: 'Hydrated local markdown text.',
      });
    });

    it('rejects Protected B selected files outside Source Analysis', async () => {
      const getFilesFn = jest.fn().mockResolvedValue([
        {
          file_id: 'file-1',
          filename: 'Protected note.md',
          filepath: '/uploads/user-1/file-1__protected-note.md',
          type: 'text/markdown',
          metadata: {
            chatClassification: 'Protected B',
            detectedClassification: 'protected_b',
            classificationAccess: true,
          },
        },
      ]);
      const getLocalFileTextFn = jest.fn();
      const sources = [
        {
          id: 'file-1',
          type: 'file',
          title: 'Original title',
          file_id: 'file-1',
        },
      ];

      await expect(
        resolveFileSourceContent({
          sources,
          userId: 'user-1',
          req: { user: { id: 'user-1' }, config: { paths: { uploads: '/tmp/uploads' } } },
          sourceRestriction: 'unclassified_only',
          getFilesFn,
          getLocalFileTextFn,
        }),
      ).rejects.toMatchObject({
        message: 'Protected B files can only be used with Source Analysis.',
        statusCode: 403,
      });
      expect(getLocalFileTextFn).not.toHaveBeenCalled();
    });

    it('leaves unreturned selected files without content', async () => {
      const sources = [
        {
          id: 'file-1',
          type: 'file',
          title: 'Private.pdf',
          file_id: 'file-1',
        },
      ];

      const resolved = await resolveFileSourceContent({
        sources,
        userId: 'user-1',
        getFilesFn: jest.fn().mockResolvedValue([]),
      });

      expect(resolved[0]).toEqual(sources[0]);
    });

    it('queries only selected knowledge bases and attaches bounded answers', async () => {
      const queryKnowledgeBaseAnswersFn = jest.fn().mockResolvedValue([
        {
          kbId: 'kb-1',
          recordId: 'record-1',
          answer: ' KB answer with   evidence. ',
          sourceLinks: ['https://example.test/kb'],
          sources: ['KB source'],
        },
      ]);
      const req = {
        user: { id: 'user-1' },
        body: { dataClassification: 'unclassified' },
      };
      const billingContext = {
        context: 'deep_research_kb_prefetch',
        conversationId: 'conversation-1',
        messageId: 'message-1',
      };
      const sources = [
        {
          id: 'kb-1',
          type: 'knowledge_base',
          title: 'KB 1',
          knowledge_base_id: 'kb-1',
        },
        {
          id: 'file-1',
          type: 'file',
          title: 'File',
          file_id: 'file-1',
        },
      ];

      const resolved = await resolveKnowledgeBaseSourceContent({
        req,
        sources,
        query: 'What changed?',
        modelKey: 'gpt-5.4',
        billingContext,
        queryKnowledgeBaseAnswersFn,
      });

      expect(queryKnowledgeBaseAnswersFn).toHaveBeenCalledWith({
        req,
        query: 'What changed?',
        kbIds: ['kb-1'],
        messages: [],
        modelKey: 'gpt-5.4',
        sourceRestriction: undefined,
        billingContext,
      });
      expect(resolved[0]).toMatchObject({
        id: 'kb-1',
        title: 'kb-1',
        content: 'KB answer with evidence.',
        snippet: 'KB answer with evidence.',
        metadata: {
          recordId: 'record-1',
          sourceLinks: ['https://example.test/kb'],
          sources: ['KB source'],
        },
      });
      expect(resolved[1]).toBe(sources[1]);
    });

    it('admits only approved Protected B file and knowledge-base sources', async () => {
      const getFilesFn = jest.fn().mockResolvedValue([
        {
          file_id: 'file-1',
          filename: 'Protected file.pdf',
          filepath: '/uploads/protected.pdf',
          type: 'application/pdf',
          text: 'Protected B file text.',
          metadata: {
            detectedClassification: 'protected_b',
            chatClassification: 'protected_b',
            classificationAccess: true,
          },
        },
      ]);
      const getKnowledgeBasesFn = jest.fn().mockResolvedValue([
        {
          _id: { toString: () => '665f0f6de6b7b76f5c3a1111' },
          kbId: 'pb-kb',
          displayNameEn: 'Protected KB',
          dataClassification: 'protected_b',
        },
      ]);

      const resolved = await resolveProtectedBSourceAnalysisSources({
        userId: 'user-1',
        getFilesFn,
        getKnowledgeBasesFn,
        sources: [
          { id: 'file-1', type: 'file', file_id: 'file-1', title: 'File' },
          {
            id: 'pb-kb',
            type: 'knowledge_base',
            knowledge_base_id: 'pb-kb',
            title: 'KB',
          },
        ],
      });

      expect(resolved).toEqual([
        expect.objectContaining({
          id: 'file-1',
          title: 'Protected file.pdf',
          content: 'Protected B file text.',
          metadata: expect.objectContaining({
            detectedClassification: 'protected_b',
            chatClassification: 'protected_b',
            classificationAccess: true,
          }),
        }),
        expect.objectContaining({
          id: 'pb-kb',
          title: 'Protected KB',
          knowledge_base_id: 'pb-kb',
          metadata: expect.objectContaining({
            dataClassification: 'protected_b',
            recordId: '665f0f6de6b7b76f5c3a1111',
          }),
        }),
      ]);
      expect(getFilesFn).toHaveBeenCalledWith(
        { user: 'user-1', file_id: { $in: ['file-1'] } },
        undefined,
        expect.objectContaining({ metadata: 1, text: 1 }),
      );
      expect(getKnowledgeBasesFn).toHaveBeenCalledWith(
        expect.objectContaining({
          $and: expect.arrayContaining([
            { $or: [{ dataClassification: 'protected_b' }, { dataClassification: 'both' }] },
          ]),
        }),
        '_id kbId displayNameEn displayNameFr dataClassification',
      );
    });

    it('admits multi-classification knowledge bases for Protected B source analysis', async () => {
      const getKnowledgeBasesFn = jest.fn().mockResolvedValue([
        {
          _id: { toString: () => '665f0f6de6b7b76f5c3a2222' },
          kbId: 'kb-both',
          displayNameEn: 'Both KB',
          dataClassification: ['unclassified', 'protected_b'],
        },
      ]);

      const resolved = await resolveProtectedBSourceAnalysisSources({
        userId: 'user-1',
        getFilesFn: jest.fn().mockResolvedValue([]),
        getKnowledgeBasesFn,
        sources: [
          {
            id: 'kb-both',
            type: 'knowledge_base',
            knowledge_base_id: 'kb-both',
            title: 'KB',
          },
        ],
      });

      expect(resolved).toEqual([
        expect.objectContaining({
          id: 'kb-both',
          title: 'Both KB',
          knowledge_base_id: 'kb-both',
          metadata: expect.objectContaining({
            dataClassification: 'protected_b',
            recordId: '665f0f6de6b7b76f5c3a2222',
          }),
        }),
      ]);
      expect(getKnowledgeBasesFn).toHaveBeenCalledWith(
        expect.objectContaining({
          $and: expect.arrayContaining([
            { $or: [{ dataClassification: 'protected_b' }, { dataClassification: 'both' }] },
          ]),
        }),
        '_id kbId displayNameEn displayNameFr dataClassification',
      );
    });

    it('uses shared file model methods for default Protected B file verification', async () => {
      const db = require('~/models');
      const getFilesSpy = jest.spyOn(db, 'getFiles').mockResolvedValue([
        {
          file_id: 'file-1',
          filename: 'Protected file.md',
          filepath: '/uploads/protected.md',
          type: 'text/markdown',
          text: 'Protected B file text.',
          metadata: {
            chatClassification: 'protected_b',
            classificationAccess: true,
          },
        },
      ]);

      try {
        const resolved = await resolveProtectedBSourceAnalysisSources({
          userId: 'user-1',
          getKnowledgeBasesFn: jest.fn().mockResolvedValue([]),
          sources: [{ id: 'file-1', type: 'file', file_id: 'file-1', title: 'File' }],
        });

        expect(resolved[0]).toMatchObject({
          id: 'file-1',
          title: 'Protected file.md',
          content: 'Protected B file text.',
        });
        expect(getFilesSpy).toHaveBeenCalledWith(
          { user: 'user-1', file_id: { $in: ['file-1'] } },
          undefined,
          expect.objectContaining({ metadata: 1, text: 1 }),
        );
      } finally {
        getFilesSpy.mockRestore();
      }
    });

    it('rejects unapproved Protected B file sources', async () => {
      await expect(
        resolveProtectedBSourceAnalysisSources({
          userId: 'user-1',
          getFilesFn: jest.fn().mockResolvedValue([
            {
              file_id: 'file-1',
              metadata: {
                detectedClassification: 'protected_b',
                chatClassification: 'protected_b',
                classificationAccess: false,
              },
            },
          ]),
          getKnowledgeBasesFn: jest.fn().mockResolvedValue([]),
          sources: [{ id: 'file-1', type: 'file', file_id: 'file-1' }],
        }),
      ).rejects.toThrow('approved Protected B files');
    });

    it('rejects files above Protected B even when chat classification is Protected B', async () => {
      await expect(
        resolveProtectedBSourceAnalysisSources({
          userId: 'user-1',
          getFilesFn: jest.fn().mockResolvedValue([
            {
              file_id: 'file-1',
              metadata: {
                detectedClassification: 'secret',
                chatClassification: 'protected_b',
                classificationAccess: true,
              },
            },
          ]),
          getKnowledgeBasesFn: jest.fn().mockResolvedValue([]),
          sources: [{ id: 'file-1', type: 'file', file_id: 'file-1' }],
        }),
      ).rejects.toThrow('approved Protected B files');
    });

    it('passes Protected B-only restriction into knowledge-base answer lookup', async () => {
      const queryKnowledgeBaseAnswersFn = jest.fn().mockResolvedValue([
        {
          kbId: 'pb-kb',
          recordId: '665f0f6de6b7b76f5c3a1111',
          answer: 'Protected B knowledge-base content.',
        },
      ]);
      const req = {
        user: { id: 'user-1' },
        body: { dataClassification: 'protected_b' },
      };

      await resolveKnowledgeBaseSourceContent({
        req,
        sources: [
          {
            id: 'pb-kb',
            type: 'knowledge_base',
            title: 'KB 1',
            knowledge_base_id: 'pb-kb',
          },
        ],
        query: 'Summarize',
        modelKey: 'gpt-5.4',
        sourceRestriction: 'protected_b_only',
        queryKnowledgeBaseAnswersFn,
      });

      expect(queryKnowledgeBaseAnswersFn).toHaveBeenCalledWith({
        req,
        query: 'Summarize',
        kbIds: ['pb-kb'],
        messages: [],
        modelKey: 'gpt-5.4',
        sourceRestriction: 'protected_b_only',
      });
    });

    it('requires content for every authorized Protected B knowledge base', async () => {
      const queryKnowledgeBaseAnswersFn = jest.fn().mockResolvedValue([
        {
          kbId: 'pb-kb-1',
          recordId: '665f0f6de6b7b76f5c3a1111',
          answer: 'First approved source.',
        },
      ]);

      await expect(
        resolveKnowledgeBaseSourceContent({
          req: {
            user: { id: 'user-1' },
            body: { dataClassification: 'protected_b' },
          },
          sources: [
            {
              id: 'pb-kb-1',
              type: 'knowledge_base',
              title: 'KB 1',
              knowledge_base_id: 'pb-kb-1',
            },
            {
              id: 'pb-kb-2',
              type: 'knowledge_base',
              title: 'KB 2',
              knowledge_base_id: 'pb-kb-2',
            },
          ],
          query: 'Summarize',
          modelKey: 'gpt-5.1',
          sourceRestriction: 'protected_b_only',
          queryKnowledgeBaseAnswersFn,
        }),
      ).rejects.toMatchObject({
        message: 'Protected B knowledge-base content is currently unavailable.',
        statusCode: 503,
        code: 'protected_b_knowledge_base_unavailable',
      });
    });

    it('propagates Protected B knowledge-base failures before a run can be queued', async () => {
      const ragError = Object.assign(
        new Error('Protected B knowledge-base content is currently unavailable.'),
        {
          statusCode: 503,
          code: 'protected_b_knowledge_base_unavailable',
        },
      );
      const queryKnowledgeBaseAnswersFn = jest.fn().mockRejectedValue(ragError);

      await expect(
        resolveKnowledgeBaseSourceContent({
          req: {
            user: { id: 'user-1' },
            body: { classification: 'protected_b' },
          },
          sources: [
            {
              id: 'pb-kb',
              type: 'knowledge_base',
              title: 'KB',
              knowledge_base_id: 'pb-kb',
            },
          ],
          query: 'Summarize',
          modelKey: 'gpt-5.1',
          sourceRestriction: 'protected_b_only',
          queryKnowledgeBaseAnswersFn,
        }),
      ).rejects.toBe(ragError);
    });

    it('keeps selected Protected B knowledge-base record IDs for answer lookup', async () => {
      const selectedRecordId = '665f0f6de6b7b76f5c3a1111';
      const siblingRecordId = '665f0f6de6b7b76f5c3a2222';
      const getKnowledgeBasesFn = jest.fn().mockResolvedValue([
        {
          _id: { toString: () => selectedRecordId },
          kbId: 'shared-pb-kb',
          displayNameEn: 'Selected Protected KB',
          dataClassification: 'protected_b',
        },
        {
          _id: { toString: () => siblingRecordId },
          kbId: 'shared-pb-kb',
          displayNameEn: 'Sibling Protected KB',
          dataClassification: 'protected_b',
        },
      ]);
      const queryKnowledgeBaseAnswersFn = jest.fn().mockResolvedValue([
        {
          kbId: 'shared-pb-kb',
          recordId: selectedRecordId,
          answer: 'Selected record answer.',
        },
      ]);
      const req = {
        user: { id: 'user-1' },
        body: { dataClassification: 'protected_b' },
      };

      const selectedSources = await resolveProtectedBSourceAnalysisSources({
        userId: 'user-1',
        getFilesFn: jest.fn().mockResolvedValue([]),
        getKnowledgeBasesFn,
        sources: [
          {
            id: selectedRecordId,
            type: 'knowledge_base',
            knowledge_base_id: selectedRecordId,
            title: 'Selected PB KB',
          },
        ],
      });
      const resolved = await resolveKnowledgeBaseSourceContent({
        req,
        sources: selectedSources,
        query: 'Summarize',
        modelKey: 'gpt-5.4',
        sourceRestriction: 'protected_b_only',
        queryKnowledgeBaseAnswersFn,
      });

      expect(selectedSources[0]).toMatchObject({
        title: 'Selected Protected KB',
        knowledge_base_id: selectedRecordId,
        metadata: expect.objectContaining({
          recordId: selectedRecordId,
          kbId: 'shared-pb-kb',
          dataClassification: 'protected_b',
        }),
      });
      expect(queryKnowledgeBaseAnswersFn).toHaveBeenCalledWith({
        req,
        query: 'Summarize',
        kbIds: [selectedRecordId],
        messages: [],
        modelKey: 'gpt-5.4',
        sourceRestriction: 'protected_b_only',
      });
      expect(resolved[0]).toMatchObject({
        content: 'Selected record answer.',
        metadata: expect.objectContaining({
          recordId: selectedRecordId,
        }),
      });
    });
  });

  describe('activity summaries', () => {
    it('summarizes source extraction status for transparent tool calls', () => {
      expect(
        summarizeActivitySources([
          {
            id: 'web:0:https://example.test',
            type: 'web',
            title: 'Example',
            url: 'https://example.test',
            content: 'Fetched content',
          },
          {
            id: 'file-1',
            type: 'file',
            title: 'File',
            file_id: 'file-1',
          },
        ]),
      ).toEqual([
        {
          id: 'web:0:https://example.test',
          type: 'web',
          title: 'Example',
          url: 'https://example.test',
          fileId: undefined,
          knowledgeBaseId: undefined,
          hasContent: true,
          contentChars: 15,
        },
        {
          id: 'file-1',
          type: 'file',
          title: 'File',
          url: undefined,
          fileId: 'file-1',
          knowledgeBaseId: undefined,
          hasContent: false,
          contentChars: 0,
        },
      ]);
    });

    it('summarizes evidence decisions with source titles', () => {
      expect(
        summarizeActivityEvidence(
          [
            {
              source_id: 'web:0:https://example.test',
              claim: 'Claim',
              claim_support: 'supported',
              quote: 'Quote',
              confidence: 0.9,
              relevance: 0.8,
            },
          ],
          [
            {
              id: 'web:0:https://example.test',
              type: 'web',
              title: 'Example',
              url: 'https://example.test',
            },
          ],
        ),
      ).toEqual([
        {
          sourceId: 'web:0:https://example.test',
          sourceTitle: 'Example',
          claim: 'Claim',
          support: 'supported',
          quote: 'Quote',
          confidence: 0.9,
          relevance: 0.8,
        },
      ]);
    });
  });

  describe('buildResearchMarkdown', () => {
    it('does not append a duplicate evidence table when the worker report already has one', () => {
      const markdown = buildResearchMarkdown({
        markdown:
          '# Report\n\n## Evidence\n\n| Source | Support | Evidence |\n|---|---|---|\n| web | context | quote |',
        evidence: [{ title: 'web', quote: 'quote', confidence: 0.6 }],
      });

      expect(markdown.match(/## Evidence/g)).toHaveLength(1);
    });

    it('links numeric citations and renders evidence without a confidence column', () => {
      const markdown = buildResearchMarkdown({
        markdown: 'Summary from source [1].',
        sources: [
          {
            id: 'web:0:https://example.test',
            type: 'web',
            title: 'Example',
            url: 'https://example.test',
          },
        ],
        evidence: [
          {
            source_id: 'web:0:https://example.test',
            quote: 'Evidence quote',
            confidence: 0.6,
          },
        ],
      });

      expect(markdown).toContain('[[1]](https://example.test)');
      expect(markdown).toContain('| Source | Evidence |');
      expect(markdown).not.toContain('Confidence');
      expect(markdown).toContain('[1] [Example](https://example.test)');
    });
  });
});
