const path = require('path');

const DEFAULT_CHUNK_WORDS = 360;
const DEFAULT_CHUNK_OVERLAP = 80;
const DEFAULT_MAX_PAGES = 400;
const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_RETRY_COUNT = 2;
const DEFAULT_MIN_CHUNK_WORDS = 80;

const DEFAULT_BLOCKED_EXTENSIONS = [
  '.css',
  '.xml',
  '.rss',
  '.atom',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.zip',
  '.rar',
  '.7z',
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.svg',
  '.mp3',
  '.mp4',
  '.mov',
];

const DEFAULT_TRACKING_QUERY_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'gclid',
  'fbclid',
];

const BASE_CRAWLER_USER_AGENT = 'Mozilla/5.0 (compatible; NovaCorpusCrawler/1.0)';

const CORPUS_PROFILES = {
  policy: {
    key: 'policy',
    logPrefix: 'tbs-policy',
    displayName: 'TBS policy suite',
    outputDir: path.resolve(__dirname, '..', '..', 'data', 'tbs-policy'),
    sourceHost: 'www.tbs-sct.canada.ca',
    manifestScope: '/pol',
    startUrls: [
      'https://www.tbs-sct.canada.ca/pol/index-eng.aspx',
      'https://www.tbs-sct.canada.ca/pol/index-fra.aspx',
    ],
    allowedHosts: ['www.tbs-sct.canada.ca'],
    allowedPathPrefixes: ['/pol/'],
    blockedPathPatterns: [/\/rssfeeds-/i],
    blockedExtensions: DEFAULT_BLOCKED_EXTENSIONS,
    trackingQueryParams: DEFAULT_TRACKING_QUERY_PARAMS,
    preserveOnlyQueryParamsForPaths: [
      {
        pattern: /\/doc-(eng|fra)\.aspx$/i,
        keys: ['id'],
      },
    ],
    crawlerUserAgent: `${BASE_CRAWLER_USER_AGENT} NovaTbsPolicyCrawler/1.0`,
    defaultMaxPages: DEFAULT_MAX_PAGES,
    defaultChunkWords: DEFAULT_CHUNK_WORDS,
    defaultChunkOverlap: DEFAULT_CHUNK_OVERLAP,
    defaultTimeoutMs: DEFAULT_TIMEOUT_MS,
    defaultRetryCount: DEFAULT_RETRY_COUNT,
    minChunkWords: DEFAULT_MIN_CHUNK_WORDS,
    corpusTag: 'tbs_policy_suite',
    metadataTagField: 'policySuite',
    storageMetadataTagField: 'policy_suite',
    fileIdPrefix: 'tbs_policy_',
    defaultAgentId: process.env.POLICY_CORPUS_AGENT_ID || null,
    embedTimeoutMs: Number(process.env.TBS_POLICY_EMBED_TIMEOUT_MS || 0),
    missingAgentHint: 'Set POLICY_CORPUS_AGENT_ID to an existing agent before embedding.',
  },
  cba: {
    key: 'cba',
    logPrefix: 'tbs-cba',
    displayName: 'TBS collective agreements',
    outputDir: path.resolve(__dirname, '..', '..', 'data', 'tbs-cba'),
    sourceHost: 'www.canada.ca',
    manifestScope:
      '/en/treasury-board-secretariat/topics/pay/collective-agreements + /fr/secretariat-conseil-tresor/sujets/remuneration/conventions-collectives (excluding archived/archivees)',
    startUrls: [
      'https://www.canada.ca/en/treasury-board-secretariat/topics/pay/collective-agreements.html',
      'https://www.canada.ca/fr/secretariat-conseil-tresor/sujets/remuneration/conventions-collectives.html',
    ],
    allowedHosts: ['www.canada.ca'],
    allowedPathPrefixes: [
      '/en/treasury-board-secretariat/topics/pay/collective-agreements',
      '/fr/secretariat-conseil-tresor/sujets/remuneration/conventions-collectives',
    ],
    blockedPathPatterns: [/\/rssfeeds-/i, /\/(archived|archivees)(\/|\.|$)/i],
    blockedExtensions: DEFAULT_BLOCKED_EXTENSIONS,
    trackingQueryParams: DEFAULT_TRACKING_QUERY_PARAMS,
    preserveOnlyQueryParamsForPaths: [],
    crawlerUserAgent: `${BASE_CRAWLER_USER_AGENT} NovaTbsCbaCrawler/1.0`,
    defaultMaxPages: 900,
    defaultChunkWords: DEFAULT_CHUNK_WORDS,
    defaultChunkOverlap: DEFAULT_CHUNK_OVERLAP,
    defaultTimeoutMs: DEFAULT_TIMEOUT_MS,
    defaultRetryCount: DEFAULT_RETRY_COUNT,
    minChunkWords: DEFAULT_MIN_CHUNK_WORDS,
    corpusTag: 'tbs_collective_agreements',
    metadataTagField: 'collectiveAgreements',
    storageMetadataTagField: 'collective_agreements',
    fileIdPrefix: 'tbs_cba_',
    defaultAgentId: process.env.CBA_CORPUS_AGENT_ID || null,
    embedTimeoutMs: Number(
      process.env.TBS_CBA_EMBED_TIMEOUT_MS || process.env.TBS_POLICY_EMBED_TIMEOUT_MS || 0,
    ),
    missingAgentHint: 'Set CBA_CORPUS_AGENT_ID to an existing agent before embedding.',
  },
};

function cloneProfile(profile) {
  return {
    ...profile,
    startUrls: [...profile.startUrls],
    allowedHosts: [...profile.allowedHosts],
    allowedPathPrefixes: [...profile.allowedPathPrefixes],
    blockedPathPatterns: [...profile.blockedPathPatterns],
    blockedExtensions: [...profile.blockedExtensions],
    trackingQueryParams: [...profile.trackingQueryParams],
    preserveOnlyQueryParamsForPaths: [...profile.preserveOnlyQueryParamsForPaths],
  };
}

function getCorpusProfile(profileKey) {
  const normalizedKey = String(profileKey || '')
    .trim()
    .toLowerCase();
  const profile = CORPUS_PROFILES[normalizedKey];
  if (!profile) {
    throw new Error(`Unknown corpus profile: ${profileKey}`);
  }
  return cloneProfile(profile);
}

function listCorpusProfiles() {
  return Object.keys(CORPUS_PROFILES);
}

module.exports = {
  getCorpusProfile,
  listCorpusProfiles,
};
