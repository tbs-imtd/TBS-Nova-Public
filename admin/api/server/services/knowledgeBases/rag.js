const axios = require('axios');
const { logger } = require('@librechat/data-schemas');
const { generateShortLivedToken } = require('@librechat/api');
const KnowledgeBaseDisplayName = require('~/models/KnowledgeBaseDisplayName');
const ModelMetadata = require('~/models/ModelMetadata');
const { isFrenchLocale } = require('~/server/utils/locale');
const {
  buildKnowledgeBaseClassificationAccessFilter,
} = require('~/server/utils/knowledgeBaseClassifications');

const DEFAULT_QUERY_PATH = '/agentic/rag-query';
const UNSUPPORTED_SINGLE_QUERY_PATH = '/knowledge-bases/query';
const DEFAULT_TIMEOUT_MS = 15000;
const DEFAULT_MAX_QUERY_PARAMS_CHARS = 20000;
const DEFAULT_MAX_ENTRIES_PER_KB = 5;
const DEFAULT_MAX_SOURCE_LABELS = 5;
const KB_CONVERSATION_MESSAGES = 4;
const KB_CONVERSATION_MAX_CHARS = 2500;
const KB_CONVERSATION_MESSAGE_MAX_CHARS = 500;
const KB_RAG_MAX_ATTEMPTS = 2;
const RETRYABLE_KB_RAG_STATUS_CODES = new Set([502, 503, 504]);
const RETRYABLE_KB_RAG_ERROR_CODES = new Set(['ECONNABORTED', 'ECONNRESET', 'ETIMEDOUT', 'EPIPE']);
const SOURCE_LINK_FIELD_CANDIDATES = [
  'website_link',
  'websiteLink',
  'source',
  'url',
  'link',
  'website',
  'website_url',
  'websiteUrl',
  'canonical_url',
  'canonicalUrl',
  'citationUrl',
  'citation_url',
];
const SOURCE_METADATA_FIELD_CANDIDATES = [
  'sources_metadata',
  'sourcesMetadata',
  'source_metadata',
  'sourceMetadata',
];
let hasWarnedUnsupportedSingleQueryPath = false;

const getTrimmedString = (value) => (typeof value === 'string' ? value.trim() : '');
const isHttpUrl = (value) => /^https?:\/\//i.test(getTrimmedString(value));

const getEnvInt = (value, fallback) => {
  if (value == null || value === '') {
    return fallback;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const normalizeKbIds = (kbIds = []) => [
  ...new Set((Array.isArray(kbIds) ? kbIds : []).map(getTrimmedString).filter(Boolean)),
];
const normalizeDataClassification = (value) =>
  value === 'protected_b' ? 'protected_b' : 'unclassified';
const isKnowledgeBaseRecordId = (value) => /^[a-f0-9]{24}$/i.test(value);
const normalizeInlineWhitespace = (value) => getTrimmedString(value).replace(/\s+/g, ' ');
const redactKnowledgeBaseHeaders = (headers = {}) => ({
  ...headers,
  ...(headers.Authorization ? { Authorization: '[REDACTED]' } : {}),
});
const truncateString = (value, maxChars) => {
  const normalized = getTrimmedString(value);
  if (!normalized || normalized.length <= maxChars) {
    return normalized;
  }
  if (maxChars <= 3) {
    return normalized.slice(0, maxChars);
  }
  return `${normalized.slice(0, maxChars - 3).trimEnd()}...`;
};
const resolveKnowledgeBaseQueryPath = () => {
  const configuredQueryPath = getTrimmedString(process.env.KB_RAG_QUERY_PATH);
  if (!configuredQueryPath) {
    return DEFAULT_QUERY_PATH;
  }

  if (configuredQueryPath === UNSUPPORTED_SINGLE_QUERY_PATH) {
    if (!hasWarnedUnsupportedSingleQueryPath) {
      logger.warn(
        `[knowledgeBases] KB_RAG_QUERY_PATH=${UNSUPPORTED_SINGLE_QUERY_PATH} is no longer supported; using ${DEFAULT_QUERY_PATH}`,
      );
      hasWarnedUnsupportedSingleQueryPath = true;
    }
    return DEFAULT_QUERY_PATH;
  }

  return configuredQueryPath;
};

const shouldRetryKnowledgeBaseRequest = (error) => {
  const status = Number(error?.response?.status);
  if (RETRYABLE_KB_RAG_STATUS_CODES.has(status)) {
    return true;
  }

  const code = getTrimmedString(error?.code).toUpperCase();
  return RETRYABLE_KB_RAG_ERROR_CODES.has(code);
};

const getModelMetadataRagLlmCode = async (modelKey) => {
  const normalizedModelKey = getTrimmedString(modelKey);
  if (!normalizedModelKey) {
    return '';
  }

  try {
    const record = await ModelMetadata.findOne({ modelKey: normalizedModelKey })
      .select('ragLlmCode')
      .lean();

    return getTrimmedString(record?.ragLlmCode);
  } catch (error) {
    logger.warn('[knowledgeBases] Failed to resolve model RAG LLM code', {
      modelKey: normalizedModelKey,
      message: error?.message,
    });
    return '';
  }
};

const getKnowledgeBaseRagConfig = () => {
  const baseUrl =
    getTrimmedString(process.env.KB_RAG_API_URL) || getTrimmedString(process.env.RAG_API_URL);
  if (!baseUrl) {
    return null;
  }

  const queryPath = resolveKnowledgeBaseQueryPath();
  const timeoutMs = Math.max(1000, getEnvInt(process.env.KB_RAG_TIMEOUT_MS, DEFAULT_TIMEOUT_MS));
  const maxEntriesPerKb = Math.max(
    1,
    getEnvInt(process.env.KB_RAG_MAX_ENTRIES_PER_KB, DEFAULT_MAX_ENTRIES_PER_KB),
  );

  return {
    baseUrl: baseUrl.replace(/\/+$/, ''),
    queryPath: queryPath.startsWith('/') ? queryPath : `/${queryPath}`,
    timeoutMs,
    maxEntriesPerKb,
  };
};

const isKnowledgeBaseRagConfigured = () => Boolean(getKnowledgeBaseRagConfig());

const parseKnowledgeBaseQueryParams = ({
  kbId,
  queryParamsJson,
  maxChars = DEFAULT_MAX_QUERY_PARAMS_CHARS,
}) => {
  const raw = getTrimmedString(queryParamsJson);
  if (!raw) {
    return { params: undefined };
  }

  if (raw.length > maxChars) {
    return {
      params: undefined,
      error: `queryParamsJson exceeds ${maxChars} characters`,
    };
  }

  try {
    return {
      params: JSON.parse(raw),
    };
  } catch (error) {
    return {
      params: undefined,
      error: `Invalid queryParamsJson for ${kbId}: ${error.message}`,
    };
  }
};

const extractFirstString = (value, keys) => {
  for (const key of keys) {
    const candidate = value?.[key];
    if (typeof candidate === 'string' && candidate.trim() !== '') {
      return candidate.trim();
    }
  }
  return '';
};

const normalizeRawEntry = (rawEntry, fallbackKbId) => {
  if (!rawEntry) {
    return null;
  }

  let entry = rawEntry;
  let distance = null;
  if (Array.isArray(rawEntry) && rawEntry.length >= 1) {
    entry = rawEntry[0];
    distance = rawEntry[1];
  }

  if (!entry || typeof entry !== 'object') {
    return null;
  }

  const content =
    extractFirstString(entry, ['content', 'chunk', 'text', 'page_content', 'body', 'summary']) ||
    extractFirstString(entry?.document, ['content', 'chunk', 'text', 'page_content', 'body']) ||
    extractFirstString(entry?.doc, ['content', 'chunk', 'text', 'page_content', 'body']);
  if (!content) {
    return null;
  }

  const source =
    extractFirstString(entry, [
      'source',
      'url',
      'filepath',
      'filename',
      'path',
      'file_name',
      'title',
      'citationTitle',
      'citationUrl',
    ]) || fallbackKbId;

  let score = entry.score ?? entry.relevance ?? entry['@search.score'];
  if (score == null && distance != null && Number.isFinite(Number(distance))) {
    const numericDistance = Number(distance);
    if (numericDistance >= 0 && numericDistance <= 1) {
      score = 1 - numericDistance;
    }
  }

  if (score != null && Number.isFinite(Number(score))) {
    score = Number(score);
  } else {
    score = undefined;
  }

  return {
    source,
    content,
    score,
  };
};

const getPositiveInteger = (value) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return undefined;
  }
  return Math.floor(parsed);
};

const getKnowledgeBaseName = ({ kbId, params }) =>
  getTrimmedString(params?.knowledge_base_name) ||
  getTrimmedString(params?.knowledgeBaseName) ||
  getTrimmedString(params?.kbName) ||
  getTrimmedString(params?.kb_id) ||
  getTrimmedString(params?.kbId) ||
  kbId;

const getKnowledgeBaseMessageText = (message = {}) => {
  if (typeof message?.text === 'string') {
    return normalizeInlineWhitespace(message.text);
  }

  if (typeof message?.content === 'string') {
    return normalizeInlineWhitespace(message.content);
  }

  if (!Array.isArray(message?.content)) {
    return '';
  }

  return normalizeInlineWhitespace(
    message.content
      .map((part) => {
        if (typeof part === 'string') {
          return part;
        }
        if (!part || typeof part !== 'object') {
          return '';
        }

        const partType = getTrimmedString(part.type).toLowerCase();
        if (partType && !partType.includes('text')) {
          return '';
        }

        return part.text ?? part.value ?? part.content ?? '';
      })
      .filter(Boolean)
      .join('\n'),
  );
};

const getKnowledgeBaseMessageRole = (message = {}) => {
  const role = getTrimmedString(message?.role).toLowerCase();
  const sender = getTrimmedString(message?.sender).toLowerCase();

  if (role === 'user' || sender === 'user' || message?.isCreatedByUser === true) {
    return 'User';
  }

  if (role === 'system' || sender === 'system') {
    return 'System';
  }

  return 'Assistant';
};

const buildKnowledgeBaseConversationQuery = ({ queryText, messages = [] }) => {
  const normalizedQuery = normalizeInlineWhitespace(queryText);
  if (!normalizedQuery || !Array.isArray(messages) || messages.length === 0) {
    return normalizedQuery;
  }

  const recentMessages = messages.slice(-(KB_CONVERSATION_MESSAGES + 1));
  if (getKnowledgeBaseMessageText(recentMessages[recentMessages.length - 1]) === normalizedQuery) {
    recentMessages.pop();
  }

  const historyLines = recentMessages
    .map((message) => {
      const text = truncateString(
        getKnowledgeBaseMessageText(message),
        KB_CONVERSATION_MESSAGE_MAX_CHARS,
      );
      return text ? `${getKnowledgeBaseMessageRole(message)}: ${text}` : '';
    })
    .filter(Boolean);

  if (historyLines.length === 0) {
    return normalizedQuery;
  }

  return `Recent conversation:\n${truncateString(
    historyLines.join('\n'),
    KB_CONVERSATION_MAX_CHARS,
  )}\nCurrent question: ${normalizedQuery}`;
};

const normalizeStringList = (value) => [
  ...new Set((Array.isArray(value) ? value : []).map(getTrimmedString).filter(Boolean)),
];
const normalizeUrlList = (value) => [
  ...new Set((Array.isArray(value) ? value : [value]).map(getTrimmedString).filter(isHttpUrl)),
];

const appendKnowledgeBaseSourceLinks = (links, value) => {
  if (!value) {
    return;
  }

  if (typeof value === 'string') {
    const normalized = getTrimmedString(value);
    if (isHttpUrl(normalized) && !links.includes(normalized)) {
      links.push(normalized);
    }
    return;
  }

  if (Array.isArray(value)) {
    value.forEach((item) => appendKnowledgeBaseSourceLinks(links, item));
    return;
  }

  if (typeof value !== 'object') {
    return;
  }

  const directLink = extractFirstString(value, SOURCE_LINK_FIELD_CANDIDATES);
  if (isHttpUrl(directLink) && !links.includes(directLink)) {
    links.push(directLink);
  }

  appendKnowledgeBaseSourceLinks(links, value?.meta_data);
  appendKnowledgeBaseSourceLinks(links, value?.metaData);
  appendKnowledgeBaseSourceLinks(links, value?.metadata);
};

const extractKnowledgeBaseSourceLinks = (data = {}) => {
  const links = normalizeUrlList(data?.sources);
  const orderedSources = normalizeStringList(data?.sources);

  for (const metadataKey of SOURCE_METADATA_FIELD_CANDIDATES) {
    const container = data?.[metadataKey];
    if (!container) {
      continue;
    }

    if (Array.isArray(container)) {
      container.forEach((item) => appendKnowledgeBaseSourceLinks(links, item));
      continue;
    }

    if (typeof container === 'object') {
      orderedSources.forEach((sourceKey) =>
        appendKnowledgeBaseSourceLinks(links, container[sourceKey]),
      );
      Object.values(container).forEach((item) => appendKnowledgeBaseSourceLinks(links, item));
    }
  }

  appendKnowledgeBaseSourceLinks(links, data?.meta_data);
  appendKnowledgeBaseSourceLinks(links, data?.metaData);
  appendKnowledgeBaseSourceLinks(links, data?.metadata);

  return links;
};

const applyDocsDirLocaleSuffix = (docsDir, isFrench) => {
  if (!docsDir || !isFrench) {
    return docsDir;
  }
  return docsDir.replace(/-en$/, '-fr');
};

const buildAgenticKnowledgeBaseBody = ({ kbId, queryText, params, ragLlmCode, isFrench }) => {
  const knowledgeBaseName = getKnowledgeBaseName({ kbId, params });
  const rawDocsDir = getTrimmedString(params?.docs_dir) || getTrimmedString(params?.docsDir);
  const docsDir = applyDocsDirLocaleSuffix(rawDocsDir, isFrench);
  const fallbackLmModel =
    getTrimmedString(params?.lm_model) ||
    getTrimmedString(params?.lmModel) ||
    getTrimmedString(params?.model);
  const lmModel = getTrimmedString(ragLlmCode) || fallbackLmModel;
  const k =
    getPositiveInteger(params?.k) ||
    getPositiveInteger(params?.topK) ||
    getPositiveInteger(params?.top_k);

  return {
    question: queryText,
    knowledge_base_name: knowledgeBaseName,
    ...(docsDir ? { docs_dir: docsDir } : {}),
    ...(lmModel ? { lm_model: lmModel } : {}),
    ...(k ? { k } : {}),
  };
};

const stringifyKnowledgeBaseResponse = (value) => {
  if (value == null) {
    return '';
  }
  if (typeof value === 'string') {
    return value.trim();
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => stringifyKnowledgeBaseResponse(item))
      .filter(Boolean)
      .join('\n');
  }
  if (typeof value === 'object') {
    const preferredFields = ['answer', 'response', 'result', 'content'];
    for (const field of preferredFields) {
      if (typeof value[field] === 'string' && value[field].trim()) {
        return value[field].trim();
      }
    }
    return JSON.stringify(value);
  }
  return '';
};

const normalizeKnowledgeBaseAnswer = ({ kbId, recordId, data }) => ({
  kbId,
  recordId,
  answer: stringifyKnowledgeBaseResponse(data),
  reasoning: extractFirstString(data, ['reasoning', 'analysis', 'explanation']),
  sources: normalizeStringList(data?.sources),
  sourceLinks: extractKnowledgeBaseSourceLinks(data),
  titles: normalizeStringList(data?.titles),
  headings: normalizeStringList(data?.headings),
  chunkIds: normalizeStringList(data?.chunk_ids ?? data?.chunkIds),
});

const cleanHeadingLabel = (value) =>
  getTrimmedString(value)
    .replace(/(^|>\s*)#+\s*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();

const buildKnowledgeBaseSourceLabels = (response, maxLabels = DEFAULT_MAX_SOURCE_LABELS) => {
  /** @type {string[]} */
  const labels = [];
  const longestLength = Math.max(
    response?.sources?.length ?? 0,
    response?.titles?.length ?? 0,
    response?.headings?.length ?? 0,
  );

  for (let index = 0; index < longestLength; index++) {
    const title = getTrimmedString(response?.titles?.[index]);
    const heading = cleanHeadingLabel(response?.headings?.[index]);
    const source = getTrimmedString(response?.sources?.[index]);

    let label = title || heading || source;
    if (title && heading) {
      const normalizedTitle = title.toLowerCase();
      const normalizedHeading = heading.toLowerCase();
      label = normalizedHeading.includes(normalizedTitle) ? heading : `${title} > ${heading}`;
    }

    if (!label && source) {
      label = source;
    }

    if (label && !labels.includes(label)) {
      labels.push(label);
    }

    if (labels.length >= maxLabels) {
      break;
    }
  }

  if (labels.length > 0) {
    return labels;
  }

  return normalizeStringList(response?.sources).slice(0, maxLabels);
};

const buildKnowledgeBaseDisplaySources = (response, maxLabels = DEFAULT_MAX_SOURCE_LABELS) => {
  const sourceLinks = normalizeUrlList(response?.sourceLinks).slice(0, maxLabels);
  if (sourceLinks.length > 0) {
    return sourceLinks;
  }

  return buildKnowledgeBaseSourceLabels(response, maxLabels);
};

const buildKnowledgeBaseAnswerMetadata = (responses = []) => ({
  mode: 'kb-rag',
  knowledgeBases: responses.map((response) => {
    const sourceLinks = normalizeUrlList(response?.sourceLinks).slice(0, DEFAULT_MAX_SOURCE_LABELS);
    const displaySources =
      sourceLinks.length > 0
        ? sourceLinks
        : buildKnowledgeBaseSourceLabels(response, DEFAULT_MAX_SOURCE_LABELS);

    return {
      kbId: response.kbId,
      recordId: response.recordId,
      sources: displaySources,
      sourceLinks,
      rawSources: response.sources.slice(0, DEFAULT_MAX_SOURCE_LABELS),
      titles: sourceLinks.length > 0 ? [] : response.titles.slice(0, DEFAULT_MAX_SOURCE_LABELS),
      headings:
        sourceLinks.length > 0
          ? []
          : response.headings
              .slice(0, DEFAULT_MAX_SOURCE_LABELS)
              .map((heading) => cleanHeadingLabel(heading)),
      chunkIds: response.chunkIds.slice(0, DEFAULT_MAX_SOURCE_LABELS),
    };
  }),
});

const formatKnowledgeBaseAnswerMessage = (responses = []) => {
  if (!Array.isArray(responses) || responses.length === 0) {
    return { text: '', metadata: undefined };
  }

  const metadata = buildKnowledgeBaseAnswerMetadata(responses);
  const formatSources = (response) => {
    const sourceLabels = buildKnowledgeBaseDisplaySources(response);
    if (sourceLabels.length === 0) {
      return '';
    }
    return `Sources:\n${sourceLabels.map((label) => `- ${label}`).join('\n')}`;
  };

  if (responses.length === 1) {
    const [response] = responses;
    const text = [response.answer, formatSources(response)].filter(Boolean).join('\n\n').trim();
    return { text, metadata };
  }

  const text = responses
    .map((response) =>
      [`Knowledge base (${response.kbId})`, response.answer, formatSources(response)]
        .filter(Boolean)
        .join('\n\n'),
    )
    .filter(Boolean)
    .join('\n\n');

  return { text, metadata };
};

const queryAgenticKnowledgeBaseAnswers = async ({
  config,
  queryText,
  knowledgeBases,
  headers,
  ragLlmCode,
  isFrench,
  runId: _runId,
}) => {
  const url = `${config.baseUrl}${config.queryPath}`;
  /** @type {Array<ReturnType<typeof normalizeKnowledgeBaseAnswer>>} */
  const responses = [];

  for (const knowledgeBase of knowledgeBases) {
    const requestBody = buildAgenticKnowledgeBaseBody({
      kbId: knowledgeBase.kbId,
      queryText,
      params: knowledgeBase.params,
      ragLlmCode,
      isFrench,
    });

    logger.info('[knowledgeBases] KB RAG request', {
      url,
      kbId: knowledgeBase.kbId,
      recordId: knowledgeBase.recordId,
      headers: redactKnowledgeBaseHeaders(headers),
      body: requestBody,
      timeoutMs: config.timeoutMs,
    });

    /** @type {import('axios').AxiosResponse<any> | undefined} */
    let response;
    for (let attempt = 1; attempt <= KB_RAG_MAX_ATTEMPTS; attempt++) {
      try {
        response = await axios.post(url, requestBody, {
          headers,
          timeout: config.timeoutMs,
        });

        if (attempt > 1) {
          logger.info('[knowledgeBases] KB RAG retry succeeded', {
            url,
            kbId: knowledgeBase.kbId,
            recordId: knowledgeBase.recordId,
            attempt,
            status: response.status,
          });
        }

        break;
      } catch (error) {
        const retryable = attempt < KB_RAG_MAX_ATTEMPTS && shouldRetryKnowledgeBaseRequest(error);
        if (!retryable) {
          throw error;
        }

        logger.warn('[knowledgeBases] KB RAG request failed, retrying', {
          url,
          kbId: knowledgeBase.kbId,
          recordId: knowledgeBase.recordId,
          attempt,
          status: error?.response?.status,
          code: error?.code,
          message: error?.message,
        });
      }
    }

    if (!response) {
      continue;
    }

    logger.info('[knowledgeBases] KB RAG response', {
      url,
      kbId: knowledgeBase.kbId,
      recordId: knowledgeBase.recordId,
      status: response.status,
      data: response.data,
    });

    const normalizedResponse = normalizeKnowledgeBaseAnswer({
      kbId: knowledgeBase.kbId,
      recordId: knowledgeBase.recordId,
      data: response.data,
    });
    const hasAcceptedContent =
      normalizedResponse.answer ||
      normalizedResponse.sourceLinks.length > 0 ||
      normalizedResponse.sources.length > 0 ||
      normalizedResponse.titles.length > 0 ||
      normalizedResponse.headings.length > 0;

    if (hasAcceptedContent) {
      responses.push(normalizedResponse);
    }
  }

  return responses;
};

const pickEntryContainer = (section) =>
  section?.entries ??
  section?.results ??
  section?.documents ??
  section?.chunks ??
  section?.items ??
  section?.data ??
  [];

const normalizeKnowledgeBaseResults = ({ data, requestedKbIds, maxEntriesPerKb }) => {
  const byKbId = new Map();

  const register = (kbId, rawEntries) => {
    const normalizedKbId = getTrimmedString(kbId);
    if (!normalizedKbId) {
      return;
    }
    let list = [];
    if (Array.isArray(rawEntries)) {
      list = rawEntries;
    } else if (rawEntries) {
      list = [rawEntries];
    }
    const normalizedEntries = list
      .map((entry) => normalizeRawEntry(entry, normalizedKbId))
      .filter(Boolean)
      .slice(0, maxEntriesPerKb);
    if (normalizedEntries.length > 0) {
      byKbId.set(normalizedKbId, normalizedEntries);
    }
  };

  // Shape 1: { knowledgeBases: [ { kbId, entries: [...] } ] }
  // Shape 2: { results: [ { kbId, results: [...] } ] }
  // Shape 3: [ { kbId, ... } ]
  let arrayPayload = null;
  if (Array.isArray(data)) {
    arrayPayload = data;
  } else if (Array.isArray(data?.knowledgeBases)) {
    arrayPayload = data.knowledgeBases;
  } else if (Array.isArray(data?.results)) {
    arrayPayload = data.results;
  } else if (Array.isArray(data?.items)) {
    arrayPayload = data.items;
  }

  if (arrayPayload) {
    for (const section of arrayPayload) {
      const kbId = section?.kbId ?? section?.id ?? section?.knowledgeBaseId;
      const entries = pickEntryContainer(section);
      if (kbId && entries) {
        register(kbId, entries);
      }
    }
  }

  // Shape 4: { knowledgeBases: { kbId: [...] } }
  if (
    data?.knowledgeBases &&
    !Array.isArray(data.knowledgeBases) &&
    typeof data.knowledgeBases === 'object'
  ) {
    for (const [kbId, entries] of Object.entries(data.knowledgeBases)) {
      register(kbId, entries);
    }
  }

  // Shape 5: single-KB response without kbId, only entries/results/docs
  if (requestedKbIds.length === 1 && !byKbId.size) {
    const fallbackKbId = requestedKbIds[0];
    const fallbackEntries = pickEntryContainer(data);
    register(fallbackKbId, fallbackEntries);
  }

  return requestedKbIds
    .filter((kbId) => byKbId.has(kbId))
    .map((kbId) => ({
      kbId,
      entries: byKbId.get(kbId),
    }));
};

const queryKnowledgeBaseAnswers = async ({
  req,
  query,
  kbIds = [],
  messages = [],
  modelKey = '',
  sourceRestriction,
}) => {
  const config = getKnowledgeBaseRagConfig();
  const queryText = normalizeInlineWhitespace(query);
  const normalizedKbIds = normalizeKbIds(kbIds);
  const dataClassification = normalizeDataClassification(req?.body?.dataClassification);
  const protectedBOnly = sourceRestriction === 'protected_b_only';
  if (!config || !queryText || normalizedKbIds.length === 0) {
    return [];
  }
  const retrievalQuery = buildKnowledgeBaseConversationQuery({ queryText, messages });

  const recordIds = normalizedKbIds.filter(isKnowledgeBaseRecordId);
  const lookupFilters = [{ kbId: { $in: normalizedKbIds } }];
  if (recordIds.length > 0) {
    lookupFilters.push({ _id: { $in: recordIds } });
  }

  const classificationFilters = [];
  if (protectedBOnly) {
    classificationFilters.push(buildKnowledgeBaseClassificationAccessFilter('protected_b'));
  } else if (dataClassification !== 'protected_b') {
    classificationFilters.push(buildKnowledgeBaseClassificationAccessFilter('unclassified'));
  }

  const records = await KnowledgeBaseDisplayName.find({
    $and: [
      { $or: lookupFilters },
      { $or: [{ isVisible: true }, { isVisible: { $exists: false } }] },
      ...classificationFilters,
    ],
  })
    .select('_id kbId dataClassification queryParamsJson')
    .sort({ kbId: 1, updatedAt: -1, _id: 1 })
    .lean();

  if (!records.length) {
    return [];
  }

  const maxQueryParamsChars = Math.max(
    1,
    getEnvInt(process.env.KB_QUERY_PARAMS_MAX_CHARS, DEFAULT_MAX_QUERY_PARAMS_CHARS),
  );

  const recordsById = new Map();
  const recordsByKbId = new Map();
  records.forEach((record) => {
    const recordId = getTrimmedString(record?._id?.toString?.() ?? record?._id);
    const kbId = getTrimmedString(record?.kbId);
    if (recordId) {
      recordsById.set(recordId, record);
    }
    if (!kbId) {
      return;
    }
    const existing = recordsByKbId.get(kbId) ?? [];
    existing.push(record);
    recordsByKbId.set(kbId, existing);
  });

  const resolvedRecords = [];
  const seenRecordIds = new Set();
  const pushRecord = (record) => {
    const recordId = getTrimmedString(record?._id?.toString?.() ?? record?._id);
    if (!recordId || seenRecordIds.has(recordId)) {
      return;
    }
    seenRecordIds.add(recordId);
    resolvedRecords.push(record);
  };

  normalizedKbIds.forEach((selectedKbId) => {
    if (isKnowledgeBaseRecordId(selectedKbId) && recordsById.has(selectedKbId)) {
      pushRecord(recordsById.get(selectedKbId));
      return;
    }

    const matches = recordsByKbId.get(selectedKbId) ?? [];
    matches.forEach(pushRecord);
  });

  if (!resolvedRecords.length) {
    return [];
  }

  const ragLlmCode = await getModelMetadataRagLlmCode(modelKey);
  const isFrench = isFrenchLocale(req);

  const knowledgeBases = resolvedRecords.map((record) => {
    const recordId = getTrimmedString(record?._id?.toString?.() ?? record?._id);
    const kbId = getTrimmedString(record?.kbId);

    const { params, error } = parseKnowledgeBaseQueryParams({
      kbId,
      queryParamsJson: record?.queryParamsJson,
      maxChars: maxQueryParamsChars,
    });

    if (error) {
      logger.warn(`[knowledgeBases] ${error}`);
    }

    return {
      recordId,
      kbId,
      ...(params !== undefined ? { params } : {}),
    };
  });
  const runId = req?._resumableStreamId ?? 'kb-pre-fix';

  const headers = {
    'Content-Type': 'application/json',
  };
  const jwtToken = req?.user?.id ? generateShortLivedToken(req.user.id) : null;
  if (jwtToken) {
    headers.Authorization = `Bearer ${jwtToken}`;
  }

  try {
    return await queryAgenticKnowledgeBaseAnswers({
      config,
      queryText: retrievalQuery,
      knowledgeBases,
      headers,
      ragLlmCode,
      isFrench,
      runId,
    });
  } catch (error) {
    const url = `${config.baseUrl}${config.queryPath}`;
    logger.error('[knowledgeBases] KB RAG query failed', {
      url,
      message: error?.message,
      status: error?.response?.status,
      data: error?.response?.data,
    });
    return [];
  }
};

const formatKnowledgeBaseContextFromAnswers = (responses = []) =>
  responses
    .map((response) =>
      response.answer ? `Knowledge base (${response.kbId}):\n${response.answer}` : '',
    )
    .filter(Boolean)
    .join('\n\n');

const queryKnowledgeBaseContext = async ({
  req,
  query,
  kbIds = [],
  messages = [],
  modelKey = '',
}) => {
  const responses = await queryKnowledgeBaseAnswers({ req, query, kbIds, messages, modelKey });
  return formatKnowledgeBaseContextFromAnswers(responses);
};

module.exports = {
  formatKnowledgeBaseAnswerMessage,
  getKnowledgeBaseRagConfig,
  isKnowledgeBaseRagConfigured,
  normalizeKnowledgeBaseResults,
  parseKnowledgeBaseQueryParams,
  queryKnowledgeBaseAnswers,
  queryKnowledgeBaseContext,
};
