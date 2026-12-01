const axios = require('axios');
const { logger } = require('@librechat/data-schemas');
const { tool } = require('@librechat/agents/langchain/tools');
const { generateShortLivedToken } = require('@librechat/api');
const { Tools, EToolResources } = require('librechat-data-provider');
const { filterFilesByAgentAccess } = require('~/server/services/Files/permissions');
const {
  createRagMeteringRequest,
  recordRagServiceUsage,
} = require('~/server/services/ServiceUsageService');
const { getFiles } = require('~/models');
const {
  isCbaAgent,
  loadCbaPayIndex,
  prefilterCbaFiles,
  resolveCbaPayLookup,
  scoreLexicalMatch,
  normalizeUrl,
} = require('./cbaSearch');

const deriveSourceLabel = ({ file, docInfo }) => {
  const metadata = docInfo?.metadata ?? {};
  const citationTitle =
    file?.citationTitle || metadata.citation_title || metadata.citationTitle || undefined;
  if (typeof citationTitle === 'string' && citationTitle.trim() !== '') {
    return citationTitle.trim();
  }

  const citationUrl =
    file?.citationUrl || metadata.canonical_url || metadata.canonicalUrl || undefined;
  if (typeof citationUrl === 'string' && citationUrl.trim() !== '') {
    try {
      const parsed = new URL(citationUrl);
      return `${parsed.hostname}${parsed.pathname}`.replace(/\/$/, '');
    } catch (_error) {
      return citationUrl.trim();
    }
  }

  const rawSourcePath = metadata.source;
  if (typeof rawSourcePath === 'string' && rawSourcePath.trim() !== '') {
    return rawSourcePath.split('/').pop();
  }

  return file?.filename || 'Source';
};

/**
 * Normalize query text so repeat detection is resilient to spacing/case differences.
 * This keeps guard logic stable across minor model rephrasings.
 *
 * @param {string} query
 * @returns {string}
 */
const normalizeSearchQuery = (query = '') => query.toLowerCase().replace(/\s+/g, ' ').trim();

const FILE_SEARCH_EFFICIENCY_RULE =
  'Call this tool once with a focused query, then synthesize a final answer from the returned excerpts. Only call it again if the first result set is clearly insufficient. Do not search page-by-page.';

/**
 * @param {string} envName
 * @param {number} fallback
 * @returns {number}
 */
function parsePositiveIntEnv(envName, fallback) {
  const raw = process.env[envName];
  if (raw === undefined || raw === '') {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return fallback;
  }
  return Math.floor(parsed);
}

/**
 * @returns {{
 *   maxSearchCallsPerRun: number;
 *   maxRepeatQueryCalls: number;
 *   maxResultsPerSource: number;
 *   multiK: number;
 *   singleFileMaxResults: number;
 *   singleFileMaxPerSource: number;
 *   multiFileMaxResults: number;
 *   cbaMaxResults: number;
 *   ragUnavailableCooldownMs: number;
 * }}
 */
function getFileSearchConfig() {
  return {
    maxSearchCallsPerRun: parsePositiveIntEnv('FILE_SEARCH_MAX_CALLS_PER_RUN', 6),
    maxRepeatQueryCalls: parsePositiveIntEnv('FILE_SEARCH_MAX_REPEAT_QUERY_CALLS', 2),
    maxResultsPerSource: parsePositiveIntEnv('FILE_SEARCH_MAX_RESULTS_PER_SOURCE', 2),
    multiK: parsePositiveIntEnv('FILE_SEARCH_MULTI_K', 40),
    singleFileMaxResults: parsePositiveIntEnv('FILE_SEARCH_SINGLE_FILE_MAX_RESULTS', 12),
    singleFileMaxPerSource: parsePositiveIntEnv('FILE_SEARCH_SINGLE_FILE_MAX_PER_SOURCE', 8),
    multiFileMaxResults: parsePositiveIntEnv('FILE_SEARCH_MAX_RESULTS', 10),
    cbaMaxResults: parsePositiveIntEnv('FILE_SEARCH_CBA_MAX_RESULTS', 12),
    ragUnavailableCooldownMs: Math.max(
      1000,
      parsePositiveIntEnv('FILE_SEARCH_RAG_UNAVAILABLE_COOLDOWN_MS', 30_000),
    ),
  };
}

/**
 * @param {number} activeFileCount
 * @param {ReturnType<typeof getFileSearchConfig>} config
 * @param {boolean} cbaMode
 * @returns {{ maxResults: number; maxResultsPerSource: number; queryMultipleK: number }}
 */
function resolveFileSearchResultLimits(activeFileCount, config, cbaMode) {
  if (activeFileCount === 1) {
    const maxResults = cbaMode ? config.cbaMaxResults : config.singleFileMaxResults;
    return {
      maxResults,
      maxResultsPerSource: config.singleFileMaxPerSource,
      queryMultipleK: Math.max(config.multiK, maxResults),
    };
  }

  return {
    maxResults: cbaMode ? config.cbaMaxResults : config.multiFileMaxResults,
    maxResultsPerSource: config.maxResultsPerSource,
    queryMultipleK: config.multiK,
  };
}

/**
 * @param {string} filename
 * @param {boolean} attachedInRequest
 * @returns {string[]}
 */
function buildSingleFileSearchGuidance(filename, attachedInRequest) {
  return [
    `- Note: One document is indexed for ${Tools.file_search}: ${filename}${attachedInRequest ? ' (just attached by user)' : ''}.`,
    '- Use one broad, specific query per user question; do not search page-by-page or section-by-section.',
    '- Each search returns multiple excerpts from across the document; synthesize from those before searching again.',
    ...(attachedInRequest
      ? [
          '- The document was just attached: prefer one search, then answer or ask one focused follow-up.',
        ]
      : []),
  ];
}

/**
 * Rank and de-duplicate file-search results while keeping source diversity.
 * This avoids returning near-identical chunks that encourage tool-call loops.
 *
 * @param {Object} options
 * @param {Array<{ file_id: string; content: string; distance: number; page: number | null }>} options.results
 * @param {number} options.maxResults
 * @param {number} options.maxResultsPerSource
 * @param {(a: any, b: any) => number} [options.sortComparator]
 * @returns {Array<{ file_id: string; content: string; distance: number; page: number | null }>}
 */
const selectDiverseResults = ({ results, maxResults, maxResultsPerSource, sortComparator }) => {
  const perSourceCount = new Map();
  const seenSnippetKeys = new Set();

  return [...results]
    .sort(sortComparator || ((a, b) => a.distance - b.distance))
    .filter((result) => {
      const snippetKey = `${result.file_id}:${result.page ?? 'na'}:${result.content.slice(0, 240)}`;
      if (seenSnippetKeys.has(snippetKey)) {
        return false;
      }

      const sourceCount = perSourceCount.get(result.file_id) ?? 0;
      if (sourceCount >= maxResultsPerSource) {
        return false;
      }

      seenSnippetKeys.add(snippetKey);
      perSourceCount.set(result.file_id, sourceCount + 1);
      return true;
    })
    .slice(0, maxResults);
};

function summarizeSources(files, maxSources = 20) {
  const sourceMap = new Map();
  for (const file of files) {
    const sourceKey = file.citationTitle || file.citationUrl || file.filename;
    const existing = sourceMap.get(sourceKey) || { count: 0 };
    sourceMap.set(sourceKey, { count: existing.count + 1 });
  }

  return [...sourceMap.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .slice(0, maxSources)
    .map(([source, stats]) => ({ source, count: stats.count }));
}

function buildPayLookupResult({ payLookup, fileCitations }) {
  const sourceLabel =
    payLookup.pageTitle || payLookup.sourceFile?.filename || 'Collective agreement';
  const sourceFileId = payLookup.sourceFile?.file_id;
  const citationUrl = payLookup.sourceFile?.citationUrl || payLookup.sourceUrl;
  const citationTitle = payLookup.sourceFile?.citationTitle || payLookup.pageTitle;
  const language = payLookup.sourceFile?.language;

  const lines = [`Source: ${sourceLabel}`];
  if (fileCitations && sourceFileId) {
    lines.push('Anchor: \\ue202turn0file0');
  }
  lines.push('Relevance: 1.0000');
  lines.push(`Content: ${payLookup.contentSnippet || payLookup.message}`);
  const formattedString = lines.join('\n');

  if (!sourceFileId) {
    return [formattedString, undefined];
  }

  const sources = [
    {
      type: 'file',
      fileId: sourceFileId,
      content: payLookup.contentSnippet || payLookup.message,
      fileName: sourceLabel,
      relevance: 1.0,
      pages: [],
      pageRelevance: {},
      citationUrl,
      citationTitle,
      language,
    },
  ];

  return [formattedString, { [Tools.file_search]: { sources, fileCitations } }];
}

function isRagServiceUnavailableError(error) {
  const code = error?.code || error?.cause?.code;
  const status = Number(error?.response?.status);
  const message = String(error?.message || '');

  if ([502, 503, 504].includes(status)) {
    return true;
  }

  if (['ECONNREFUSED', 'ECONNRESET', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT'].includes(code)) {
    return true;
  }

  return /(ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ETIMEDOUT)/i.test(message);
}

function buildRagUnavailableMessage(unavailableUntil) {
  if (!Number.isFinite(unavailableUntil) || unavailableUntil <= Date.now()) {
    return (
      'File search is temporarily unavailable because the retrieval service is unreachable. ' +
      'Please try again shortly.'
    );
  }

  const secondsRemaining = Math.max(1, Math.ceil((unavailableUntil - Date.now()) / 1000));
  return (
    `File search is temporarily unavailable because the retrieval service is unreachable. ` +
    `Please retry in about ${secondsRemaining}s.`
  );
}

const fileSearchJsonSchema = {
  type: 'object',
  properties: {
    query: {
      type: 'string',
      description:
        "A natural language query to search for relevant information in the files. Be specific and use keywords related to the information you're looking for. The query will be used for semantic similarity matching against the file contents.",
    },
  },
  required: ['query'],
};

/**
 *
 * @param {Object} options
 * @param {ServerRequest} options.req
 * @param {Agent['tool_resources']} options.tool_resources
 * @param {string} [options.agentId] - The agent ID for file access control
 * @returns {Promise<{
 *   files: Array<{ file_id: string; filename: string; fromAgent: boolean }>,
 *   toolContext: string
 * }>}
 */
const primeFiles = async (options) => {
  const { tool_resources, req, agentId } = options;
  const file_ids = tool_resources?.[EToolResources.file_search]?.file_ids ?? [];
  const agentResourceIds = new Set(file_ids);
  const resourceFiles = tool_resources?.[EToolResources.file_search]?.files ?? [];

  // Get all files first
  const allFiles = (await getFiles({ file_id: { $in: file_ids } }, null, { text: 0 })) ?? [];

  // Filter by access if user and agent are provided
  let dbFiles;
  if (req?.user?.id && agentId) {
    dbFiles = await filterFilesByAgentAccess({
      files: allFiles,
      userId: req.user.id,
      role: req.user.role,
      agentId,
    });
  } else {
    dbFiles = allFiles;
  }

  dbFiles = dbFiles.concat(resourceFiles);

  let toolContext = `- Note: Semantic search is available through the ${Tools.file_search} tool but no files are currently loaded. Request the user to upload documents to search through.`;

  const files = [];
  for (const file of dbFiles) {
    if (!file) {
      continue;
    }
    files.push({
      file_id: file.file_id,
      filename: file.filename,
      fromAgent: agentResourceIds.has(file.file_id),
      citationUrl: file.metadata?.canonicalUrl,
      citationTitle: file.metadata?.citationTitle,
      language: file.metadata?.language,
      attachedInRequest: !agentResourceIds.has(file.file_id),
    });
  }

  if (files.length > 0) {
    const shouldSummarize = isCbaAgent(agentId) && files.length > 120;
    if (shouldSummarize) {
      const sourceSummaries = summarizeSources(files);
      toolContext = [
        `- Note: Use the ${Tools.file_search} tool to query a large collective agreements corpus (${files.length} chunks).`,
        '- Include a bargaining unit code or classification in your query when possible (e.g., IT-05, PA, EC, article number).',
        '- Prioritize direct evidence from a small number of the most relevant agreement pages.',
        '- Indexed agreement sources:',
        ...sourceSummaries.map((source) => `\t- ${source.source} (${source.count} chunks)`),
      ].join('\n');
    } else if (files.length === 1) {
      const [singleFile] = files;
      toolContext = buildSingleFileSearchGuidance(
        singleFile.filename,
        singleFile.attachedInRequest,
      ).join('\n');
    } else {
      toolContext = [
        `- Note: Use the ${Tools.file_search} tool to find relevant information within:`,
        FILE_SEARCH_EFFICIENCY_RULE,
        ...files.map(
          (file) =>
            `\t- ${file.filename}${file.attachedInRequest ? ' (just attached by user)' : ''}`,
        ),
      ].join('\n');
    }
  }

  return { files, toolContext };
};

/**
 *
 * @param {Object} options
 * @param {string} options.userId
 * @param {ServerRequest} [options.req]
 * @param {Array<{ file_id: string; filename: string; fromAgent?: boolean }>} options.files
 * @param {string} [options.entity_id]
 * @param {string} [options.agentId]
 * @param {boolean} [options.fileCitations=false] - Whether to include citation instructions
 * @returns
 */
const createFileSearchTool = async ({
  userId,
  req,
  files,
  entity_id,
  agentId,
  fileCitations = false,
}) => {
  const meteringReq = req ?? { user: { id: userId }, body: {} };
  const fileSearchConfig = getFileSearchConfig();
  const { maxSearchCallsPerRun, maxRepeatQueryCalls, ragUnavailableCooldownMs } = fileSearchConfig;
  const queryCallCount = new Map();
  let invocationCount = 0;
  let ragUnavailableUntil = 0;
  /** @type {[string, { [Tools.file_search]: { sources: Array<Object>; fileCitations: boolean } }] | null} */
  let lastSuccessfulResult = null;

  return tool(
    async ({ query }) => {
      invocationCount += 1;
      const normalizedQuery = normalizeSearchQuery(query);
      const repeatedQueryCount = (queryCallCount.get(normalizedQuery) ?? 0) + 1;
      queryCallCount.set(normalizedQuery, repeatedQueryCount);

      // Guard against runaway tool loops within a single assistant turn.
      if (invocationCount > maxSearchCallsPerRun || repeatedQueryCount > maxRepeatQueryCalls) {
        const loopGuardMessage =
          'Search limit reached for this response. Do not call file_search again for this question. Use the latest retrieved excerpts and provide a final answer now. If evidence is insufficient, clearly say so and ask one focused follow-up question.';
        if (lastSuccessfulResult) {
          return [
            `${loopGuardMessage}\n\nLatest retrieved results:\n${lastSuccessfulResult[0]}`,
            lastSuccessfulResult[1],
          ];
        }
        return [loopGuardMessage, undefined];
      }

      if (files.length === 0) {
        return ['No files to search. Instruct the user to add files for the search.', undefined];
      }
      const jwtToken = generateShortLivedToken(userId);
      if (!jwtToken) {
        return ['There was an error authenticating the file search request.', undefined];
      }

      // De-duplicate files by ID so query batching and source ranking stay stable.
      const uniqueFiles = [...new Map(files.map((file) => [file.file_id, file])).values()];
      const cbaMode = isCbaAgent(agentId);
      const payIndex = cbaMode ? loadCbaPayIndex() : null;
      let filteredQuerySignals = null;
      let candidateUrlSet = null;
      let activeFiles = uniqueFiles;

      if (cbaMode && payIndex) {
        const filtered = prefilterCbaFiles({
          files: uniqueFiles,
          query,
          payIndex,
        });
        filteredQuerySignals = filtered.signals;
        if (filtered.didFilter) {
          activeFiles = filtered.files;
          candidateUrlSet = new Set(filtered.candidateUrls.map((url) => normalizeUrl(url)));
        }

        const payLookup = resolveCbaPayLookup({
          query,
          files: activeFiles,
          payIndex,
        });
        if (payLookup?.type === 'not_found') {
          return [payLookup.message, undefined];
        }
        if (
          payLookup?.type === 'exact' ||
          payLookup?.type === 'range' ||
          payLookup?.type === 'clarify'
        ) {
          const payLookupResult = buildPayLookupResult({
            payLookup,
            fileCitations,
          });
          if (payLookupResult[1]) {
            lastSuccessfulResult = payLookupResult;
          }
          return payLookupResult;
        }
      }

      if (activeFiles.length === 0) {
        activeFiles = uniqueFiles;
      }

      if (Date.now() < ragUnavailableUntil) {
        return [buildRagUnavailableMessage(ragUnavailableUntil), undefined];
      }

      const fileMap = new Map(activeFiles.map((file) => [file.file_id, file]));
      const authHeaders = {
        Authorization: `Bearer ${jwtToken}`,
        'Content-Type': 'application/json',
      };
      const resultLimits = resolveFileSearchResultLimits(
        activeFiles.length,
        fileSearchConfig,
        cbaMode,
      );
      const { maxResults, maxResultsPerSource } = resultLimits;

      const maxFileIdsPerBatch = Math.max(
        1,
        Number(process.env.FILE_SEARCH_MAX_BATCH_FILES) || 250,
      );
      const queryMultipleK = Math.max(10, resultLimits.queryMultipleK);
      const querySingleK = Math.max(4, Number(process.env.FILE_SEARCH_SINGLE_K) || 5);
      const defaultFallbackMaxFiles = Math.max(
        1,
        Number(process.env.FILE_SEARCH_FALLBACK_MAX_FILES) || 40,
      );
      const filteredFileSet = activeFiles.length < uniqueFiles.length;
      const effectiveQueryMultipleK = filteredFileSet
        ? Math.max(queryMultipleK, 36)
        : queryMultipleK;
      const fallbackMaxFiles = filteredFileSet
        ? Math.max(1, activeFiles.length)
        : defaultFallbackMaxFiles;

      /** @type {Array<{ file_id: string, sourceLabel: string, filename: string, content: string, distance: number, citationUrl?: string, citationTitle?: string, language?: string, page: number | null }>} */
      let matchedResults = [];

      // Prefer query_multiple to avoid one HTTP request per file when many files are attached.
      let queryMultipleFailed = false;
      for (let i = 0; i < activeFiles.length; i += maxFileIdsPerBatch) {
        const fileIds = activeFiles.slice(i, i + maxFileIdsPerBatch).map((file) => file.file_id);
        const meteringRequest = createRagMeteringRequest(meteringReq, 'query_multiple_files');
        try {
          const response = await axios.post(
            `${process.env.RAG_API_URL}/query_multiple`,
            {
              query,
              file_ids: fileIds,
              k: effectiveQueryMultipleK,
            },
            { headers: { ...authHeaders, ...meteringRequest.headers } },
          );
          await recordRagServiceUsage({ req: meteringReq, response, meteringRequest });

          const responseRows = Array.isArray(response.data) ? response.data : [];
          const normalizedRows = responseRows
            .map((row) => {
              if (!Array.isArray(row) || row.length < 2) {
                return null;
              }

              const [docInfo, distance] = row;
              const fileId = docInfo?.metadata?.file_id;
              const file = fileId ? fileMap.get(fileId) : null;
              if (!file || typeof docInfo?.page_content !== 'string') {
                return null;
              }

              return {
                file_id: file.file_id,
                sourceLabel: deriveSourceLabel({ file, docInfo }),
                filename: file.filename,
                content: docInfo.page_content,
                distance: Number(distance),
                citationUrl: file.citationUrl,
                citationTitle: file.citationTitle,
                language: file.language,
                page: docInfo?.metadata?.page || null,
              };
            })
            .filter(Boolean);

          matchedResults.push(...normalizedRows);
        } catch (error) {
          await recordRagServiceUsage({
            req: meteringReq,
            response: error?.response ?? { status: 500, headers: {} },
            meteringRequest,
          });
          if (isRagServiceUnavailableError(error)) {
            ragUnavailableUntil = Date.now() + ragUnavailableCooldownMs;
            logger.error('[file_search] RAG API unavailable while querying /query_multiple', {
              code: error?.code,
              status: error?.response?.status,
              message: error?.message,
            });
            return [buildRagUnavailableMessage(ragUnavailableUntil), undefined];
          }
          queryMultipleFailed = true;
          logger.error('Error encountered in `file_search` while using /query_multiple:', error);
          break;
        }
      }

      // Compatibility fallback for environments where /query_multiple is unavailable/failing.
      if (queryMultipleFailed) {
        matchedResults = [];
        const limitedFiles = activeFiles.slice(0, fallbackMaxFiles);
        let fallbackErrorCount = 0;
        let fallbackFirstError = null;
        let fallbackRagUnavailable = false;
        const queryPromises = limitedFiles.map(async (file) => {
          const body = {
            file_id: file.file_id,
            query,
            k: querySingleK,
          };
          if (entity_id && file.fromAgent === true) {
            body.entity_id = entity_id;
          }

          const meteringRequest = createRagMeteringRequest(meteringReq, 'query_single_file');
          try {
            const response = await axios.post(`${process.env.RAG_API_URL}/query`, body, {
              headers: { ...authHeaders, ...meteringRequest.headers },
            });
            await recordRagServiceUsage({ req: meteringReq, response, meteringRequest });
            return { file, data: response.data };
          } catch (error) {
            await recordRagServiceUsage({
              req: meteringReq,
              response: error?.response ?? { status: 500, headers: {} },
              meteringRequest,
            });
            fallbackErrorCount += 1;
            fallbackFirstError = fallbackFirstError || error;
            if (isRagServiceUnavailableError(error)) {
              fallbackRagUnavailable = true;
            }
            return null;
          }
        });

        const results = await Promise.all(queryPromises);
        const validResults = results.filter((result) => result !== null);
        if (validResults.length === 0 && fallbackRagUnavailable) {
          ragUnavailableUntil = Date.now() + ragUnavailableCooldownMs;
          logger.error('[file_search] RAG API unavailable while querying /query fallback', {
            code: fallbackFirstError?.code,
            status: fallbackFirstError?.response?.status,
            message: fallbackFirstError?.message,
            attempts: fallbackErrorCount,
          });
          return [buildRagUnavailableMessage(ragUnavailableUntil), undefined];
        }
        if (fallbackErrorCount > 0) {
          logger.error('[file_search] Fallback /query failures encountered', {
            attempts: fallbackErrorCount,
            code: fallbackFirstError?.code,
            status: fallbackFirstError?.response?.status,
            message: fallbackFirstError?.message,
          });
        }
        matchedResults = validResults.flatMap((result) =>
          result.data.map(([docInfo, distance]) => ({
            file_id: result.file.file_id,
            sourceLabel: deriveSourceLabel({ file: result.file, docInfo }),
            filename: result.file.filename,
            content: docInfo.page_content,
            distance: Number(distance),
            citationUrl: result.file.citationUrl,
            citationTitle: result.file.citationTitle,
            language: result.file.language,
            page: docInfo.metadata.page || null,
          })),
        );
      }

      if (matchedResults.length === 0) {
        return ['No results found or errors occurred while searching the files.', undefined];
      }

      let sortComparator;
      if (cbaMode && filteredQuerySignals) {
        sortComparator = (a, b) => {
          const semanticA = 1.0 - Math.min(Math.max(a.distance, 0), 1);
          const semanticB = 1.0 - Math.min(Math.max(b.distance, 0), 1);
          const lexicalA = scoreLexicalMatch(a.content, filteredQuerySignals);
          const lexicalB = scoreLexicalMatch(b.content, filteredQuerySignals);
          const sourceBoostA =
            candidateUrlSet && candidateUrlSet.has(normalizeUrl(a.citationUrl || '')) ? 0.08 : 0;
          const sourceBoostB =
            candidateUrlSet && candidateUrlSet.has(normalizeUrl(b.citationUrl || '')) ? 0.08 : 0;
          const scoreA = semanticA * 0.8 + lexicalA * 0.2 + sourceBoostA;
          const scoreB = semanticB * 0.8 + lexicalB * 0.2 + sourceBoostB;
          if (scoreA === scoreB) {
            return a.distance - b.distance;
          }
          return scoreB - scoreA;
        };
      }

      const formattedResults = selectDiverseResults({
        results: matchedResults,
        maxResults,
        maxResultsPerSource,
        sortComparator,
      });

      if (formattedResults.length === 0) {
        return [
          'No content found in the files. The files may not have been processed correctly or you may need to refine your query.',
          undefined,
        ];
      }

      const formattedString = formattedResults
        .map(
          (result, index) =>
            `Source: ${result.sourceLabel}${
              fileCitations ? `\nAnchor: \\ue202turn0file${index}` : ''
            }\nRelevance: ${(1.0 - result.distance).toFixed(4)}\nContent: ${result.content}\n`,
        )
        .join('\n---\n');

      const sources = formattedResults.map((result) => ({
        type: 'file',
        fileId: result.file_id,
        content: result.content,
        fileName: result.sourceLabel || result.filename,
        relevance: 1.0 - result.distance,
        pages: result.page ? [result.page] : [],
        pageRelevance: result.page ? { [result.page]: 1.0 - result.distance } : {},
        citationUrl: result.citationUrl,
        citationTitle: result.citationTitle,
        language: result.language,
      }));

      const artifact = { [Tools.file_search]: { sources, fileCitations } };
      lastSuccessfulResult = [formattedString, artifact];
      return [formattedString, artifact];
    },
    {
      name: Tools.file_search,
      responseFormat: 'content_and_artifact',
      description: `Performs semantic search across attached "${Tools.file_search}" documents using natural language queries. This tool analyzes the content of uploaded files to find relevant information, quotes, and passages that best match your query. Use this to extract specific information or find relevant sections within the available documents.

**SEARCH EFFICIENCY RULE:**
${FILE_SEARCH_EFFICIENCY_RULE}${
        fileCitations
          ? `

**CITE FILE SEARCH RESULTS:**
Use the EXACT anchor markers shown below (copy them verbatim) immediately after statements derived from file content. Reference the source title (or canonical URL title when available):
- File citation: "The policy states that... \\ue202turn0file0"  
- Page reference: "According to this source... \\ue202turn0file1"
- Multi-file: "Multiple sources confirm... \\ue200\\ue202turn0file0\\ue202turn0file1\\ue201"

**CRITICAL:** Output these escape sequences EXACTLY as shown (e.g., \\ue202turn0file0). Do NOT substitute with other characters like † or similar symbols.
**NEVER use markdown links or footnotes for these markers.**`
          : ''
      }`,
      schema: fileSearchJsonSchema,
    },
  );
};

module.exports = {
  createFileSearchTool,
  primeFiles,
  fileSearchJsonSchema,
  getFileSearchConfig,
  resolveFileSearchResultLimits,
  selectDiverseResults,
};
