const axios = require('axios');
const crypto = require('crypto');
const dns = require('dns').promises;
const net = require('net');
const cheerio = require('cheerio');
const OpenAI = require('openai');
const { logger } = require('@librechat/data-schemas');
const {
  getProxyDispatcher,
  createFoundryIdentityAuth,
  isFoundryResponsesURL,
  normalizeOpenAIResponsesUsage,
} = require('@librechat/api');
const {
  buildKnowledgeBaseClassificationAccessFilter,
} = require('~/server/utils/knowledgeBaseClassifications');
const { EModelEndpoint, mapModelToAzureConfig } = require('librechat-data-provider');
const { getEffectiveModelAssignment } = require('~/server/services/ModelPolicyService');

const NOVA_SEARXNG_PROVIDER = 'nova_searxng';
const AZURE_DEEP_RESEARCH_PROVIDER = 'azure_deep_research';
const LEGACY_AZURE_WEB_SEARCH_PROVIDER = 'azure_web_search';
const SEARCH_PROVIDERS = new Set([
  NOVA_SEARXNG_PROVIDER,
  AZURE_DEEP_RESEARCH_PROVIDER,
  LEGACY_AZURE_WEB_SEARCH_PROVIDER,
]);
const REPORT_DEPTHS = new Set(['brief', 'standard', 'deep']);
const RESEARCH_MODES = new Set(['lite', 'default', 'full']);
const SOURCE_PROFILES = new Set(['broad', 'canada_first']);
const DEFAULT_SEARCH_PROVIDER = AZURE_DEEP_RESEARCH_PROVIDER;
const DEFAULT_REPORT_DEPTH = 'standard';
const DEFAULT_RESEARCH_MODE = 'default';
const DEFAULT_SOURCE_PROFILE = 'canada_first';
const RESEARCH_KIND_UNCLASSIFIED_WEB = 'unclassified_web';
const RESEARCH_KIND_PROTECTED_B_SOURCES = 'protected_b_sources';
const PROTECTED_B_SOURCE_ANALYSIS_MODEL = 'gpt-5.1';
const PROTECTED_B_KB_UNAVAILABLE_CODE = 'protected_b_knowledge_base_unavailable';
const AZURE_RESPONSES_RESEARCH_ENGINE = 'azure_responses_research';
const AZURE_NATIVE_DEEP_RESEARCH_ENGINE = 'azure_native_deep_research';
const DEFAULT_AZURE_DEEP_RESEARCH_POLL_INTERVAL_MS = 5000;
const MODE_TO_REPORT_DEPTH = {
  lite: 'brief',
  default: 'standard',
  full: 'deep',
};
const MODE_TO_SEARCH_CONTEXT_SIZE = {
  lite: 'low',
  default: 'medium',
  full: 'high',
};
const SOURCE_BADGES = {
  OFFICIAL_GC: 'official_gc',
  CANADIAN_PUBLIC_SECTOR: 'canadian_public_sector',
  EXTERNAL: 'external',
  UNKNOWN: 'unknown',
};
const TEXT_LIKE_FILE_EXTENSION_REGEX = /\.(?:csv|json|jsonl|md|markdown|txt|yaml|yml)$/i;
const DEFAULT_MIN_SEARCH_RESULTS = 3;
const DEFAULT_SEARCH_RESULTS_PER_QUERY = 10;
const DEFAULT_MAX_CANDIDATE_SOURCES = 50;
const DEFAULT_MAX_FINAL_SOURCES = 20;
const DEFAULT_MAX_SEARCH_QUERIES = 8;
const DEFAULT_SOURCE_RELEVANCE_THRESHOLD = 0.18;
const MAX_DOMAIN_FILTER_ENTRIES = 100;
const DOMAIN_FILTER_PATTERN =
  /^(?=.{1,253}$)(?!-)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
const SOURCE_CONTENT_LIMIT = Number(process.env.DEEP_RESEARCH_SOURCE_CONTENT_LIMIT || 6000);
const SOURCE_FETCH_TIMEOUT_MS = Number(process.env.DEEP_RESEARCH_SOURCE_FETCH_TIMEOUT_MS || 10000);
const SOURCE_FETCH_MAX_REDIRECTS = Number(
  process.env.DEEP_RESEARCH_SOURCE_FETCH_MAX_REDIRECTS || 3,
);
const SELECTED_SOURCE_CONTENT_LIMIT = Number(
  process.env.DEEP_RESEARCH_SELECTED_SOURCE_CONTENT_LIMIT || 8000,
);
const SELECTED_SOURCE_FILE_PROJECTION = Object.freeze({
  file_id: 1,
  filename: 1,
  filepath: 1,
  type: 1,
  text: 1,
  metadata: 1,
  detectedClassification: 1,
  chatClassification: 1,
  classificationAccess: 1,
});
const NEW_CONVO = 'new';
const STAGE_LABELS = {
  prepare: 'Preparing research',
  source_gathering: 'Searching and reading sources',
  evidence_synthesis: 'Synthesizing evidence',
  final_report: 'Writing report',
};
const SEARCH_STOP_WORDS = new Set([
  'about',
  'after',
  'analysis',
  'and',
  'are',
  'assessment',
  'from',
  'has',
  'have',
  'how',
  'into',
  'its',
  'official',
  'report',
  'research',
  'source',
  'sources',
  'that',
  'the',
  'this',
  'what',
  'when',
  'where',
  'which',
  'with',
]);

function isEnabled(value) {
  return value === true || value === 'true' || value === '1';
}

function resolveAzureBackgroundMode(engine, env = process.env) {
  if (env.DEEP_RESEARCH_AZURE_BACKGROUND != null) {
    return isEnabled(env.DEEP_RESEARCH_AZURE_BACKGROUND);
  }

  return engine === AZURE_NATIVE_DEEP_RESEARCH_ENGINE || engine === AZURE_RESPONSES_RESEARCH_ENGINE;
}

function isRecord(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function isEnvRef(value) {
  return typeof value === 'string' && /^\$\{[^}]+\}$/.test(value.trim());
}

function resolveConfiguredValue(value, env = process.env) {
  if (typeof value !== 'string' || value.trim() === '') {
    return null;
  }

  if (!isEnvRef(value)) {
    return value;
  }

  return env[value.trim().slice(2, -1)] || null;
}

function isDeepResearchEnabled(env = process.env) {
  return isEnabled(env.DEEP_RESEARCH_ENABLED);
}

function isProtectedBResearchEnabled(env = process.env) {
  return isEnabled(env.PROTECTED_B_RESEARCH_ENABLED);
}

function normalizeSearchProvider(provider) {
  return provider === LEGACY_AZURE_WEB_SEARCH_PROVIDER ? AZURE_DEEP_RESEARCH_PROVIDER : provider;
}

function isAzureDeepResearchProvider(provider) {
  return normalizeSearchProvider(provider) === AZURE_DEEP_RESEARCH_PROVIDER;
}

function getWorkerConfig(env = process.env) {
  return {
    url: env.DEEP_RESEARCH_WORKER_URL,
    apiKey: env.DEEP_RESEARCH_WORKER_API_KEY,
    timeoutMs: getDeepResearchRequestTimeoutMs(env),
  };
}

function getDeepResearchRequestTimeoutMs(env = process.env) {
  const timeoutMs = Number(env.DEEP_RESEARCH_REQUEST_TIMEOUT_MS || 900000);
  return Number.isFinite(timeoutMs) ? timeoutMs : 900000;
}

function assertWorkerConfig(config) {
  if (!config.url || !config.apiKey) {
    const error = new Error('Deep Research worker is not configured.');
    error.statusCode = 503;
    throw error;
  }
}

function resolveSearchProvider(requestedProvider, env = process.env) {
  const provider =
    typeof requestedProvider === 'string' && requestedProvider
      ? requestedProvider
      : env.DEEP_RESEARCH_DEFAULT_SEARCH_PROVIDER || DEFAULT_SEARCH_PROVIDER;
  const normalizedProvider = normalizeSearchProvider(provider);

  if (!SEARCH_PROVIDERS.has(provider) && !SEARCH_PROVIDERS.has(normalizedProvider)) {
    const error = new Error(`Unsupported Deep Research search provider: ${provider}`);
    error.statusCode = 400;
    throw error;
  }

  return normalizedProvider;
}

function resolveReportDepth(requestedDepth, env = process.env) {
  if (typeof requestedDepth === 'string' && REPORT_DEPTHS.has(requestedDepth)) {
    return requestedDepth;
  }

  const requestedMode = env.DEEP_RESEARCH_DEFAULT_MODE;
  const envDepth = env.DEEP_RESEARCH_DEFAULT_REPORT_DEPTH;
  return typeof envDepth === 'string' && REPORT_DEPTHS.has(envDepth)
    ? envDepth
    : (MODE_TO_REPORT_DEPTH[requestedMode] ?? DEFAULT_REPORT_DEPTH);
}

function resolveResearchMode(requestedMode, env = process.env) {
  if (typeof requestedMode === 'string' && RESEARCH_MODES.has(requestedMode)) {
    return requestedMode;
  }

  const envMode = env.DEEP_RESEARCH_DEFAULT_MODE;
  return typeof envMode === 'string' && RESEARCH_MODES.has(envMode)
    ? envMode
    : DEFAULT_RESEARCH_MODE;
}

function resolveSourceProfile(requestedProfile, env = process.env) {
  if (typeof requestedProfile === 'string' && SOURCE_PROFILES.has(requestedProfile)) {
    return requestedProfile;
  }

  const envProfile = env.DEEP_RESEARCH_SOURCE_PROFILE;
  return typeof envProfile === 'string' && SOURCE_PROFILES.has(envProfile)
    ? envProfile
    : DEFAULT_SOURCE_PROFILE;
}

function normalizeDomainEntry(value, field) {
  if (typeof value !== 'string') {
    const error = new Error(`${field} entries must be domains.`);
    error.statusCode = 400;
    throw error;
  }

  const trimmed = value.trim().toLowerCase();
  if (!trimmed) {
    return null;
  }

  let domain = trimmed;
  try {
    const url = domain.includes('://') ? new URL(domain) : new URL(`https://${domain}`);
    domain = url.hostname.toLowerCase();
  } catch {
    domain = trimmed.split('/')[0].split(':')[0].toLowerCase();
  }
  domain = domain.replace(/^\.+|\.+$/g, '');

  if (!DOMAIN_FILTER_PATTERN.test(domain)) {
    const error = new Error(
      `${field} entries must be plain public domains, for example canada.ca.`,
    );
    error.statusCode = 400;
    throw error;
  }

  return domain;
}

function normalizeDomainList(value, field) {
  if (value === undefined) {
    return [];
  }

  if (!Array.isArray(value)) {
    const error = new Error(`${field} must be a list of domains.`);
    error.statusCode = 400;
    throw error;
  }

  const domains = [];
  const seen = new Set();
  for (const entry of value) {
    const domain = normalizeDomainEntry(entry, field);
    if (!domain || seen.has(domain)) {
      continue;
    }
    seen.add(domain);
    domains.push(domain);
  }

  if (domains.length > MAX_DOMAIN_FILTER_ENTRIES) {
    const error = new Error(`${field} supports up to ${MAX_DOMAIN_FILTER_ENTRIES} domains.`);
    error.statusCode = 400;
    throw error;
  }

  return domains;
}

function parseDomainEnvList(value, field) {
  if (value === undefined || value === null || value === '') {
    return [];
  }

  if (Array.isArray(value)) {
    return normalizeDomainList(value, field);
  }

  if (typeof value !== 'string') {
    const error = new Error(`${field} must be a list of domains.`);
    error.statusCode = 400;
    throw error;
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return [];
  }

  if (trimmed.startsWith('[')) {
    try {
      return normalizeDomainList(JSON.parse(trimmed), field);
    } catch (error) {
      const parseError = new Error(`${field} must be a valid list of domains.`);
      parseError.statusCode = error?.statusCode || 400;
      throw parseError;
    }
  }

  return normalizeDomainList(trimmed.split(/[\n,]+/), field);
}

function buildDomainFilters(allowedDomains, blockedDomains) {
  if (!allowedDomains.length && !blockedDomains.length) {
    return undefined;
  }

  return {
    ...(allowedDomains.length ? { allowed_domains: allowedDomains } : {}),
    ...(blockedDomains.length ? { blocked_domains: blockedDomains } : {}),
  };
}

function assertNoDomainFilterOverlap(allowedDomains, blockedDomains) {
  const blockedSet = new Set(blockedDomains);
  const overlap = allowedDomains.find((domain) => blockedSet.has(domain));
  if (overlap) {
    const error = new Error(`${overlap} cannot be both allowed and blocked.`);
    error.statusCode = 400;
    throw error;
  }
}

function dedupeDomains(domains) {
  return [...new Set(domains)];
}

function isDomainWithinAllowedDomain(domain, allowedDomain) {
  return domain === allowedDomain || domain.endsWith(`.${allowedDomain}`);
}

function getSourceDomain(source) {
  const url = typeof source?.url === 'string' ? source.url.trim() : '';
  if (!url) {
    return '';
  }

  try {
    return new URL(url).hostname.toLowerCase().replace(/^\.+|\.+$/g, '');
  } catch {
    try {
      return new URL(`https://${url}`).hostname.toLowerCase().replace(/^\.+|\.+$/g, '');
    } catch {
      return '';
    }
  }
}

function normalizePolicyDomains(domains) {
  if (!Array.isArray(domains)) {
    return [];
  }

  return domains
    .filter((domain) => typeof domain === 'string' && domain.trim())
    .map((domain) => domain.trim().toLowerCase());
}

function isSourceAllowedByDomainPolicy(source, sourcePolicy = {}) {
  const allowedDomains = normalizePolicyDomains(sourcePolicy.allowed_domains);
  const blockedDomains = normalizePolicyDomains(sourcePolicy.blocked_domains);
  if (!allowedDomains.length && !blockedDomains.length) {
    return true;
  }

  const domain = getSourceDomain(source);
  if (!domain) {
    return false;
  }
  if (blockedDomains.some((blockedDomain) => isDomainWithinAllowedDomain(domain, blockedDomain))) {
    return false;
  }

  return (
    !allowedDomains.length ||
    allowedDomains.some((allowedDomain) => isDomainWithinAllowedDomain(domain, allowedDomain))
  );
}

function splitSourcesByDomainPolicy(sources = [], sourcePolicy = {}) {
  const acceptedSources = [];
  const rejectedSources = [];
  for (const source of sources) {
    if (isSourceAllowedByDomainPolicy(source, sourcePolicy)) {
      acceptedSources.push(source);
    } else {
      rejectedSources.push(source);
    }
  }

  return { acceptedSources, rejectedSources };
}

function resolveAllowedDomains(adminAllowedDomains, requestedAllowedDomains) {
  if (!adminAllowedDomains.length) {
    return requestedAllowedDomains;
  }

  if (!requestedAllowedDomains.length) {
    return adminAllowedDomains;
  }

  const narrowedDomains = requestedAllowedDomains.filter((domain) =>
    adminAllowedDomains.some((allowedDomain) => isDomainWithinAllowedDomain(domain, allowedDomain)),
  );
  if (!narrowedDomains.length) {
    const error = new Error(
      'Requested allowedDomains must be within admin-configured Deep Research allowed domains.',
    );
    error.statusCode = 400;
    throw error;
  }

  return narrowedDomains;
}

function resolveDeepResearchDomainPolicy({
  requestedAllowedDomains,
  requestedBlockedDomains,
  env,
}) {
  const adminAllowedDomains = parseDomainEnvList(
    env?.DEEP_RESEARCH_ALLOWED_DOMAINS,
    'allowedDomains',
  );
  const adminBlockedDomains = parseDomainEnvList(
    env?.DEEP_RESEARCH_BLOCKED_DOMAINS,
    'blockedDomains',
  );
  const clientAllowedDomains = normalizeDomainList(requestedAllowedDomains, 'allowedDomains');
  const clientBlockedDomains = normalizeDomainList(requestedBlockedDomains, 'blockedDomains');
  const allowedDomains = resolveAllowedDomains(adminAllowedDomains, clientAllowedDomains);
  const blockedDomains = dedupeDomains([...adminBlockedDomains, ...clientBlockedDomains]);

  assertNoDomainFilterOverlap(allowedDomains, blockedDomains);

  return { allowedDomains, blockedDomains };
}

function resolveIncludeWeb(requestedIncludeWeb) {
  return requestedIncludeWeb !== false;
}

function normalizeClassificationValue(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
}

function resolveResearchKind(body = {}) {
  const requestedKind = body?.deepResearch?.researchKind || body?.researchKind;
  return requestedKind === RESEARCH_KIND_PROTECTED_B_SOURCES
    ? RESEARCH_KIND_PROTECTED_B_SOURCES
    : RESEARCH_KIND_UNCLASSIFIED_WEB;
}

function isProtectedBSourceAnalysisKind(researchKind) {
  return researchKind === RESEARCH_KIND_PROTECTED_B_SOURCES;
}

function isProtectedBSourceAnalysisPayload(payload = {}) {
  return isProtectedBSourceAnalysisKind(payload.research_kind);
}

function createProtectedBKnowledgeBaseUnavailableError() {
  const error = new Error('Protected B knowledge-base content is currently unavailable.');
  error.statusCode = 503;
  error.code = PROTECTED_B_KB_UNAVAILABLE_CODE;
  return error;
}

function resolveRequestClassification(body, conversation) {
  return normalizeClassificationValue(
    body?.dataClassification ||
      body?.classification ||
      body?.classificationMode ||
      conversation?.dataClassification ||
      conversation?.classification ||
      '',
  );
}

function assertAllowedClassification(body, conversation) {
  const classification = resolveRequestClassification(body, conversation);
  // A persisted Protected B conversation stays Protected B whatever the request claims; this
  // classification also selects the guardrail evaluator.
  const conversationClassification = resolveRequestClassification({}, conversation);
  const researchKind = resolveResearchKind(body);
  const isProtectedBSourceAnalysis = isProtectedBSourceAnalysisKind(researchKind);

  if (
    (classification.includes('protected_b') ||
      conversationClassification.includes('protected_b')) &&
    !isProtectedBSourceAnalysis
  ) {
    const error = new Error('Deep Research is only available for Unclassified conversations.');
    error.statusCode = 403;
    throw error;
  }

  if (isProtectedBSourceAnalysis && !classification.includes('protected_b')) {
    const error = new Error('Source Analysis is only available for Protected B conversations.');
    error.statusCode = 403;
    throw error;
  }
}

function assertSelectedSourceScope({ includeWeb, sources }) {
  if (includeWeb || (Array.isArray(sources) && sources.length > 0)) {
    return;
  }

  const error = new Error(
    'Deep Research needs web search or at least one selected file/knowledge-base source.',
  );
  error.statusCode = 400;
  throw error;
}

function assertProtectedBSourceAnalysisRequest({ body = {}, workerPayload }) {
  const requestedIncludeWeb = body?.deepResearch?.includeWeb;
  if (requestedIncludeWeb === true || workerPayload?.include_web === true) {
    const error = new Error('Source Analysis cannot use web search.');
    error.statusCode = 400;
    throw error;
  }

  const hasWebSource = (workerPayload?.sources ?? []).some(
    (source) => source?.type === 'web' || typeof source?.url === 'string',
  );
  if (hasWebSource) {
    const error = new Error('Source Analysis can only use selected files and knowledge bases.');
    error.statusCode = 400;
    throw error;
  }

  if (!Array.isArray(workerPayload?.sources) || workerPayload.sources.length === 0) {
    const error = new Error(
      'Source Analysis needs at least one approved Protected B file or knowledge base.',
    );
    error.statusCode = 400;
    throw error;
  }
}

function normalizeDeepResearchClarification(clarification) {
  if (!clarification || typeof clarification !== 'object') {
    return undefined;
  }

  const originalQuery =
    typeof clarification.originalQuery === 'string' ? clarification.originalQuery.trim() : '';
  const refinedPrompt =
    typeof clarification.refinedPrompt === 'string' ? clarification.refinedPrompt.trim() : '';
  const answers = Array.isArray(clarification.answers)
    ? clarification.answers
        .slice(0, 6)
        .map((answer) => ({
          ...(typeof answer?.id === 'string' ? { id: answer.id.slice(0, 80) } : {}),
          ...(typeof answer?.question === 'string'
            ? { question: answer.question.slice(0, 400) }
            : {}),
          ...(typeof answer?.answer === 'string' ? { answer: answer.answer.slice(0, 1000) } : {}),
          ...(typeof answer?.defaulted === 'boolean' ? { defaulted: answer.defaulted } : {}),
        }))
        .filter((answer) => answer.answer)
    : [];

  if (!originalQuery && !refinedPrompt && answers.length === 0) {
    return undefined;
  }

  return {
    ...(originalQuery ? { originalQuery } : {}),
    ...(refinedPrompt ? { refinedPrompt } : {}),
    ...(answers.length > 0 ? { answers } : {}),
    ...(typeof clarification.defaultsApplied === 'boolean'
      ? { defaultsApplied: clarification.defaultsApplied }
      : {}),
  };
}

function normalizeFileSources(files = []) {
  if (!Array.isArray(files)) {
    return [];
  }

  return files
    .filter((file) => file && typeof file.file_id === 'string')
    .map((file) => ({
      id: file.file_id,
      type: 'file',
      title: file.filename || file.filepath || file.file_id,
      file_id: file.file_id,
      metadata: {
        filepath: file.filepath,
        mimeType: file.type,
      },
    }));
}

function normalizeKnowledgeBaseSources(kbAttachments = []) {
  if (!Array.isArray(kbAttachments)) {
    return [];
  }

  return [...new Set(kbAttachments.filter((id) => typeof id === 'string' && id.trim()))].map(
    (id) => ({
      id,
      type: 'knowledge_base',
      title: id,
      knowledge_base_id: id,
    }),
  );
}

function getSourceKey(source) {
  return source?.file_id || source?.knowledge_base_id || source?.id;
}

function limitSourceContent(value, limit = SELECTED_SOURCE_CONTENT_LIMIT) {
  const text = compactWhitespace(value);
  return text.length > limit ? `${text.slice(0, limit - 3).trimEnd()}...` : text;
}

function getResolvedFileClassification(file) {
  return {
    detectedClassification:
      file?.metadata?.detectedClassification ?? file?.detectedClassification ?? null,
    classificationAccess: file?.metadata?.classificationAccess ?? file?.classificationAccess,
    chatClassification: file?.metadata?.chatClassification ?? file?.chatClassification ?? null,
  };
}

function isApprovedProtectedBFile(file) {
  const classification = getResolvedFileClassification(file);
  const detectedClassification = normalizeClassificationValue(
    classification.detectedClassification,
  );
  const detectedClassificationAllowed =
    !detectedClassification ||
    detectedClassification === 'unclassified' ||
    detectedClassification === 'protected_a' ||
    detectedClassification === 'protected_b';

  return (
    normalizeClassificationValue(classification.chatClassification) === 'protected_b' &&
    detectedClassificationAllowed &&
    classification.classificationAccess === true
  );
}

function isProtectedBFile(file) {
  const classification = getResolvedFileClassification(file);
  return (
    normalizeClassificationValue(classification.chatClassification) === 'protected_b' ||
    normalizeClassificationValue(classification.detectedClassification) === 'protected_b'
  );
}

function assertSelectedFileSourceRestriction({ files, sourceRestriction }) {
  const selectedFiles = files ?? [];
  if (sourceRestriction === 'protected_b_only') {
    return selectedFiles;
  }

  const protectedBFile = selectedFiles.find(isProtectedBFile);
  if (!protectedBFile) {
    return selectedFiles;
  }

  const error = new Error('Protected B files can only be used with Source Analysis.');
  error.statusCode = 403;
  throw error;
}

function mergeResolvedFileSource(source, file) {
  const classification = getResolvedFileClassification(file);
  return {
    ...source,
    title: file?.filename || source.title,
    ...(file?.text ? { content: limitSourceContent(file.text) } : {}),
    metadata: {
      ...(source.metadata ?? {}),
      filepath: file?.filepath ?? source.metadata?.filepath,
      mimeType: file?.type ?? source.metadata?.mimeType,
      detectedClassification: classification.detectedClassification,
      classificationAccess: classification.classificationAccess,
      chatClassification: classification.chatClassification,
    },
  };
}

function isLocalTextLikeFile(file) {
  const type = String(file?.type || file?.metadata?.mimeType || '').toLowerCase();
  if (type.startsWith('text/')) {
    return true;
  }

  const filepath = String(file?.filepath || '');
  const filename = String(file?.filename || '');
  return (
    TEXT_LIKE_FILE_EXTENSION_REGEX.test(filepath) || TEXT_LIKE_FILE_EXTENSION_REGEX.test(filename)
  );
}

async function readTextFromStream(stream, limit = SELECTED_SOURCE_CONTENT_LIMIT) {
  let text = '';
  for await (const chunk of stream) {
    text += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    if (text.length >= limit) {
      return limitSourceContent(text, limit);
    }
  }
  return limitSourceContent(text, limit);
}

async function readLocalTextSource({ req, file, getLocalFileTextFn }) {
  if (!req || !file?.filepath || !isLocalTextLikeFile(file)) {
    return null;
  }

  if (getLocalFileTextFn) {
    return getLocalFileTextFn({ req, file, limit: SELECTED_SOURCE_CONTENT_LIMIT });
  }

  const { getLocalFileStream } = require('~/server/services/Files/Local/crud');
  const stream = await getLocalFileStream(req, file.filepath);
  return readTextFromStream(stream);
}

async function mergeResolvedFileSourceWithContent({ req, source, file, getLocalFileTextFn }) {
  if (!file) {
    return source;
  }
  if (file.text) {
    return mergeResolvedFileSource(source, file);
  }

  const text = await readLocalTextSource({ req, file, getLocalFileTextFn });
  return mergeResolvedFileSource(source, text ? { ...file, text } : file);
}

function isKnowledgeBaseRecordId(value) {
  return /^[a-f0-9]{24}$/i.test(String(value || ''));
}

function normalizeKnowledgeBaseRecordId(record) {
  return String(record?._id?.toString?.() ?? record?._id ?? '');
}

function getProtectedBKnowledgeBaseQuery(kbIds) {
  const recordIds = kbIds.filter(isKnowledgeBaseRecordId);
  const lookupFilters = [{ kbId: { $in: kbIds } }];
  if (recordIds.length > 0) {
    lookupFilters.push({ _id: { $in: recordIds } });
  }

  return {
    $and: [
      { $or: lookupFilters },
      buildKnowledgeBaseClassificationAccessFilter('protected_b'),
      { $or: [{ isVisible: true }, { isVisible: { $exists: false } }] },
    ],
  };
}

function indexProtectedBKnowledgeBases(records = []) {
  const byId = new Map();
  const byKbId = new Map();
  records.forEach((record) => {
    const recordId = normalizeKnowledgeBaseRecordId(record);
    const kbId = typeof record?.kbId === 'string' ? record.kbId : '';
    if (recordId) {
      byId.set(recordId, record);
    }
    if (kbId) {
      byKbId.set(kbId, record);
    }
  });
  return { byId, byKbId };
}

function mergeResolvedKnowledgeBaseSource(source, record) {
  const recordId = normalizeKnowledgeBaseRecordId(record);
  const sourceKey = getSourceKey(source);
  let selectedKnowledgeBaseId = record?.kbId || source.knowledge_base_id;
  if (isKnowledgeBaseRecordId(sourceKey)) {
    selectedKnowledgeBaseId = sourceKey;
  }
  if (typeof source?.knowledge_base_id === 'string' && source.knowledge_base_id.trim()) {
    selectedKnowledgeBaseId = source.knowledge_base_id.trim();
  }
  return {
    ...source,
    title: record?.displayNameEn || record?.displayNameFr || record?.kbId || source.title,
    knowledge_base_id: selectedKnowledgeBaseId,
    metadata: {
      ...(source.metadata ?? {}),
      recordId,
      kbId: record?.kbId,
      dataClassification: 'protected_b',
    },
  };
}

async function resolveFileSourceContent({
  sources = [],
  userId,
  req,
  sourceRestriction,
  getFilesFn,
  getLocalFileTextFn,
}) {
  const fileSources = sources.filter((source) => source.type === 'file' && source.file_id);
  if (!fileSources.length || !userId) {
    return sources;
  }

  const fileIds = [...new Set(fileSources.map((source) => source.file_id).filter(Boolean))];
  const getFilesImpl =
    getFilesFn ??
    ((...args) => {
      const { getFiles } = require('~/models');
      return getFiles(...args);
    });
  const files = await getFilesImpl(
    {
      user: userId,
      file_id: { $in: fileIds },
    },
    undefined,
    SELECTED_SOURCE_FILE_PROJECTION,
  );
  const selectedFiles = assertSelectedFileSourceRestriction({ files, sourceRestriction });
  const filesById = new Map(selectedFiles.map((file) => [file.file_id, file]));

  return Promise.all(
    sources.map((source) => {
      if (source.type !== 'file') {
        return source;
      }

      return mergeResolvedFileSourceWithContent({
        req,
        source,
        file: filesById.get(source.file_id),
        getLocalFileTextFn,
      });
    }),
  );
}

async function resolveProtectedBSourceAnalysisSources({
  sources = [],
  userId,
  getFilesFn,
  getKnowledgeBasesFn,
}) {
  const sourceList = Array.isArray(sources) ? sources : [];
  if (sourceList.length === 0) {
    const error = new Error(
      'Source Analysis needs at least one approved Protected B file or knowledge base.',
    );
    error.statusCode = 400;
    throw error;
  }

  const hasWebSource = sourceList.some(
    (source) => source?.type === 'web' || typeof source?.url === 'string',
  );
  if (hasWebSource) {
    const error = new Error('Source Analysis can only use selected files and knowledge bases.');
    error.statusCode = 400;
    throw error;
  }

  const fileIds = [
    ...new Set(
      sourceList
        .filter((source) => source?.type === 'file' && source.file_id)
        .map((source) => source.file_id),
    ),
  ];
  const kbIds = [
    ...new Set(
      sourceList
        .filter((source) => source?.type === 'knowledge_base' && getSourceKey(source))
        .map(getSourceKey),
    ),
  ];

  if (fileIds.length > 0 && !userId) {
    const error = new Error('Source Analysis could not verify selected Protected B files.');
    error.statusCode = 403;
    throw error;
  }

  const getFilesImpl =
    getFilesFn ??
    ((...args) => {
      const { getFiles } = require('~/models');
      return getFiles(...args);
    });
  const getKnowledgeBasesImpl =
    getKnowledgeBasesFn ??
    ((query, projection) => {
      const KnowledgeBaseDisplayName = require('~/models/KnowledgeBaseDisplayName');
      return KnowledgeBaseDisplayName.find(query).select(projection).lean();
    });

  const files =
    fileIds.length > 0
      ? await getFilesImpl(
          {
            user: userId,
            file_id: { $in: fileIds },
          },
          undefined,
          SELECTED_SOURCE_FILE_PROJECTION,
        )
      : [];
  const filesById = new Map(files.map((file) => [file.file_id, file]));
  const missingFileId = fileIds.find((fileId) => !filesById.has(fileId));
  if (missingFileId) {
    const error = new Error('Source Analysis could not access one of the selected files.');
    error.statusCode = 403;
    throw error;
  }

  const unapprovedFile = files.find((file) => !isApprovedProtectedBFile(file));
  if (unapprovedFile) {
    const error = new Error('Source Analysis can only use approved Protected B files.');
    error.statusCode = 403;
    throw error;
  }

  const knowledgeBases =
    kbIds.length > 0
      ? await getKnowledgeBasesImpl(
          getProtectedBKnowledgeBaseQuery(kbIds),
          '_id kbId displayNameEn displayNameFr dataClassification',
        )
      : [];
  const { byId: knowledgeBasesById, byKbId: knowledgeBasesByKbId } =
    indexProtectedBKnowledgeBases(knowledgeBases);
  const missingKnowledgeBaseId = kbIds.find((kbId) =>
    isKnowledgeBaseRecordId(kbId) ? !knowledgeBasesById.has(kbId) : !knowledgeBasesByKbId.has(kbId),
  );
  if (missingKnowledgeBaseId) {
    const error = new Error('Source Analysis can only use approved Protected B knowledge bases.');
    error.statusCode = 403;
    throw error;
  }

  return sourceList.map((source) => {
    if (source.type === 'file') {
      return mergeResolvedFileSource(source, filesById.get(source.file_id));
    }
    if (source.type !== 'knowledge_base') {
      return source;
    }
    const sourceKey = getSourceKey(source);
    const record = isKnowledgeBaseRecordId(sourceKey)
      ? knowledgeBasesById.get(sourceKey)
      : knowledgeBasesByKbId.get(sourceKey);
    return mergeResolvedKnowledgeBaseSource(source, record);
  });
}

async function resolveKnowledgeBaseSourceContent({
  req,
  sources = [],
  query,
  modelKey,
  sourceRestriction,
  billingContext,
  queryKnowledgeBaseAnswersFn,
}) {
  const kbSources = sources.filter(
    (source) => source.type === 'knowledge_base' && getSourceKey(source),
  );
  if (!kbSources.length) {
    return sources;
  }

  const kbIds = [...new Set(kbSources.map(getSourceKey).filter(Boolean))];
  const queryKnowledgeBaseAnswersImpl =
    queryKnowledgeBaseAnswersFn ??
    ((...args) => {
      const { queryKnowledgeBaseAnswers } = require('~/server/services/knowledgeBases/rag');
      return queryKnowledgeBaseAnswers(...args);
    });
  const responses = await queryKnowledgeBaseAnswersImpl({
    req,
    query,
    kbIds,
    messages: [],
    modelKey,
    sourceRestriction,
    billingContext,
  });
  const responseById = new Map();
  responses.forEach((response) => {
    if (response.kbId) {
      responseById.set(response.kbId, response);
    }
    if (response.recordId) {
      responseById.set(response.recordId, response);
    }
  });

  const requiresCompleteProtectedBContent =
    sourceRestriction === 'protected_b_only' ||
    resolveRequestClassification(req?.body).includes('protected_b');
  if (
    requiresCompleteProtectedBContent &&
    kbSources.some((source) => {
      const response = responseById.get(getSourceKey(source));
      return typeof response?.answer !== 'string' || response.answer.trim() === '';
    })
  ) {
    throw createProtectedBKnowledgeBaseUnavailableError();
  }

  return sources.map((source) => {
    if (source.type !== 'knowledge_base') {
      return source;
    }

    const response = responseById.get(getSourceKey(source));
    if (!response?.answer) {
      return source;
    }

    return {
      ...source,
      title: response.kbId || source.title,
      content: limitSourceContent(response.answer),
      snippet: limitSourceContent(response.answer, 500),
      metadata: {
        ...(source.metadata ?? {}),
        recordId: response.recordId,
        sourceLinks: response.sourceLinks,
        sources: response.sources,
      },
    };
  });
}

async function enrichSelectedSourceContent({
  req,
  sources = [],
  query,
  modelKey,
  sourceRestriction = 'unclassified_only',
  billingContext,
  getFilesFn,
  queryKnowledgeBaseAnswersFn,
}) {
  const withFileContent = await resolveFileSourceContent({
    sources,
    userId: req?.user?.id,
    req,
    sourceRestriction,
    getFilesFn,
  });
  return await resolveKnowledgeBaseSourceContent({
    req,
    sources: withFileContent,
    query,
    modelKey,
    sourceRestriction,
    billingContext,
    queryKnowledgeBaseAnswersFn,
  });
}

function buildWorkerRequest({
  body,
  conversationId,
  messageId,
  userId,
  searchProvider,
  researchMode,
  reportDepth,
  sourceProfile,
  includeWeb,
  env = process.env,
}) {
  const researchKind = resolveResearchKind(body);
  const protectedBSourceAnalysis = isProtectedBSourceAnalysisKind(researchKind);
  const selectedSources = [
    ...normalizeFileSources(body.files),
    ...normalizeKnowledgeBaseSources(body.kbAttachments || body.knowledgeBases),
  ];
  const resolvedResearchMode = researchMode ?? resolveResearchMode(body.deepResearch?.mode);
  const resolvedSourceProfile =
    sourceProfile ?? resolveSourceProfile(body.deepResearch?.sourceProfile);
  const { allowedDomains, blockedDomains } = resolveDeepResearchDomainPolicy({
    requestedAllowedDomains: body.deepResearch?.allowedDomains,
    requestedBlockedDomains: body.deepResearch?.blockedDomains,
    env,
  });
  const domainFilters = buildDomainFilters(allowedDomains, blockedDomains);
  const resolvedReportDepth =
    reportDepth ??
    resolveReportDepth(
      body.deepResearch?.reportDepth ?? MODE_TO_REPORT_DEPTH[resolvedResearchMode],
    );
  const clarification = normalizeDeepResearchClarification(body.deepResearch?.clarification);
  const originalQuery = clarification?.originalQuery || body.text || '';
  const query = clarification?.refinedPrompt || body.text || '';
  const searchContextSize =
    MODE_TO_SEARCH_CONTEXT_SIZE[resolvedResearchMode] ??
    MODE_TO_SEARCH_CONTEXT_SIZE[DEFAULT_RESEARCH_MODE];

  return {
    run_id: conversationId,
    user_id: userId,
    query,
    original_query: originalQuery,
    clarification,
    message_id: messageId,
    conversation_id: conversationId,
    search_provider: searchProvider,
    research_kind: researchKind,
    classification: protectedBSourceAnalysis ? 'protected_b' : 'unclassified',
    include_web: protectedBSourceAnalysis
      ? false
      : resolveIncludeWeb(includeWeb ?? body.deepResearch?.includeWeb),
    mode: resolvedResearchMode,
    report_depth: resolvedReportDepth,
    source_profile: resolvedSourceProfile,
    source_policy: {
      allowed_domains: allowedDomains,
      blocked_domains: blockedDomains,
    },
    web_search: {
      search_context_size: searchContextSize,
      ...(resolvedSourceProfile === 'canada_first'
        ? { user_location: { type: 'approximate', country: 'CA' } }
        : {}),
      ...(domainFilters ? { filters: domainFilters } : {}),
    },
    sources: selectedSources,
    azure: {
      summarization_model: process.env.DEEP_RESEARCH_SUMMARIZATION_MODEL,
      research_model: process.env.DEEP_RESEARCH_RESEARCH_MODEL,
      compression_model: process.env.DEEP_RESEARCH_COMPRESSION_MODEL,
      final_report_model: process.env.DEEP_RESEARCH_FINAL_REPORT_MODEL,
    },
    metadata: {
      research_kind: researchKind,
      classification: protectedBSourceAnalysis ? 'protected_b' : 'unclassified',
      source_profile: resolvedSourceProfile,
      source_policy: {
        allowed_domains: allowedDomains,
        blocked_domains: blockedDomains,
      },
      mode: resolvedResearchMode,
      web_search_provider: searchProvider,
      ...(clarification ? { clarification } : {}),
    },
  };
}

function getConfiguredAzureDeepResearchModel(env = process.env) {
  return (
    env.DEEP_RESEARCH_AZURE_MODEL ||
    env.AZURE_DEEP_RESEARCH_MODEL ||
    env.AZURE_DEEP_RESEARCH_DEPLOYMENT ||
    env.AZURE_OPENAI_DEEP_RESEARCH_DEPLOYMENT ||
    null
  );
}

function getExplicitAzureResponsesResearchModel(env = process.env) {
  return (
    env.DEEP_RESEARCH_AZURE_RESPONSES_MODEL ||
    env.AZURE_OPENAI_RESPONSES_MODEL ||
    env.AZURE_OPENAI_DEPLOYMENT ||
    env.AZURE_OPENAI_DEPLOYMENT_NAME ||
    env.AZGPT54_MODEL ||
    env.AZGPT54_DEPLOY_NAME ||
    env.AZGPT54_DEPLY_NAME ||
    null
  );
}

function getAzureModelNames(appConfig) {
  const azureOpenAI = appConfig?.endpoints?.azureOpenAI;
  if (Array.isArray(azureOpenAI?.modelNames)) {
    return azureOpenAI.modelNames;
  }

  if (isRecord(azureOpenAI?.modelGroupMap)) {
    return Object.keys(azureOpenAI.modelGroupMap);
  }

  return [];
}

function resolveMappedAzureConfig({
  appConfig,
  env = process.env,
  preferredModel,
  allowConfiguredModelFallback = true,
} = {}) {
  const azureOpenAI = appConfig?.endpoints?.azureOpenAI;
  if (!isRecord(azureOpenAI?.modelGroupMap) || !isRecord(azureOpenAI?.groupMap)) {
    return null;
  }

  const modelNames = getAzureModelNames(appConfig);
  const candidates = [preferredModel, ...(allowConfiguredModelFallback ? modelNames : [])].filter(
    (modelName, index, all) =>
      typeof modelName === 'string' && modelName && all.indexOf(modelName) === index,
  );

  for (const modelName of candidates) {
    try {
      const { azureOptions, baseURL, headers, authType } = mapModelToAzureConfig({
        modelName,
        modelGroupMap: azureOpenAI.modelGroupMap,
        groupMap: azureOpenAI.groupMap,
      });
      const resolvedBaseURL = normalizeAzureResponsesBaseURL({
        baseURL,
        instanceName: azureOptions.azureOpenAIApiInstanceName,
        env,
      });
      const groupName = azureOpenAI.modelGroupMap[modelName]?.group;
      const group = azureOpenAI.groupMap[groupName];
      const modelConfig = group?.models?.[modelName];
      const configuredDeploymentName = resolveConfiguredValue(
        isRecord(modelConfig)
          ? modelConfig.deploymentName || group?.deploymentName
          : group?.deploymentName,
        env,
      );
      if (
        (azureOptions.azureOpenAIApiKey ||
          authType === 'managedIdentity' ||
          authType === 'azureCli') &&
        resolvedBaseURL
      ) {
        return {
          authType,
          apiKey: azureOptions.azureOpenAIApiKey,
          baseURL: resolvedBaseURL,
          modelName,
          deploymentName:
            azureOptions.azureOpenAIApiDeploymentName || configuredDeploymentName || modelName,
          additionalHeaders: headers,
        };
      }
    } catch (error) {
      const candidateGroup = azureOpenAI.groupMap[azureOpenAI.modelGroupMap[modelName]?.group];
      if (candidateGroup?.authType && candidateGroup.authType !== 'apiKey') {
        // An explicitly selected identity must not degrade into environment-key auth.
        throw error;
      }
      continue;
    }
  }

  return null;
}

function getGroupAzureResponsesResearchModel(group) {
  const groupModels = group?.models;
  if (isRecord(groupModels)) {
    const configuredModel = Object.entries(groupModels).find(([, enabled]) => enabled === true);
    if (configuredModel?.[0]) {
      return configuredModel[0];
    }
  }

  return null;
}

function getConfiguredAzureResponsesResearchModel({ appConfig, group, env = process.env } = {}) {
  const explicitModel = getExplicitAzureResponsesResearchModel(env);
  if (explicitModel) {
    return explicitModel;
  }

  const groupModel = getGroupAzureResponsesResearchModel(group);
  if (groupModel) {
    return groupModel;
  }

  const configuredModel = getAzureModelNames(appConfig)[0];
  if (configuredModel) {
    return configuredModel;
  }

  const memoryModel = appConfig?.memory?.agent?.model;
  if (typeof memoryModel === 'string' && memoryModel.trim()) {
    return memoryModel.trim();
  }

  return null;
}

function withTrailingSlash(url) {
  return url.pathname.endsWith('/') ? url.toString() : `${url.toString()}/`;
}

function normalizeAzureResponsesBaseURL({ baseURL, instanceName, env = process.env }) {
  const resolvedBaseURL = resolveConfiguredValue(baseURL, env);
  if (resolvedBaseURL) {
    try {
      const url = new URL(resolvedBaseURL);
      url.search = '';
      url.hash = '';
      if (isFoundryResponsesURL(url.toString()) || isFoundryResponsesURL(withTrailingSlash(url))) {
        return withTrailingSlash(url);
      }
      const deploymentIndex = url.pathname.indexOf('/openai/deployments/');
      if (deploymentIndex >= 0) {
        url.pathname = `${url.pathname.slice(0, deploymentIndex)}/openai/v1/`;
        return url.toString();
      }
      if (url.hostname.endsWith('.azure.com') && !url.pathname.includes('/openai/v1')) {
        url.pathname = `${url.pathname.replace(/\/$/, '')}/openai/v1/`;
        return url.toString();
      }
      return withTrailingSlash(url);
    } catch {
      return resolvedBaseURL.endsWith('/') ? resolvedBaseURL : `${resolvedBaseURL}/`;
    }
  }

  const resolvedInstanceName = resolveConfiguredValue(instanceName, env);
  if (!resolvedInstanceName) {
    return null;
  }

  const host = resolvedInstanceName.includes('.azure.com')
    ? resolvedInstanceName
    : `${resolvedInstanceName}.openai.azure.com`;
  return `https://${host}/openai/v1/`;
}

function getConfiguredAzureGroups(appConfig) {
  const groups = appConfig?.endpoints?.azureOpenAI?.groups;
  return Array.isArray(groups) ? groups : [];
}

function resolveAzureDeepResearchClientConfig({
  appConfig,
  env = process.env,
  preferResponsesModel = false,
  preferredModel,
  requirePreferredModel = false,
} = {}) {
  const explicitResponsesModel = preferredModel || getExplicitAzureResponsesResearchModel(env);
  const mappedAzureConfig = resolveMappedAzureConfig({
    appConfig,
    env,
    preferredModel: explicitResponsesModel,
    allowConfiguredModelFallback: !requirePreferredModel,
  });
  if (requirePreferredModel && !mappedAzureConfig) {
    const error = new Error('The assigned Deep Research model deployment is unavailable.');
    error.statusCode = 503;
    throw error;
  }
  const groups = getConfiguredAzureGroups(appConfig);
  const configuredGroup = groups.find((group) => {
    const apiKey = resolveConfiguredValue(group?.apiKey, env);
    const baseURL = normalizeAzureResponsesBaseURL({
      baseURL: group?.baseURL,
      instanceName: group?.instanceName,
      env,
    });
    return Boolean(
      (apiKey || group.authType === 'managedIdentity' || group.authType === 'azureCli') && baseURL,
    );
  });
  const authType = mappedAzureConfig ? mappedAzureConfig.authType : configuredGroup?.authType;
  const usesIdentity = authType === 'managedIdentity' || authType === 'azureCli';
  const apiKey = usesIdentity
    ? undefined
    : mappedAzureConfig?.apiKey ||
      resolveConfiguredValue(configuredGroup?.apiKey, env) ||
      env.AZURE_OPENAI_API_KEY ||
      env.AZURE_API_KEY ||
      env.AZGPT54_APIKEY;
  const baseURL =
    mappedAzureConfig?.baseURL ||
    normalizeAzureResponsesBaseURL({
      baseURL:
        configuredGroup?.baseURL ||
        env.AZURE_OPENAI_RESPONSES_BASE_URL ||
        env.AZURE_OPENAI_BASE_URL ||
        env.AZURE_OPENAI_BASEURL ||
        env.AZURE_OPENAI_ENDPOINT ||
        env.AZGPT54_BASEURL,
      instanceName:
        configuredGroup?.instanceName ||
        env.AZURE_OPENAI_API_INSTANCE_NAME ||
        env.AZURE_OPENAI_INSTANCE_NAME ||
        env.AZGPT54_INST_NAME,
      env,
    }) ||
    null;

  if ((!apiKey && !usesIdentity) || !baseURL) {
    const error = new Error('Azure Deep Research is not configured.');
    error.statusCode = 503;
    throw error;
  }

  const nativeDeepResearchModel =
    preferResponsesModel || preferredModel ? null : getConfiguredAzureDeepResearchModel(env);
  const responsesResearchModel = getConfiguredAzureResponsesResearchModel({
    appConfig,
    group: configuredGroup,
    env,
  });
  const model =
    (preferredModel && mappedAzureConfig?.deploymentName) ||
    nativeDeepResearchModel ||
    explicitResponsesModel ||
    responsesResearchModel;

  if (!model) {
    const error = new Error(
      'Azure Responses research model is not configured. Set DEEP_RESEARCH_AZURE_RESPONSES_MODEL or configure an Azure OpenAI model such as gpt-5.4.',
    );
    error.statusCode = 503;
    throw error;
  }

  return {
    authType,
    apiKey,
    baseURL,
    model,
    timeoutMs: getDeepResearchRequestTimeoutMs(env),
    engine: nativeDeepResearchModel
      ? AZURE_NATIVE_DEEP_RESEARCH_ENGINE
      : AZURE_RESPONSES_RESEARCH_ENGINE,
    nativeDeepResearchModel,
    defaultHeaders: {
      ...(isRecord(configuredGroup?.additionalHeaders) ? configuredGroup.additionalHeaders : {}),
      ...(isRecord(mappedAzureConfig?.additionalHeaders)
        ? mappedAzureConfig.additionalHeaders
        : {}),
      ...(!usesIdentity && { 'api-key': apiKey }),
    },
  };
}

function resolveProtectedBSourceAnalysisClientConfig({
  appConfig,
  env = process.env,
  preferredModel = PROTECTED_B_SOURCE_ANALYSIS_MODEL,
} = {}) {
  const mappedAzureConfig = resolveMappedAzureConfig({
    appConfig,
    env,
    preferredModel,
    allowConfiguredModelFallback: false,
  });
  if (!mappedAzureConfig) {
    const error = new Error(
      preferredModel === PROTECTED_B_SOURCE_ANALYSIS_MODEL
        ? 'Protected B Source Analysis requires a configured GPT-5.1 Azure deployment.'
        : 'The assigned Protected B Source Analysis model deployment is unavailable.',
    );
    error.statusCode = 503;
    throw error;
  }

  return {
    authType: mappedAzureConfig.authType,
    apiKey: mappedAzureConfig.apiKey,
    baseURL: mappedAzureConfig.baseURL,
    model: mappedAzureConfig.deploymentName,
    timeoutMs: getDeepResearchRequestTimeoutMs(env),
    engine: AZURE_RESPONSES_RESEARCH_ENGINE,
    nativeDeepResearchModel: null,
    defaultHeaders: {
      ...(isRecord(mappedAzureConfig.additionalHeaders) ? mappedAzureConfig.additionalHeaders : {}),
      ...(mappedAzureConfig.apiKey && { 'api-key': mappedAzureConfig.apiKey }),
    },
  };
}

function unwrapErrorCause(error, depth = 0) {
  if (!error || depth > 4) {
    return null;
  }

  const cause = error.cause;
  if (cause instanceof Error) {
    return cause;
  }
  if (isRecord(cause) && (cause.code || cause.message)) {
    return cause;
  }
  return null;
}

function formatDeepResearchErrorMessage(error) {
  return typeof error?.message === 'string' && error.message.trim()
    ? error.message.trim()
    : 'Deep Research failed.';
}

function serializeDeepResearchError(error) {
  const cause = unwrapErrorCause(error);
  return {
    name: error?.name,
    message: error?.message,
    status: error?.status,
    code: error?.code,
    cause: cause
      ? {
          name: cause.name,
          message: cause.message,
          code: cause.code,
        }
      : undefined,
  };
}

function buildAzureDeepResearchClientOptions(config, env = process.env) {
  const timeoutMs = Number.isFinite(config.timeoutMs)
    ? config.timeoutMs
    : getDeepResearchRequestTimeoutMs(env);
  const proxyDispatcher = getProxyDispatcher(env.PROXY);
  const identity =
    config.authType && config.authType !== 'apiKey'
      ? createFoundryIdentityAuth({ authType: config.authType, baseURL: config.baseURL })
      : undefined;
  const headers = new Headers(isRecord(config.defaultHeaders) ? config.defaultHeaders : undefined);
  if (identity) {
    headers.delete('api-key');
    headers.delete('authorization');
  }
  return {
    apiKey: config.apiKey,
    ...identity,
    baseURL: config.baseURL,
    timeout: timeoutMs,
    maxRetries: 1,
    fetchOptions: {
      headersTimeout: timeoutMs,
      bodyTimeout: timeoutMs,
      ...(proxyDispatcher ? { dispatcher: proxyDispatcher } : {}),
    },
    ...(isRecord(config.defaultHeaders) ? { defaultHeaders: Object.fromEntries(headers) } : {}),
  };
}

function createAzureDeepResearchClient(config, env = process.env) {
  return new OpenAI(buildAzureDeepResearchClientOptions(config, env));
}

function formatSelectedSourcesForAzurePrompt(sources = []) {
  const selectedSources = sources.filter((source) => source.type !== 'web');
  if (!selectedSources.length) {
    return '';
  }

  const sourceBlocks = selectedSources.map((source, index) => {
    const citationLabel = `[${index + 1}]`;
    const title = source.title || source.file_id || source.knowledge_base_id || source.id;
    const content = source.content
      ? `Extracted content:\n${source.content}`
      : 'No extracted text was available; use only the source metadata.';
    return `${citationLabel} ${title}\nCitation label: ${citationLabel}\nType: ${source.type}\nIdentifier: ${
      source.file_id || source.knowledge_base_id || source.id
    }\n${content}`;
  });

  return `\n\nSelected Nova file and knowledge-base sources:\n\n${sourceBlocks.join('\n\n')}`;
}

function buildProtectedBSourceAnalysisInput(payload) {
  return [
    `Source Analysis question:\n${payload.query}`,
    'This is a Protected B source-restricted analysis run.',
    'Use only the selected Nova Protected B file and knowledge-base context below.',
    'Do not search the web, fetch public pages, open external URLs, use public-source assumptions, or ask for additional public information.',
    'If the selected sources are incomplete or insufficient, state that limitation clearly instead of filling gaps from general knowledge.',
    'Use only the bracketed citation labels assigned to the selected sources below, such as [1] and [2].',
    'Every substantive finding, evidence bullet, limitation, and answer should include at least one bracketed citation label.',
    'Do not write filename-only source lines such as "Sources: filename.md"; write "Sources: [1]" or "Sources: [1], [2]".',
    'End with a "## Source References" Markdown table with columns Citation, Source, Type, and Identifier.',
    'Produce a cited Markdown report with concise findings, key evidence, limitations, and source references.',
    formatSelectedSourcesForAzurePrompt(payload.sources),
  ]
    .filter(Boolean)
    .join('\n\n');
}

function buildAzureDeepResearchInput(payload, engine = AZURE_RESPONSES_RESEARCH_ENGINE) {
  if (isProtectedBSourceAnalysisPayload(payload)) {
    return buildProtectedBSourceAnalysisInput(payload);
  }

  const allowedDomains = Array.isArray(payload.source_policy?.allowed_domains)
    ? payload.source_policy.allowed_domains
    : [];
  const blockedDomains = Array.isArray(payload.source_policy?.blocked_domains)
    ? payload.source_policy.blocked_domains
    : [];
  const sourceProfile =
    payload.source_profile === 'canada_first'
      ? 'Prioritize official Government of Canada, gc.ca, canada.ca, and Canadian public-sector sources when they are relevant. Use broader credible sources when official Canadian sources are insufficient.'
      : 'Use broad, credible web sources and prefer authoritative primary sources where possible.';
  const webInstruction =
    payload.include_web === false
      ? 'Web search is disabled for this run. Use only the selected Nova file and knowledge-base context below.'
      : 'Use web search for current public Unclassified source discovery and cite source URLs inline.';
  const domainPolicyInstruction = [
    allowedDomains.length
      ? `Azure web search is restricted to these allowed domains: ${allowedDomains.join(', ')}. Use broader public sources only if this policy is empty.`
      : '',
    blockedDomains.length
      ? `Do not use or cite these blocked domains: ${blockedDomains.join(', ')}.`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  return [
    `Research question:\n${payload.query}`,
    `Mode: ${payload.mode}. Report depth: ${payload.report_depth}.`,
    `Source profile: ${payload.source_profile}. ${sourceProfile}`,
    webInstruction,
    domainPolicyInstruction,
    engine === AZURE_RESPONSES_RESEARCH_ENGINE
      ? 'Use a Nova-managed Deep Research workflow: search, compare sources, synthesize evidence, and produce the final report in this response using the available Azure Responses tools.'
      : 'Use Azure native Deep Research behavior where available.',
    'Produce a cited Markdown report with concise findings, key evidence, limitations, and source links. Do not include Protected B or classified assumptions.',
    formatSelectedSourcesForAzurePrompt(payload.sources),
  ]
    .filter(Boolean)
    .join('\n\n');
}

function getAzureDeepResearchMaxToolCalls(env = process.env) {
  const value = Number(env.DEEP_RESEARCH_MAX_TOOL_CALLS);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function buildAzureWebSearchTool(payload) {
  const webSearch = isRecord(payload?.web_search) ? payload.web_search : {};
  const tool = { type: 'web_search' };
  if (
    webSearch.search_context_size === 'low' ||
    webSearch.search_context_size === 'medium' ||
    webSearch.search_context_size === 'high'
  ) {
    tool.search_context_size = webSearch.search_context_size;
  }

  if (isRecord(webSearch.user_location) && webSearch.user_location.type === 'approximate') {
    tool.user_location = {
      type: 'approximate',
      ...(typeof webSearch.user_location.country === 'string'
        ? { country: webSearch.user_location.country }
        : {}),
    };
  }

  if (isRecord(webSearch.filters)) {
    const allowedDomains = Array.isArray(webSearch.filters.allowed_domains)
      ? webSearch.filters.allowed_domains.filter((domain) => typeof domain === 'string' && domain)
      : [];
    const blockedDomains = Array.isArray(webSearch.filters.blocked_domains)
      ? webSearch.filters.blocked_domains.filter((domain) => typeof domain === 'string' && domain)
      : [];
    if (allowedDomains.length || blockedDomains.length) {
      tool.filters = {
        ...(allowedDomains.length ? { allowed_domains: allowedDomains } : {}),
        ...(blockedDomains.length ? { blocked_domains: blockedDomains } : {}),
      };
    }
  }

  return tool;
}

function buildAzureDeepResearchRequest({
  payload,
  env = process.env,
  model,
  engine = AZURE_RESPONSES_RESEARCH_ENGINE,
  preset,
}) {
  const tools = [];
  const isProtectedBSourceAnalysis = isProtectedBSourceAnalysisPayload(payload);
  if (!isProtectedBSourceAnalysis && payload.include_web !== false) {
    tools.push(buildAzureWebSearchTool(payload));
  }
  const maxToolCalls = getAzureDeepResearchMaxToolCalls(env);
  const background = resolveAzureBackgroundMode(engine, env);
  return {
    model,
    input: buildAzureDeepResearchInput(payload, engine),
    tools,
    ...(background ? { background: true, store: true } : {}),
    ...(maxToolCalls ? { max_tool_calls: maxToolCalls } : {}),
    ...(preset?.reasoningEffort && preset.reasoningEffort !== 'auto'
      ? { reasoning: { effort: preset.reasoningEffort } }
      : {}),
    ...(preset?.verbosity && preset.verbosity !== 'auto'
      ? { text: { verbosity: preset.verbosity } }
      : {}),
  };
}

function getAzureDeepResearchPollInterval(env = process.env) {
  return getSearchEnvNumber(
    env,
    'DEEP_RESEARCH_AZURE_POLL_INTERVAL_MS',
    DEFAULT_AZURE_DEEP_RESEARCH_POLL_INTERVAL_MS,
  );
}

function waitForAzureDeepResearchPoll(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('Deep Research was cancelled.'));
      return;
    }

    const timeout = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timeout);
        reject(new Error('Deep Research was cancelled.'));
      },
      { once: true },
    );
  });
}

async function cancelAzureDeepResearchResponse({ client, responseId }) {
  if (!responseId || typeof client.responses?.cancel !== 'function') {
    return null;
  }

  try {
    return await client.responses.cancel(responseId);
  } catch (error) {
    logger.warn('[DeepResearch] Failed to cancel Azure background response', error);
    return null;
  }
}

function getAzureResponseErrorMessage(response) {
  return (
    response?.error?.message ||
    response?.incomplete_details?.reason ||
    response?.last_error?.message ||
    `Azure Deep Research ended with status ${response?.status || 'unknown'}.`
  );
}

async function pollAzureDeepResearchResponse({
  client,
  response,
  env = process.env,
  signal,
  startedAt = Date.now(),
}) {
  let current = response;
  const timeoutMs = Number(env.DEEP_RESEARCH_REQUEST_TIMEOUT_MS || 900000);
  const intervalMs = getAzureDeepResearchPollInterval(env);
  const failedStatuses = new Set(['cancelled', 'canceled', 'expired', 'failed', 'incomplete']);

  while (current?.status !== 'completed') {
    if (failedStatuses.has(current?.status)) {
      const error = new Error(getAzureResponseErrorMessage(current));
      error.statusCode = 502;
      error.response = current;
      throw error;
    }
    if (Date.now() - startedAt > timeoutMs) {
      const error = new Error('Azure Deep Research timed out.');
      error.statusCode = 504;
      error.response = current;
      throw error;
    }
    if (!current?.id || typeof client.responses?.retrieve !== 'function') {
      const error = new Error('Azure Deep Research response polling is unavailable.');
      error.statusCode = 502;
      throw error;
    }

    await waitForAzureDeepResearchPoll(intervalMs, signal);
    current = await client.responses.retrieve(current.id, { signal, timeout: timeoutMs });
  }

  return current;
}

function walkResponseObject(value, visitor, visited = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) {
      walkResponseObject(item, visitor, visited);
    }
    return;
  }

  if (!isRecord(value) || visited.has(value) || Buffer.isBuffer(value)) {
    return;
  }
  visited.add(value);
  visitor(value);

  for (const nested of Object.values(value)) {
    if (Array.isArray(nested)) {
      for (const item of nested) {
        walkResponseObject(item, visitor, visited);
      }
      continue;
    }
    walkResponseObject(nested, visitor, visited);
  }
}

function extractAzureOutputText(response) {
  if (typeof response?.output_text === 'string' && response.output_text.trim()) {
    return response.output_text.trim();
  }

  const parts = [];
  walkResponseObject(response?.output ?? response, (value) => {
    if (
      (value.type === 'output_text' || value.type === 'text') &&
      typeof value.text === 'string' &&
      value.text.trim()
    ) {
      parts.push(value.text.trim());
    }
  });

  return parts.join('\n\n').trim();
}

function collectAzureUrlCitations(response) {
  const citations = [];
  walkResponseObject(response?.output ?? response, (value) => {
    if (typeof value.text !== 'string') {
      return;
    }

    if (Array.isArray(value.annotations)) {
      value.annotations.forEach((annotation) => {
        if (!isRecord(annotation) || annotation.type !== 'url_citation' || !annotation.url) {
          return;
        }
        const start = Number(annotation.start_index);
        const end = Number(annotation.end_index);
        const quote =
          Number.isInteger(start) && Number.isInteger(end) && end > start
            ? value.text.slice(start, end)
            : '';
        citations.push({
          url: annotation.url,
          title: annotation.title,
          quote,
        });
      });
    }

    collectTextUrlCitations(value.text).forEach((citation) => citations.push(citation));
  });
  return citations;
}

function normalizeCitationUrl(value) {
  return String(value || '').replace(/[.,;:!?]+$/g, '');
}

function collectTextUrlCitations(text) {
  const citations = [];
  const seen = new Set();
  const markdownLinkPattern = /\[([^\]]{1,300})\]\((https?:\/\/[^)\s]+)\)/g;
  let match;

  while ((match = markdownLinkPattern.exec(text)) !== null) {
    const url = normalizeCitationUrl(match[2]);
    if (!url || seen.has(url)) {
      continue;
    }
    seen.add(url);
    const title = compactWhitespace(match[1]);
    citations.push({
      url,
      title,
      quote: title,
    });
  }

  const rawUrlPattern = /https?:\/\/[^\s<>)\]]+/g;
  while ((match = rawUrlPattern.exec(text)) !== null) {
    const url = normalizeCitationUrl(match[0]);
    if (!url || seen.has(url)) {
      continue;
    }
    seen.add(url);
    const urlObject = parseHttpUrl(url);
    citations.push({
      url,
      title: urlObject?.hostname || url,
      quote: '',
    });
  }

  return citations;
}

function collectAzureToolCalls(response) {
  const calls = [];
  walkResponseObject(response?.output ?? response, (value) => {
    if (
      value.type !== 'web_search_call' &&
      value.type !== 'code_interpreter_call' &&
      value.type !== 'mcp_tool_call'
    ) {
      return;
    }

    const action = isRecord(value.action) ? value.action : {};
    calls.push({
      id: value.id,
      type: value.type,
      status: value.status,
      actionType: action.type,
      query: action.query,
      containerId: value.container_id,
      sourceCount: Array.isArray(action.sources) ? action.sources.length : undefined,
    });
  });
  return calls;
}

function normalizeAzureCitationSources(citations = [], payload, config = {}) {
  const seen = new Set();
  const sources = [];
  citations.forEach((citation) => {
    if (typeof citation.url !== 'string' || seen.has(citation.url)) {
      return;
    }
    seen.add(citation.url);
    const { badge, host } = classifySourceBadge({ url: citation.url });
    sources.push({
      id: `web:${sources.length}:${citation.url}`,
      type: 'web',
      title: citation.title || citation.url,
      url: citation.url,
      snippet: citation.quote || '',
      sourceBadge: badge,
      sourceDomain: host,
      metadata: {
        provider: AZURE_DEEP_RESEARCH_PROVIDER,
        engine: config.engine || AZURE_RESPONSES_RESEARCH_ENGINE,
        sourceBadge: badge,
        sourceDomain: host,
        sourceProfile: payload.source_profile,
      },
    });
  });
  return sources;
}

function normalizeSelectedSourceAnalysisSources(sources = []) {
  return sources
    .filter((source) => source?.type === 'file' || source?.type === 'knowledge_base')
    .map((source, index) => {
      const citationNumber = index + 1;
      return {
        id: source.id || source.file_id || source.knowledge_base_id || `source:${citationNumber}`,
        type: source.type,
        title:
          source.title ||
          source.file_id ||
          source.knowledge_base_id ||
          source.metadata?.recordId ||
          `Source ${citationNumber}`,
        snippet: source.snippet || (source.content ? limitSourceContent(source.content, 500) : ''),
        file_id: source.file_id,
        knowledge_base_id: source.knowledge_base_id,
        metadata: {
          ...(source.metadata ?? {}),
          protectedBSource: true,
          citationNumber,
          citationLabel: `[${citationNumber}]`,
        },
      };
    });
}

function getSourceCitationNumber(source, index) {
  const number = Number(source?.metadata?.citationNumber);
  return Number.isInteger(number) && number > 0 ? number : index + 1;
}

function getSourceCitationLabel(source, index) {
  const label = source?.metadata?.citationLabel;
  return typeof label === 'string' && label.trim()
    ? label.trim()
    : `[${getSourceCitationNumber(source, index)}]`;
}

function getSourceIdentifier(source) {
  return source?.file_id || source?.knowledge_base_id || source?.id || '';
}

function getSourceReferenceValues(source) {
  return [
    source?.title,
    source?.file_id,
    source?.knowledge_base_id,
    source?.id,
    source?.metadata?.recordId,
  ]
    .filter((value) => typeof value === 'string' && value.trim())
    .map((value) => value.trim());
}

function getReferencedSourceLabels(line, sources = []) {
  const lowerLine = line.toLowerCase();
  const labels = sources
    .map((source, index) => {
      const matchesSource = getSourceReferenceValues(source).some((value) =>
        lowerLine.includes(value.toLowerCase()),
      );
      return matchesSource ? getSourceCitationLabel(source, index) : null;
    })
    .filter(Boolean);

  return [...new Set(labels)];
}

function normalizeSourceAnalysisCitationLines(markdown, sources = []) {
  if (!markdown || !sources.length) {
    return markdown;
  }

  return markdown
    .split('\n')
    .map((line) => {
      const match = line.match(/^(\s*)(Sources?)\s*:\s*.*$/i);
      if (!match) {
        return line;
      }

      const labels = getReferencedSourceLabels(line, sources);
      return labels.length ? `${match[1]}${match[2]}: ${labels.join(', ')}` : line;
    })
    .join('\n');
}

function escapeMarkdownTableCell(value) {
  return String(value || '')
    .replace(/\|/g, '\\|')
    .replace(/\r?\n/g, ' ');
}

function buildSourceAnalysisReferenceTable(sources = []) {
  if (!sources.length) {
    return '';
  }

  const rows = sources
    .map((source, index) => {
      const citationLabel = getSourceCitationLabel(source, index);
      const title = source.title || getSourceIdentifier(source) || `Source ${index + 1}`;
      return `| ${citationLabel} | ${escapeMarkdownTableCell(title)} | ${escapeMarkdownTableCell(
        source.type,
      )} | ${escapeMarkdownTableCell(getSourceIdentifier(source))} |`;
    })
    .join('\n');

  return `## Source References\n\n| Citation | Source | Type | Identifier |\n|---|---|---|---|\n${rows}`;
}

function normalizeSourceAnalysisMarkdownCitations(markdown, sources = []) {
  if (!markdown?.trim() || !sources.length) {
    return markdown;
  }

  const normalizedMarkdown = normalizeSourceAnalysisCitationLines(markdown, sources);
  if (/^##\s+Source References\b/im.test(normalizedMarkdown)) {
    return normalizedMarkdown;
  }

  return `${normalizedMarkdown.trim()}\n\n${buildSourceAnalysisReferenceTable(sources)}`;
}

function buildAzureCitationEvidence(sources = [], config = {}) {
  const relevance =
    config.engine === AZURE_NATIVE_DEEP_RESEARCH_ENGINE
      ? 'cited_by_azure_deep_research'
      : 'cited_by_azure_responses_research';
  return sources.map((source) => ({
    source_id: source.id,
    claim: source.title,
    quote: source.snippet || source.url,
    confidence: 'medium',
    relevance,
  }));
}

function buildSourceAnalysisEvidence(sources = []) {
  return sources.map((source) => ({
    source_id: source.id,
    claim: source.title,
    quote: source.snippet || source.file_id || source.knowledge_base_id || source.title,
    confidence: 'medium',
    relevance: 'selected_protected_b_source',
  }));
}

function normalizeAzureDeepResearchResponse({
  response,
  payload,
  request,
  config,
  billing,
  startedAt = Date.now(),
}) {
  const markdown = extractAzureOutputText(response);
  const citations = collectAzureUrlCitations(response);
  const toolCalls = collectAzureToolCalls(response);
  const isProtectedBSourceAnalysis = isProtectedBSourceAnalysisPayload(payload);
  if (
    isProtectedBSourceAnalysis &&
    toolCalls.some(
      (call) => call.type === 'web_search_call' || call.type === 'code_interpreter_call',
    )
  ) {
    const error = new Error('Source Analysis attempted to use a disallowed external tool.');
    error.statusCode = 502;
    throw error;
  }
  const sources = isProtectedBSourceAnalysis
    ? normalizeSelectedSourceAnalysisSources(payload.sources)
    : normalizeAzureCitationSources(citations, payload, config);
  const normalizedMarkdown = isProtectedBSourceAnalysis
    ? normalizeSourceAnalysisMarkdownCitations(markdown, sources)
    : markdown;

  return {
    markdown: normalizedMarkdown,
    sources,
    usage: normalizeOpenAIResponsesUsage(response?.usage, billing),
    evidence: isProtectedBSourceAnalysis
      ? buildSourceAnalysisEvidence(sources)
      : buildAzureCitationEvidence(sources, config),
    metrics: {
      elapsed_ms: Date.now() - startedAt,
      provider: AZURE_DEEP_RESEARCH_PROVIDER,
      engine: config.engine || AZURE_RESPONSES_RESEARCH_ENGINE,
      researchKind: payload.research_kind,
      azure: {
        responseId: response?.id,
        status: response?.status,
        model: config.model,
        engine: config.engine || AZURE_RESPONSES_RESEARCH_ENGINE,
        nativeDeepResearchModel: config.nativeDeepResearchModel,
        toolCalls,
        request: {
          model: request.model,
          background: request.background,
          tools: request.tools,
          max_tool_calls: request.max_tool_calls,
        },
      },
    },
  };
}

async function prepareAzureDeepResearch({ req, appConfig, researchEnv = process.env, payload }) {
  const isProtectedBSourceAnalysis = isProtectedBSourceAnalysisPayload(payload);
  const assignmentKey = isProtectedBSourceAnalysis
    ? 'protected_b_source_analysis'
    : 'deep_research';
  const assignment = appConfig?.config?.modelPolicy
    ? await getEffectiveModelAssignment({
        req,
        appConfig,
        assignmentKey,
      })
    : null;
  if (assignment && assignment.model.endpoint !== 'azureOpenAI') {
    const error = new Error(
      'The assigned research model does not support the Azure research path.',
    );
    error.statusCode = 503;
    throw error;
  }
  if (
    !isProtectedBSourceAnalysis &&
    assignment &&
    assignment.model.capabilities.supportsDeepResearch !== true
  ) {
    const error = new Error('The assigned model does not support Deep Research.');
    error.statusCode = 503;
    throw error;
  }
  const config = isProtectedBSourceAnalysis
    ? resolveProtectedBSourceAnalysisClientConfig({
        appConfig,
        env: researchEnv,
        preferredModel: assignment?.model.model,
      })
    : resolveAzureDeepResearchClientConfig({
        appConfig,
        env: researchEnv,
        preferredModel: assignment?.model.model,
        requirePreferredModel: assignment != null,
      });
  const request = buildAzureDeepResearchRequest({
    payload,
    env: researchEnv,
    model: config.model,
    engine: config.engine,
    preset: assignment?.assignment.preset,
  });

  return {
    assignmentKey,
    deployment: config.model,
    config,
    request,
    billing: {
      model: assignment?.model.model ?? config.model,
      provider: EModelEndpoint.azureOpenAI,
    },
  };
}

async function callAzureDeepResearch({
  req,
  appConfig,
  researchEnv = process.env,
  payload,
  signal,
  preparedCall,
  onTerminalResponse,
  clientFactory = createAzureDeepResearchClient,
}) {
  const startedAt = Date.now();
  const prepared =
    preparedCall ?? (await prepareAzureDeepResearch({ req, appConfig, researchEnv, payload }));
  const { billing, config, request } = prepared;
  const client = clientFactory(config, researchEnv);
  if (typeof client.responses?.create !== 'function') {
    const error = new Error('Azure Deep Research Responses API client is unavailable.');
    error.statusCode = 503;
    throw error;
  }

  const requestOptions = { signal, timeout: config.timeoutMs };
  const created = await client.responses.create(request, requestOptions);
  let response = created;
  if (created?.status !== 'completed') {
    try {
      response = await pollAzureDeepResearchResponse({
        client,
        response: created,
        env: researchEnv,
        signal,
        startedAt,
      });
    } catch (error) {
      let cancelledResponse = null;
      if (request.background === true) {
        cancelledResponse = await cancelAzureDeepResearchResponse({
          client,
          responseId: created?.id,
        });
      }
      const terminalResponse =
        cancelledResponse ?? (error?.statusCode === 502 ? error.response : null);
      if (terminalResponse && typeof onTerminalResponse === 'function') {
        await onTerminalResponse({
          response: terminalResponse,
          billing,
          assignmentKey: prepared.assignmentKey,
        });
      }
      throw error;
    }
  }

  if (typeof onTerminalResponse === 'function') {
    await onTerminalResponse({ response, billing, assignmentKey: prepared.assignmentKey });
  }

  return normalizeAzureDeepResearchResponse({
    response,
    payload,
    request,
    config,
    billing,
    startedAt,
  });
}

function getClarificationLanguageLabel(language) {
  return String(language || '')
    .toLowerCase()
    .startsWith('fr')
    ? 'French'
    : 'English';
}

function sanitizeClarificationQuestionId(id, index) {
  const sanitized =
    typeof id === 'string'
      ? id
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '')
          .slice(0, 60)
      : '';

  return sanitized || `question_${index + 1}`;
}

function normalizeClarificationText(value, limit) {
  const text = typeof value === 'string' ? compactWhitespace(value) : '';
  return text.length > limit ? text.slice(0, limit).trim() : text;
}

function normalizeClarificationQuestions(questions) {
  if (!Array.isArray(questions)) {
    return [];
  }

  return questions
    .slice(0, 4)
    .map((question, index) => {
      const text = normalizeClarificationText(question?.question, 280);
      if (!text) {
        return null;
      }

      const placeholder = normalizeClarificationText(question?.placeholder, 220);
      const defaultAnswer = normalizeClarificationText(question?.defaultAnswer, 500);

      return {
        id: sanitizeClarificationQuestionId(question?.id, index),
        question: text,
        ...(placeholder ? { placeholder } : {}),
        ...(defaultAnswer ? { defaultAnswer } : {}),
      };
    })
    .filter(Boolean);
}

function parseClarificationJson(text) {
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (!trimmed) {
    throw new Error('Clarification preflight returned an empty response.');
  }

  const withoutFence = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    return JSON.parse(withoutFence);
  } catch {
    const start = withoutFence.indexOf('{');
    const end = withoutFence.lastIndexOf('}');
    if (start < 0 || end <= start) {
      throw new Error('Clarification preflight did not return valid JSON.');
    }
    return JSON.parse(withoutFence.slice(start, end + 1));
  }
}

function normalizeDeepResearchClarificationPreflight({ originalQuery, responseText }) {
  const parsed = parseClarificationJson(responseText);
  const questions = normalizeClarificationQuestions(parsed?.questions);
  const shouldClarify = parsed?.shouldClarify === true && questions.length > 0;
  const refinedPrompt = normalizeClarificationText(parsed?.refinedPrompt, 4000);

  return {
    originalQuery,
    shouldClarify,
    questions: shouldClarify ? questions : [],
    ...(refinedPrompt && !shouldClarify ? { refinedPrompt } : {}),
    source: 'llm',
  };
}

function buildDeepResearchClarificationInput({ body, researchEnv }) {
  const mode = resolveResearchMode(body.deepResearch?.mode, researchEnv);
  const reportDepth = resolveReportDepth(body.deepResearch?.reportDepth, researchEnv);
  const sourceProfile = resolveSourceProfile(body.deepResearch?.sourceProfile, researchEnv);
  const includeWeb = resolveIncludeWeb(body.deepResearch?.includeWeb);
  const selectedFileCount = normalizeFileSources(body.files).length;
  const selectedKnowledgeBaseCount = normalizeKnowledgeBaseSources(
    body.kbAttachments || body.knowledgeBases,
  ).length;
  const language = getClarificationLanguageLabel(body.language);

  return [
    'You are Nova Deep Research intake for an Unclassified Government of Canada assistant.',
    'Make one quick preflight decision before the research run starts.',
    'Return only a JSON object with this shape: {"shouldClarify": boolean, "questions": [{"id": "snake_case", "question": "...", "placeholder": "...", "defaultAnswer": "..."}], "refinedPrompt": "..."}',
    'Ask clarifying questions only when the answer would materially improve search strategy, source selection, scope, timeframe, jurisdiction, or final-report format.',
    'Ask between 1 and 4 concise questions. Do not ask about details already present in the request. If the request is specific enough, set shouldClarify to false and questions to an empty array.',
    "When writing refinedPrompt, preserve the user's requested output length, format, and narrowness. Do not expand a concise request into a broad omnibus study.",
    'If the user asks for a concise answer, a fixed number of bullets, one source, one page, or a narrow factual lookup, keep the refinedPrompt correspondingly narrow and bounded.',
    "For broad requests, keep refinedPrompt focused on the user's actual topic instead of adding every possible governance, risk, procurement, and adoption dimension.",
    'Every question, placeholder, and defaultAnswer must be safe for Unclassified work and must not request Protected B, secrets, personal data, or classified information.',
    `Write all user-facing question text in ${language}.`,
    '',
    `User request: ${body.text}`,
    `Deep Research mode: ${mode}`,
    `Report depth: ${reportDepth}`,
    `Source profile: ${sourceProfile}`,
    `Web search: ${includeWeb ? 'enabled' : 'disabled'}`,
    `Selected files: ${selectedFileCount}`,
    `Selected knowledge bases: ${selectedKnowledgeBaseCount}`,
  ].join('\n');
}

function buildAzureDeepResearchClarificationRequest({ body, researchEnv, model, preset }) {
  return {
    model,
    input: buildDeepResearchClarificationInput({ body, researchEnv }),
    max_output_tokens: 1200,
    ...(preset?.reasoningEffort && preset.reasoningEffort !== 'auto'
      ? { reasoning: { effort: preset.reasoningEffort } }
      : {}),
    ...(preset?.verbosity && preset.verbosity !== 'auto'
      ? { text: { verbosity: preset.verbosity } }
      : {}),
  };
}

async function prepareAzureDeepResearchClarification({
  req,
  appConfig,
  researchEnv = process.env,
  body,
}) {
  const originalQuery = typeof body?.text === 'string' ? body.text.trim() : '';
  if (!originalQuery) {
    const error = new Error('Deep Research clarification requires a prompt.');
    error.statusCode = 400;
    throw error;
  }

  const assignment = appConfig?.config?.modelPolicy
    ? await getEffectiveModelAssignment({
        req,
        appConfig,
        assignmentKey: 'deep_research',
      })
    : null;
  if (assignment && assignment.model.endpoint !== 'azureOpenAI') {
    const error = new Error('The assigned research model does not support Azure clarification.');
    error.statusCode = 503;
    throw error;
  }
  if (assignment && assignment.model.capabilities.supportsDeepResearch !== true) {
    const error = new Error('The assigned model does not support Deep Research.');
    error.statusCode = 503;
    throw error;
  }
  const config = resolveAzureDeepResearchClientConfig({
    appConfig,
    env: researchEnv,
    preferResponsesModel: true,
    preferredModel: assignment?.model.model,
    requirePreferredModel: assignment != null,
  });
  const request = buildAzureDeepResearchClarificationRequest({
    body: { ...body, text: originalQuery },
    researchEnv,
    model: config.model,
    preset: assignment?.assignment.preset,
  });

  return {
    assignmentKey: 'deep_research',
    deployment: config.model,
    config,
    originalQuery,
    request,
    billing: {
      model: assignment?.model.model ?? config.model,
      provider: EModelEndpoint.azureOpenAI,
    },
  };
}

async function callAzureDeepResearchClarification({
  req,
  appConfig,
  researchEnv = process.env,
  body,
  signal,
  preparedCall,
  onTerminalResponse,
  clientFactory = createAzureDeepResearchClient,
}) {
  const prepared =
    preparedCall ??
    (await prepareAzureDeepResearchClarification({ req, appConfig, researchEnv, body }));
  const { billing, config, originalQuery, request } = prepared;
  const client = clientFactory(config, researchEnv);
  if (typeof client.responses?.create !== 'function') {
    const error = new Error('Azure Responses API client is unavailable.');
    error.statusCode = 503;
    throw error;
  }

  const response = await client.responses.create(request, { signal, timeout: config.timeoutMs });
  if (typeof onTerminalResponse === 'function') {
    await onTerminalResponse({
      response,
      billing,
      assignmentKey: prepared.assignmentKey,
    });
  }
  const responseText = extractAzureOutputText(response);

  try {
    return normalizeDeepResearchClarificationPreflight({
      originalQuery,
      responseText,
    });
  } catch (error) {
    error.statusCode = 502;
    throw error;
  }
}

function getDeepResearchSearchLimit(env, key, fallback) {
  return getSearchEnvNumber(env, key, fallback);
}

function normalizeSearxngResults(data, env = process.env) {
  const results = Array.isArray(data?.results) ? data.results : [];
  const resultsPerQuery = getDeepResearchSearchLimit(
    env,
    'DEEP_RESEARCH_SEARCH_RESULTS_PER_QUERY',
    DEFAULT_SEARCH_RESULTS_PER_QUERY,
  );

  return results
    .filter((result) => typeof result?.url === 'string' || typeof result?.link === 'string')
    .slice(0, resultsPerQuery)
    .map((result, index) => {
      const url = result.url || result.link;
      return {
        id: `web:${index}:${url}`,
        type: 'web',
        title: result.title || url,
        url,
        snippet: cleanSearchSnippet(result.content || result.snippet || ''),
        metadata: {
          provider: 'nova_searxng',
          score: result.score,
        },
      };
    });
}

function buildDeepResearchSearchQueries(
  query,
  reportDepth = DEFAULT_REPORT_DEPTH,
  env = process.env,
  sourceProfile = resolveSourceProfile(undefined, env),
) {
  const baseQuery = compactWhitespace(query);
  if (!baseQuery) {
    return [];
  }

  const queries = [baseQuery];
  if (sourceProfile === 'canada_first') {
    queries.push(`${baseQuery} site:canada.ca OR site:gc.ca`);
    queries.push(`${baseQuery} Government of Canada official`);
    queries.push(`${baseQuery} Canadian public sector`);
  }
  if (reportDepth !== 'brief') {
    queries.push(`${baseQuery} official source`);
    queries.push(`${baseQuery} credible analysis`);
    queries.push(`${baseQuery} recent developments`);
  }
  if (reportDepth === 'deep') {
    queries.push(`${baseQuery} report analysis evidence`);
    queries.push(`${baseQuery} risks limitations criticism`);
    queries.push(`${baseQuery} expert analysis institutional context`);
  }

  return [...new Set(queries)].slice(
    0,
    getDeepResearchSearchLimit(env, 'DEEP_RESEARCH_MAX_SEARCH_QUERIES', DEFAULT_MAX_SEARCH_QUERIES),
  );
}

function getSourceHost(source) {
  try {
    return new URL(source.url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function isOfficialGcHost(host) {
  return host === 'canada.ca' || host.endsWith('.canada.ca') || host.endsWith('.gc.ca');
}

function isCanadianPublicSectorHost(host) {
  if (!host.endsWith('.ca')) {
    return false;
  }

  return (
    host.includes('.gov.') ||
    host.includes('.gouv.') ||
    host === 'ontario.ca' ||
    host.endsWith('.ontario.ca') ||
    host === 'quebec.ca' ||
    host.endsWith('.quebec.ca') ||
    host === 'alberta.ca' ||
    host.endsWith('.alberta.ca') ||
    host.endsWith('.gov.bc.ca') ||
    host.endsWith('.gov.sk.ca') ||
    host.endsWith('.gov.mb.ca') ||
    host === 'novascotia.ca' ||
    host.endsWith('.novascotia.ca') ||
    host === 'gnb.ca' ||
    host.endsWith('.gnb.ca') ||
    host.endsWith('.gov.nl.ca') ||
    host.endsWith('.princeedwardisland.ca') ||
    host.endsWith('.gov.nt.ca') ||
    host.endsWith('.gov.yk.ca') ||
    host.endsWith('.gov.nu.ca') ||
    host.startsWith('toronto.ca') ||
    host.endsWith('.toronto.ca') ||
    host.startsWith('montreal.ca') ||
    host.endsWith('.montreal.ca') ||
    host.startsWith('vancouver.ca') ||
    host.endsWith('.vancouver.ca') ||
    host.startsWith('ottawa.ca') ||
    host.endsWith('.ottawa.ca')
  );
}

function classifySourceBadge(source) {
  const host = getSourceHost(source);
  if (!host) {
    return { badge: SOURCE_BADGES.UNKNOWN, host: '' };
  }

  if (isOfficialGcHost(host)) {
    return { badge: SOURCE_BADGES.OFFICIAL_GC, host };
  }

  if (isCanadianPublicSectorHost(host)) {
    return { badge: SOURCE_BADGES.CANADIAN_PUBLIC_SECTOR, host };
  }

  return { badge: SOURCE_BADGES.EXTERNAL, host };
}

function getSourceBadgeRank(source) {
  switch (source?.metadata?.sourceBadge) {
    case SOURCE_BADGES.OFFICIAL_GC:
      return 0;
    case SOURCE_BADGES.CANADIAN_PUBLIC_SECTOR:
      return 1;
    case SOURCE_BADGES.EXTERNAL:
      return 2;
    default:
      return 3;
  }
}

function isOfficialSearchSource(source) {
  const host = getSourceHost(source);
  if (!host) {
    return false;
  }

  return (
    host.endsWith('.gov') ||
    host.endsWith('.gov.uk') ||
    host.endsWith('.gc.ca') ||
    host.endsWith('.canada.ca') ||
    host.endsWith('.edu') ||
    host.endsWith('.int') ||
    host === 'canada.ca' ||
    host === 'un.org' ||
    host.endsWith('.un.org')
  );
}

function normalizeSearchSourceUrl(source) {
  try {
    const url = new URL(source.url);
    url.hash = '';
    return url.toString().replace(/\/$/, '').toLowerCase();
  } catch {
    return String(source.url || '').toLowerCase();
  }
}

function dedupeAndRankSearchSources(
  sources = [],
  env = process.env,
  sourceProfile = resolveSourceProfile(undefined, env),
) {
  const seen = new Set();
  const deduped = [];
  const maxCandidateSources = getDeepResearchSearchLimit(
    env,
    'DEEP_RESEARCH_MAX_CANDIDATE_SOURCES',
    DEFAULT_MAX_CANDIDATE_SOURCES,
  );

  sources.forEach((source, order) => {
    const key = normalizeSearchSourceUrl(source);
    if (!key || seen.has(key)) {
      return;
    }
    seen.add(key);
    const officialSource = isOfficialSearchSource(source);
    const { badge, host } = classifySourceBadge(source);
    deduped.push({
      ...source,
      sourceBadge: badge,
      sourceDomain: host,
      metadata: {
        ...(source.metadata ?? {}),
        originalOrder: order,
        officialSource,
        sourceBadge: badge,
        sourceDomain: host,
        sourceProfile,
      },
    });
  });

  return deduped
    .sort((left, right) => {
      if (sourceProfile === 'canada_first') {
        const badgeDelta = getSourceBadgeRank(left) - getSourceBadgeRank(right);
        if (badgeDelta !== 0) {
          return badgeDelta;
        }
      }
      if (left.metadata.officialSource !== right.metadata.officialSource) {
        return left.metadata.officialSource ? -1 : 1;
      }
      return left.metadata.originalOrder - right.metadata.originalOrder;
    })
    .slice(0, maxCandidateSources)
    .map((source, index) => ({
      ...source,
      id: `web:${index}:${source.url}`,
    }));
}

function isPrivateIpv4Address(address) {
  const octets = address.split('.').map((part) => Number(part));
  if (
    octets.length !== 4 ||
    octets.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
  ) {
    return true;
  }

  const [first, second] = octets;
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    first >= 224 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && (second === 0 || second === 168)) ||
    (first === 198 && (second === 18 || second === 19))
  );
}

function isPrivateIpv6Address(address) {
  const normalized = address.toLowerCase();
  const mappedIpv4 = normalized.match(/^(?:0:){0,5}ffff:(\d+\.\d+\.\d+\.\d+)$/)?.[1];
  if (mappedIpv4) {
    return isPrivateIpv4Address(mappedIpv4);
  }

  return (
    normalized === '::' ||
    normalized === '::1' ||
    normalized.startsWith('0:0:0:0:0:0:0:1') ||
    normalized.startsWith('fc') ||
    normalized.startsWith('fd') ||
    /^fe[89ab]/.test(normalized) ||
    normalized.startsWith('ff')
  );
}

function isPublicIpAddress(address) {
  const ipVersion = net.isIP(address);
  if (ipVersion === 4) {
    return !isPrivateIpv4Address(address);
  }
  if (ipVersion === 6) {
    return !isPrivateIpv6Address(address);
  }
  return false;
}

function parseHttpUrl(value) {
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol)) {
      return null;
    }
    if (url.username || url.password) {
      return null;
    }

    const host = url.hostname.toLowerCase();
    if (host === 'localhost' || host.endsWith('.local')) {
      return null;
    }

    return url;
  } catch {
    return null;
  }
}

async function resolvePublicHttpUrl(value) {
  const url = parseHttpUrl(value);
  if (!url) {
    return null;
  }

  const hostname = url.hostname;
  if (net.isIP(hostname)) {
    return isPublicIpAddress(hostname) ? url : null;
  }

  try {
    const addresses = await dns.lookup(hostname, { all: true, verbatim: true });
    return addresses.length > 0 && addresses.every(({ address }) => isPublicIpAddress(address))
      ? url
      : null;
  } catch {
    return null;
  }
}

function compactWhitespace(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanSearchSnippet(value) {
  return compactWhitespace(value)
    .replace(/\s*\.{0,3}\s*Missing:.*$/i, '')
    .trim();
}

function getSearchEnvNumber(env, key, fallback) {
  const value = Number(env?.[key]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function normalizeSearchToken(token) {
  const withoutPossessive = token.replace(/'s$/i, '');
  if (
    withoutPossessive.length > 4 &&
    withoutPossessive.endsWith('s') &&
    !withoutPossessive.endsWith('is')
  ) {
    return withoutPossessive.slice(0, -1);
  }

  return withoutPossessive;
}

function tokenizeSearchText(value) {
  return [
    ...new Set(
      String(value || '')
        .toLowerCase()
        .match(/[a-z0-9']+/g)
        ?.map(normalizeSearchToken)
        .filter((token) => token.length > 2 && !SEARCH_STOP_WORDS.has(token)) ?? [],
    ),
  ];
}

function tokenSetIncludes(tokenSet, token) {
  if (tokenSet.has(token)) {
    return true;
  }

  if (token.length < 5) {
    return false;
  }

  const prefix = token.slice(0, 5);
  for (const candidate of tokenSet) {
    if (candidate.length >= 5 && candidate.slice(0, 5) === prefix) {
      return true;
    }
  }

  return false;
}

function getUrlSearchText(source) {
  try {
    const url = new URL(source.url);
    return `${url.hostname} ${url.pathname.replace(/[-_/]+/g, ' ')}`;
  } catch {
    return source?.url || '';
  }
}

function getSearchSourceRelevanceThreshold(env = process.env) {
  return getSearchEnvNumber(
    env,
    'DEEP_RESEARCH_MIN_SOURCE_RELEVANCE',
    DEFAULT_SOURCE_RELEVANCE_THRESHOLD,
  );
}

function scoreSearchSourceRelevance(source, query) {
  const queryTokens = tokenizeSearchText(query);
  if (!queryTokens.length) {
    return {
      score: 1,
      matchedTerms: [],
      officialSource: isOfficialSearchSource(source),
    };
  }

  const titleTokens = new Set(tokenizeSearchText(source?.title));
  const snippetTokens = new Set(tokenizeSearchText(source?.snippet));
  const contentTokens = new Set(tokenizeSearchText(source?.content));
  const urlTokens = new Set(tokenizeSearchText(getUrlSearchText(source)));
  const matchedTerms = [];
  const weightedMatches = queryTokens.reduce((score, token) => {
    let tokenScore = 0;
    if (tokenSetIncludes(titleTokens, token)) {
      tokenScore += 3;
    }
    if (tokenSetIncludes(snippetTokens, token)) {
      tokenScore += 2;
    }
    if (tokenSetIncludes(contentTokens, token)) {
      tokenScore += 1;
    }
    if (tokenSetIncludes(urlTokens, token)) {
      tokenScore += 1;
    }
    if (tokenScore > 0) {
      matchedTerms.push(token);
    }
    return score + Math.min(tokenScore, 4);
  }, 0);
  const officialSource = isOfficialSearchSource(source);
  const score = Math.min(
    1,
    weightedMatches / (queryTokens.length * 4) + (officialSource ? 0.06 : 0),
  );

  return {
    score: Number(score.toFixed(3)),
    matchedTerms,
    officialSource,
  };
}

function filterRelevantSearchSources(sources = [], query, env = process.env) {
  if (!Array.isArray(sources) || sources.length === 0) {
    return [];
  }

  const threshold = getSearchSourceRelevanceThreshold(env);
  const minResults = Math.min(
    sources.length,
    getSearchEnvNumber(env, 'DEEP_RESEARCH_MIN_SEARCH_RESULTS', DEFAULT_MIN_SEARCH_RESULTS),
  );
  const maxResults = getDeepResearchSearchLimit(
    env,
    'DEEP_RESEARCH_MAX_FINAL_SOURCES',
    DEFAULT_MAX_FINAL_SOURCES,
  );
  const scoredSources = sources.map((source, index) => {
    const relevance = scoreSearchSourceRelevance(source, query);
    return {
      index,
      relevance,
      source: {
        ...source,
        metadata: {
          ...(source.metadata ?? {}),
          officialSource: relevance.officialSource,
          relevanceScore: relevance.score,
          relevanceMatchedTerms: relevance.matchedTerms,
          relevanceThreshold: threshold,
          relevanceDecision:
            relevance.score >= threshold ? 'kept_relevance_score' : 'filtered_candidate',
        },
      },
    };
  });
  const selectedIndexes = new Set(
    scoredSources
      .filter((item) => item.relevance.score >= threshold)
      .slice(0, maxResults)
      .map((item) => item.index),
  );

  if (selectedIndexes.size < minResults) {
    [...scoredSources]
      .sort(
        (left, right) =>
          right.relevance.score - left.relevance.score ||
          Number(right.relevance.officialSource) - Number(left.relevance.officialSource) ||
          left.index - right.index,
      )
      .slice(0, minResults)
      .forEach((item) => selectedIndexes.add(item.index));
  }

  return scoredSources
    .filter((item) => selectedIndexes.has(item.index))
    .sort((left, right) => left.index - right.index)
    .slice(0, maxResults)
    .map((item) => {
      if (item.source.metadata.relevanceDecision === 'kept_relevance_score') {
        return item.source;
      }

      return {
        ...item.source,
        metadata: {
          ...item.source.metadata,
          relevanceDecision: 'kept_minimum_result_floor',
        },
      };
    });
}

function extractReadableText(html) {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg, iframe, nav, footer, header, form').remove();
  const mainText = compactWhitespace(
    $('main, article, [role="main"]')
      .map((_, element) => $(element).text())
      .get()
      .join(' '),
  );
  const bodyText = compactWhitespace($('body').text());
  return (mainText || bodyText).slice(0, SOURCE_CONTENT_LIMIT);
}

async function fetchSourceContent(source, env = process.env) {
  let currentUrl = source?.url ? await resolvePublicHttpUrl(source.url) : null;
  if (!currentUrl) {
    return source;
  }

  try {
    for (let redirectCount = 0; redirectCount <= SOURCE_FETCH_MAX_REDIRECTS; redirectCount += 1) {
      const response = await axios.get(currentUrl.toString(), {
        timeout: Number(env.DEEP_RESEARCH_SOURCE_FETCH_TIMEOUT_MS || SOURCE_FETCH_TIMEOUT_MS),
        responseType: 'text',
        maxContentLength: Number(env.DEEP_RESEARCH_SOURCE_MAX_BYTES || 1_500_000),
        maxRedirects: 0,
        validateStatus: (status) => status >= 200 && status < 400,
        headers: {
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
          'User-Agent':
            env.DEEP_RESEARCH_USER_AGENT ||
            'NovaDeepResearch/0.1 (+https://github.com/langchain-ai/open_deep_research)',
        },
      });
      const location = response.headers?.location;
      if (response.status >= 300) {
        if (!location || redirectCount === SOURCE_FETCH_MAX_REDIRECTS) {
          return source;
        }
        currentUrl = await resolvePublicHttpUrl(new URL(location, currentUrl).toString());
        if (!currentUrl) {
          return source;
        }
        continue;
      }

      const contentType = String(response.headers?.['content-type'] || '');
      const content =
        contentType.includes('text/html') || contentType.includes('application/xhtml')
          ? extractReadableText(response.data)
          : compactWhitespace(response.data).slice(0, SOURCE_CONTENT_LIMIT);

      return content ? { ...source, content } : source;
    }

    return source;
  } catch {
    return source;
  }
}

async function enrichWebSourcesWithContent(sources = [], env = process.env) {
  const concurrency = Math.max(1, Number(env.DEEP_RESEARCH_SOURCE_FETCH_CONCURRENCY || 3));
  const enriched = [];

  for (let index = 0; index < sources.length; index += concurrency) {
    const batch = sources.slice(index, index + concurrency);
    const results = await Promise.all(batch.map((source) => fetchSourceContent(source, env)));
    enriched.push(...results);
  }

  return enriched;
}

async function fetchNovaSearxngSources(query, env = process.env) {
  const instanceUrl = env.SEARXNG_INSTANCE_URL;
  if (!query || !instanceUrl) {
    return [];
  }

  const searchUrl = new URL('/search', instanceUrl.endsWith('/') ? instanceUrl : `${instanceUrl}/`);
  searchUrl.searchParams.set('q', query);
  searchUrl.searchParams.set('format', 'json');

  const headers = {};
  if (env.SEARXNG_API_KEY) {
    headers['X-API-Key'] = env.SEARXNG_API_KEY;
  }

  const response = await axios.get(searchUrl.toString(), {
    headers,
    timeout: Number(env.SEARXNG_SEARCH_TIMEOUT_MS || 7500),
  });

  return normalizeSearxngResults(response.data, env);
}

async function fetchNovaSearxngSourcesForQueries(
  queries = [],
  env = process.env,
  sourceProfile = resolveSourceProfile(undefined, env),
) {
  const resultSets = await Promise.all(
    queries.map(async (query) => {
      const sources = await fetchNovaSearxngSources(query, env);
      return {
        query,
        sources: sources.map((source) => ({
          ...source,
          metadata: {
            ...(source.metadata ?? {}),
            query,
          },
        })),
      };
    }),
  );
  const sources = dedupeAndRankSearchSources(
    resultSets.flatMap((resultSet) => resultSet.sources),
    env,
    sourceProfile,
  );

  return {
    sources,
    executedQueries: resultSets.map((resultSet) => ({
      provider: 'nova_searxng',
      query: resultSet.query,
      resultCount: resultSet.sources.length,
    })),
  };
}

function buildRunStep({ runId, stage, index, status = 'in_progress', detail }) {
  const label = STAGE_LABELS[stage] || stage;
  const args = {
    stage,
    label,
    ...(detail?.args ?? {}),
  };
  let output = detail?.output;
  if (!output && status === 'completed') {
    output = { status, stage, label };
  }

  return {
    id: `${runId}:${stage}`,
    runId,
    index,
    type: 'tool_calls',
    status,
    stepDetails: {
      type: 'tool_calls',
      tool_calls: [
        {
          id: `${runId}:${stage}:tool`,
          name: `deep_research_${stage}`,
          args: JSON.stringify(args),
          type: 'tool_call',
          output: output ? JSON.stringify(output) : undefined,
        },
      ],
    },
    usage: null,
  };
}

function createMessageStep(runId, index) {
  return {
    id: `${runId}:final_report:message`,
    runId,
    index,
    type: 'message_creation',
    status: 'in_progress',
    stepDetails: {
      type: 'message_creation',
      message_creation: {
        message_id: runId,
      },
    },
    usage: null,
  };
}

function getSourceNumber(sourceId = '', source) {
  const citationNumber = Number(source?.metadata?.citationNumber);
  if (Number.isInteger(citationNumber) && citationNumber > 0) {
    return citationNumber;
  }

  const match = String(sourceId).match(/^web:(\d+):/);
  return match ? Number(match[1]) + 1 : null;
}

function getSourceDisplay(source, fallback = 'Source') {
  const label = source?.title || source?.url || fallback;
  return source?.url ? `[${label.replace(/\|/g, '\\|')}](${source.url})` : label;
}

function formatEvidenceSource(item, sourceById) {
  const source = sourceById.get(item.source_id);
  const number = getSourceNumber(item.source_id, source);
  const prefix = number ? `[${number}] ` : '';
  return `${prefix}${getSourceDisplay(source, item.title || item.source_id || 'Source')}`;
}

function summarizeActivitySources(sources = [], maxSources = 10) {
  return sources.slice(0, maxSources).map((source) => ({
    id: source.id,
    type: source.type,
    title: source.title || source.url || source.file_id || source.knowledge_base_id || 'Source',
    url: source.url,
    fileId: source.file_id,
    knowledgeBaseId: source.knowledge_base_id,
    hasContent: Boolean(source.content),
    contentChars: source.content ? source.content.length : 0,
    ...(typeof source.sourceBadge === 'string' || typeof source.metadata?.sourceBadge === 'string'
      ? { sourceBadge: source.sourceBadge ?? source.metadata.sourceBadge }
      : {}),
    ...(typeof source.sourceDomain === 'string' || typeof source.metadata?.sourceDomain === 'string'
      ? { sourceDomain: source.sourceDomain ?? source.metadata.sourceDomain }
      : {}),
    ...(typeof source.metadata?.provider === 'string'
      ? { provider: source.metadata.provider }
      : {}),
    ...(typeof source.metadata?.query === 'string' ? { query: source.metadata.query } : {}),
    ...(typeof source.metadata?.officialSource === 'boolean'
      ? { officialSource: source.metadata.officialSource }
      : {}),
    ...(typeof source.metadata?.relevanceScore === 'number'
      ? { relevanceScore: source.metadata.relevanceScore }
      : {}),
    ...(Array.isArray(source.metadata?.relevanceMatchedTerms)
      ? { relevanceMatchedTerms: source.metadata.relevanceMatchedTerms }
      : {}),
    ...(typeof source.metadata?.relevanceDecision === 'string'
      ? { relevanceDecision: source.metadata.relevanceDecision }
      : {}),
  }));
}

function summarizeActivityEvidence(evidence = [], sources = [], maxEvidence = 10) {
  const sourceById = new Map(sources.map((source) => [source.id, source]));
  return evidence.slice(0, maxEvidence).map((item) => {
    const source = sourceById.get(item.source_id);
    return {
      sourceId: item.source_id,
      sourceTitle: source?.title || item.title || item.source_id || 'Source',
      claim: item.claim,
      support: item.claim_support,
      quote: item.quote || item.snippet,
      confidence: item.confidence,
      relevance: item.relevance,
    };
  });
}

function linkNumericCitations(markdown, sources = []) {
  if (!Array.isArray(sources) || sources.length === 0) {
    return markdown;
  }

  return markdown.replace(/\[(\d+)\](?!\()/g, (match, rawIndex) => {
    const source = sources[Number(rawIndex) - 1];
    return source?.url ? `[[${rawIndex}]](${source.url})` : match;
  });
}

function cleanResearchMarkdown(markdown) {
  return markdown
    .replace(/(## Sources\s*)+### Sources/g, '## Sources')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function buildResearchMarkdown(result) {
  const sources = Array.isArray(result?.sources) ? result.sources : [];
  const markdown =
    typeof result?.markdown === 'string'
      ? cleanResearchMarkdown(linkNumericCitations(result.markdown, sources))
      : '';
  if (!markdown) {
    return 'Deep Research completed, but the worker returned an empty report.';
  }

  const evidence = Array.isArray(result?.evidence) ? result.evidence : [];
  if (
    evidence.length === 0 ||
    markdown.includes('| Source | Evidence |') ||
    markdown.includes('| Source | Support | Evidence |')
  ) {
    return markdown;
  }

  const sourceById = new Map(sources.map((source) => [source.id, source]));
  const rows = evidence
    .map((item) => {
      const source = formatEvidenceSource(item, sourceById);
      const quote = item.quote || item.snippet || item.claim || '';
      return `| ${source} | ${quote.replace(/\|/g, '\\|')} |`;
    })
    .join('\n');

  return `${markdown}\n\n## Evidence\n\n| Source | Evidence |\n|---|---|\n${rows}`;
}

async function callResearchWorker({ workerConfig, payload, signal }) {
  const response = await axios.post(`${workerConfig.url.replace(/\/$/, '')}/v1/runs`, payload, {
    signal,
    timeout: workerConfig.timeoutMs,
    headers: {
      'Content-Type': 'application/json',
      'x-nova-research-key': workerConfig.apiKey,
    },
  });

  return response.data;
}

function resolveConversationId(id) {
  if (!id || id === NEW_CONVO) {
    return crypto.randomUUID();
  }

  return id;
}

module.exports = {
  STAGE_LABELS,
  buildRunStep,
  getWorkerConfig,
  createMessageStep,
  callResearchWorker,
  callAzureDeepResearch,
  callAzureDeepResearchClarification,
  prepareAzureDeepResearch,
  prepareAzureDeepResearchClarification,
  isDeepResearchEnabled,
  isProtectedBResearchEnabled,
  isAzureDeepResearchProvider,
  resolveResearchKind,
  isProtectedBSourceAnalysisKind,
  buildWorkerRequest,
  buildAzureDeepResearchRequest,
  buildAzureDeepResearchClarificationRequest,
  normalizeAzureDeepResearchResponse,
  normalizeDeepResearchClarificationPreflight,
  resolveAzureDeepResearchClientConfig,
  resolveProtectedBSourceAnalysisClientConfig,
  buildAzureDeepResearchClientOptions,
  formatDeepResearchErrorMessage,
  serializeDeepResearchError,
  buildResearchMarkdown,
  fetchSourceContent,
  fetchNovaSearxngSources,
  fetchNovaSearxngSourcesForQueries,
  enrichWebSourcesWithContent,
  normalizeSearxngResults,
  buildDeepResearchSearchQueries,
  dedupeAndRankSearchSources,
  filterRelevantSearchSources,
  getSearchSourceRelevanceThreshold,
  scoreSearchSourceRelevance,
  resolveConversationId,
  resolveResearchMode,
  resolveReportDepth,
  resolveSourceProfile,
  resolveIncludeWeb,
  resolveSearchProvider,
  classifySourceBadge,
  assertWorkerConfig,
  assertAllowedClassification,
  assertProtectedBSourceAnalysisRequest,
  assertSelectedSourceScope,
  normalizeFileSources,
  normalizeDeepResearchClarification,
  normalizeKnowledgeBaseSources,
  summarizeActivitySources,
  summarizeActivityEvidence,
  resolveFileSourceContent,
  resolveProtectedBSourceAnalysisSources,
  resolveKnowledgeBaseSourceContent,
  enrichSelectedSourceContent,
  splitSourcesByDomainPolicy,
};
