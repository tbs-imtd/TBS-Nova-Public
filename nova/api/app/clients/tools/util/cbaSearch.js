const fs = require('fs');
const path = require('path');

const DEFAULT_PAY_INDEX_PATH = path.resolve(process.cwd(), 'data', 'tbs-cba', 'pay-rates.json');

const PAY_INTENT_PATTERN =
  /\b(pay|salary|rates?\s+of\s+pay|annual\s+rate|annual\s+salary|step|echelon|échelon|taux\s+de\s+rémunération|taux\s+de\s+remuneration|rémunération|remuneration)\b/i;

let cachedIndexPath = null;
let cachedIndexMtimeMs = null;
let cachedIndex = null;

function isCbaAgent(agentId) {
  const corpusAgentId = process.env.CBA_CORPUS_AGENT_ID;
  return corpusAgentId != null && corpusAgentId !== '' && agentId === corpusAgentId;
}

function normalizeAlias(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    parsed.hash = '';
    parsed.search = '';
    return parsed.toString();
  } catch (_error) {
    return rawUrl;
  }
}

function normalizeClassificationToken(value) {
  if (!value) {
    return null;
  }

  const source = String(value).toUpperCase();
  const hyphenMatch = source.match(/\b([A-Z]{1,6})\s*[- ]\s*(\d{1,2})\b/);
  if (hyphenMatch) {
    return `${hyphenMatch[1]}-${hyphenMatch[2].padStart(2, '0')}`;
  }

  const compactMatch = source.match(/\b([A-Z]{1,6})(\d{2})\b/);
  if (compactMatch) {
    return `${compactMatch[1]}-${compactMatch[2]}`;
  }

  return null;
}

function extractStep(query) {
  const stepMatch = String(query).match(/(?:\bstep\b|\béchelon\b|\bechelon\b)\s*(\d{1,2})/i);
  if (!stepMatch?.[1]) {
    return null;
  }

  const step = Number(stepMatch[1]);
  if (!Number.isFinite(step) || step <= 0) {
    return null;
  }

  return step;
}

function extractYear(query) {
  const yearMatch = String(query).match(/\b(20\d{2})\b/);
  if (!yearMatch?.[1]) {
    return null;
  }
  const year = Number(yearMatch[1]);
  if (!Number.isFinite(year)) {
    return null;
  }
  return year;
}

function extractClassifications(query) {
  const matches = new Set();
  const classRegex = /\b([A-Za-z]{1,6})\s*[- ]?\s*(\d{1,2})\b/g;
  let match;
  while ((match = classRegex.exec(String(query))) != null) {
    const normalized = normalizeClassificationToken(`${match[1]}-${match[2]}`);
    if (normalized) {
      matches.add(normalized);
    }
  }
  return [...matches];
}

function extractGroupCodes(query) {
  const queryText = String(query);
  const matches = new Set();

  const parentheticalRegex = /\(([A-Za-z]{1,6})\)/g;
  let parentheticalMatch;
  while ((parentheticalMatch = parentheticalRegex.exec(queryText)) != null) {
    const code = parentheticalMatch[1].toUpperCase();
    if (code.length >= 2 && code.length <= 6) {
      matches.add(code);
    }
  }

  const uppercaseCodeRegex = /\b([A-Z]{2,6})\b/g;
  let uppercaseCodeMatch;
  while ((uppercaseCodeMatch = uppercaseCodeRegex.exec(queryText)) != null) {
    matches.add(uppercaseCodeMatch[1]);
  }

  const phraseRegex =
    /\b([A-Za-z]{2,6})\b(?=\s+(?:group|collective agreement|agreement|classification|salary|pay|rates?))/gi;
  let phraseMatch;
  while ((phraseMatch = phraseRegex.exec(queryText)) != null) {
    matches.add(phraseMatch[1].toUpperCase());
  }

  return [...matches];
}

function extractCbaQuerySignals(query) {
  const queryText = String(query || '');
  const classifications = extractClassifications(queryText);
  const groupCodes = extractGroupCodes(queryText);
  for (const classification of classifications) {
    groupCodes.push(classification.split('-')[0]);
  }

  return {
    query: queryText,
    normalizedQuery: normalizeAlias(queryText),
    payIntent: PAY_INTENT_PATTERN.test(queryText),
    classifications,
    groupCodes: [...new Set(groupCodes)],
    step: extractStep(queryText),
    year: extractYear(queryText),
  };
}

function getPayIndexPath() {
  const raw = process.env.TBS_CBA_PAY_INDEX_PATH || DEFAULT_PAY_INDEX_PATH;
  return path.resolve(raw);
}

function loadCbaPayIndex() {
  const indexPath = getPayIndexPath();
  if (!fs.existsSync(indexPath)) {
    return null;
  }

  const stat = fs.statSync(indexPath);
  if (
    cachedIndex != null &&
    cachedIndexPath === indexPath &&
    cachedIndexMtimeMs != null &&
    stat.mtimeMs === cachedIndexMtimeMs
  ) {
    return cachedIndex;
  }

  const raw = fs.readFileSync(indexPath, 'utf8');
  const parsed = JSON.parse(raw);

  const pages = Array.isArray(parsed?.pages) ? parsed.pages : [];
  const payRates = Array.isArray(parsed?.payRates) ? parsed.payRates : [];
  if (pages.length === 0 || payRates.length === 0) {
    return null;
  }

  cachedIndexPath = indexPath;
  cachedIndexMtimeMs = stat.mtimeMs;
  cachedIndex = parsed;
  return parsed;
}

function buildFileMaps(files) {
  const byUrl = new Map();
  const byFileId = new Map();

  for (const file of files) {
    if (!file?.file_id) {
      continue;
    }
    byFileId.set(file.file_id, file);
    const normalizedUrl = normalizeUrl(file.citationUrl || '');
    if (!normalizedUrl) {
      continue;
    }
    if (!byUrl.has(normalizedUrl)) {
      byUrl.set(normalizedUrl, []);
    }
    byUrl.get(normalizedUrl).push(file);
  }

  return { byUrl, byFileId };
}

function collectCandidateUrls({ signals, payIndex }) {
  const candidates = new Set();
  const classificationMap = payIndex?.lookups?.classificationMap || {};
  const aliasMap = payIndex?.lookups?.aliasMap || {};

  for (const classification of signals.classifications) {
    for (const url of classificationMap[classification] || []) {
      candidates.add(normalizeUrl(url));
    }
  }

  for (const groupCode of signals.groupCodes) {
    const normalizedCode = normalizeAlias(groupCode);
    for (const url of aliasMap[normalizedCode] || []) {
      candidates.add(normalizeUrl(url));
    }
  }

  if (signals.normalizedQuery) {
    for (const page of payIndex.pages || []) {
      for (const alias of page.aliasesNormalized || []) {
        if (!alias || alias.length < 3) {
          continue;
        }
        if (signals.normalizedQuery.includes(alias)) {
          candidates.add(normalizeUrl(page.url));
        }
      }
    }
  }

  return [...candidates];
}

function prefilterCbaFiles({ files, query, payIndex }) {
  const signals = extractCbaQuerySignals(query);
  const candidateUrls = collectCandidateUrls({ signals, payIndex });
  if (candidateUrls.length === 0) {
    return {
      files,
      didFilter: false,
      candidateUrls,
      signals,
    };
  }

  const candidateSet = new Set(candidateUrls.map(normalizeUrl));
  const filteredFiles = files.filter((file) =>
    candidateSet.has(normalizeUrl(file.citationUrl || '')),
  );
  if (filteredFiles.length === 0) {
    return {
      files,
      didFilter: false,
      candidateUrls,
      signals,
    };
  }

  return {
    files: filteredFiles,
    didFilter: true,
    candidateUrls,
    signals,
  };
}

function chooseEffectiveLabel(records, targetYear) {
  if (records.length === 0) {
    return null;
  }

  const grouped = new Map();
  for (const record of records) {
    const key = `${record.sourceUrl}|${record.effectiveLabel}`;
    const existing = grouped.get(key);
    const score =
      (record.effectiveYear || 0) * 1000 + (record.tableOrder || 0) * 100 + (record.rowOrder || 0);
    if (!existing || score > existing.score) {
      grouped.set(key, {
        score,
        sourceUrl: record.sourceUrl,
        effectiveLabel: record.effectiveLabel,
        effectiveYear: record.effectiveYear || null,
      });
    }
  }

  const candidates = [...grouped.values()];
  const yearFiltered = targetYear
    ? candidates.filter((candidate) => candidate.effectiveYear === targetYear)
    : candidates;
  const pool = yearFiltered.length > 0 ? yearFiltered : candidates;
  pool.sort((a, b) => b.score - a.score);
  return pool[0] || null;
}

function selectRecordsForEffectiveLabel(records, selected) {
  if (!selected) {
    return [];
  }
  return records.filter(
    (record) =>
      normalizeUrl(record.sourceUrl) === normalizeUrl(selected.sourceUrl) &&
      record.effectiveLabel === selected.effectiveLabel,
  );
}

function findPageForUrl(payIndex, sourceUrl) {
  const normalizedSourceUrl = normalizeUrl(sourceUrl);
  return (
    (payIndex.pages || []).find((page) => normalizeUrl(page.url) === normalizedSourceUrl) || null
  );
}

function resolveCbaPayLookup({ query, files, payIndex }) {
  const signals = extractCbaQuerySignals(query);
  if (!signals.payIntent) {
    return null;
  }

  const targetClassification = signals.classifications[0] || null;
  if (!targetClassification) {
    return null;
  }

  const allRates = (payIndex.payRates || []).filter(
    (rate) => rate.classification === targetClassification,
  );
  if (allRates.length === 0) {
    return {
      type: 'not_found',
      classification: targetClassification,
      step: signals.step,
      year: signals.year,
      message:
        `I could not find a pay table for ${targetClassification} in the indexed collective agreements. ` +
        'Try confirming the classification code or ask me to find the relevant agreement first.',
    };
  }

  const selectedLabel = chooseEffectiveLabel(allRates, signals.year);
  const scopedRates = selectRecordsForEffectiveLabel(allRates, selectedLabel);
  if (scopedRates.length === 0) {
    return null;
  }

  const sourceUrl = selectedLabel?.sourceUrl || scopedRates[0].sourceUrl;
  const pageMetadata = findPageForUrl(payIndex, sourceUrl);
  const fileMaps = buildFileMaps(files);
  const sourceFiles = fileMaps.byUrl.get(normalizeUrl(sourceUrl)) || [];
  const sourceFile = sourceFiles[0] || null;

  const classificationSteps = [
    ...new Set(scopedRates.map((rate) => Number(rate.step)).filter(Number.isFinite)),
  ].sort((a, b) => a - b);

  if (signals.step != null) {
    const exact = scopedRates.find((rate) => Number(rate.step) === Number(signals.step));
    if (!exact) {
      const rangeLabel =
        classificationSteps.length > 0
          ? `available steps are ${classificationSteps[0]}-${classificationSteps[classificationSteps.length - 1]}`
          : 'no valid steps were found';
      return {
        type: 'clarify',
        classification: targetClassification,
        step: signals.step,
        year: signals.year,
        sourceUrl,
        pageTitle: pageMetadata?.title || scopedRates[0].title,
        sourceFile,
        message: `I found ${targetClassification} rates for "${selectedLabel.effectiveLabel}", but step ${signals.step} is not listed (${rangeLabel}).`,
      };
    }

    return {
      type: 'exact',
      classification: targetClassification,
      step: exact.step,
      year: signals.year,
      sourceUrl,
      pageTitle: pageMetadata?.title || exact.title,
      sourceFile,
      effectiveLabel: exact.effectiveLabel,
      amount: exact.amount,
      displayAmount: exact.displayAmount || exact.amount.toLocaleString('en-CA'),
      contentSnippet:
        `Table: ${targetClassification} annual rates of pay. ` +
        `Effective: ${exact.effectiveLabel}. Step ${exact.step}: $${exact.displayAmount || exact.amount.toLocaleString('en-CA')}.`,
    };
  }

  const numericRates = scopedRates.filter((rate) => Number.isFinite(rate.amount));
  if (numericRates.length === 0) {
    return null;
  }

  const minRate = numericRates.reduce((lowest, rate) =>
    rate.amount < lowest.amount ? rate : lowest,
  );
  const maxRate = numericRates.reduce((highest, rate) =>
    rate.amount > highest.amount ? rate : highest,
  );

  return {
    type: 'range',
    classification: targetClassification,
    step: null,
    year: signals.year,
    sourceUrl,
    pageTitle: pageMetadata?.title || minRate.title,
    sourceFile,
    effectiveLabel: minRate.effectiveLabel,
    minAmount: minRate.amount,
    maxAmount: maxRate.amount,
    minStep: minRate.step,
    maxStep: maxRate.step,
    contentSnippet:
      `Table: ${targetClassification} annual rates of pay. Effective: ${minRate.effectiveLabel}. ` +
      `Step range ${minRate.step}-${maxRate.step}: $${minRate.displayAmount || minRate.amount.toLocaleString('en-CA')}` +
      ` to $${maxRate.displayAmount || maxRate.amount.toLocaleString('en-CA')}.`,
  };
}

function tokenizeLexical(value) {
  return normalizeAlias(value)
    .split(' ')
    .filter((token) => token.length >= 3);
}

function scoreLexicalMatch(resultContent, querySignals) {
  const queryTokens = tokenizeLexical(querySignals.query);
  if (queryTokens.length === 0) {
    return 0;
  }

  const contentNorm = normalizeAlias(resultContent);
  let matches = 0;
  for (const token of queryTokens) {
    if (contentNorm.includes(token)) {
      matches += 1;
    }
  }

  let classificationBoost = 0;
  for (const classification of querySignals.classifications) {
    const compact = classification.replace('-', '').toLowerCase();
    if (contentNorm.includes(classification.toLowerCase()) || contentNorm.includes(compact)) {
      classificationBoost = 0.2;
      break;
    }
  }

  return matches / queryTokens.length + classificationBoost;
}

module.exports = {
  extractCbaQuerySignals,
  isCbaAgent,
  loadCbaPayIndex,
  prefilterCbaFiles,
  resolveCbaPayLookup,
  scoreLexicalMatch,
  normalizeUrl,
};
