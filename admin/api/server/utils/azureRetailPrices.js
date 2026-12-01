const { normalizeAzureModelKey } = require('librechat-data-provider');

const TOKENS_PER_MILLION = 1000;
const SUPPORTED_UNIT_OF_MEASURE = '1K';

/**
 * Meters Nova never bills through the standard input/output/cached rates. Fine-tuning, batch,
 * provisioned capacity, and the audio/image/realtime families all price on different axes.
 */
const EXCLUDED_METER_PATTERN =
  /\b(ft|grdr|training|hosting|batch|prvw)\b|provisioned|assistants|code-interpreter|file-search|realtime|\brt\b|aud|audio|transcribe|tts|image|embedding|whisper|computer-use|deep research/i;

const KIND_PATTERNS = [
  { kind: 'cached', pattern: /\b(?:cached|cchd)\s+(?:inp|inpt|input)\b/ },
  { kind: 'output', pattern: /\b(?:outp|output)\b/ },
  { kind: 'input', pattern: /\b(?:inp|inpt|input)\b/ },
];

const SCOPE_PATTERN = /\b(?:glbl|global|regnl|regional|datazone|data\s+zone)\b/g;

/**
 * Azure publishes one meter per model and price component, with no stable machine-readable link
 * back to a deployment name. Parsing the human-facing meter name is the only available join.
 */
const parseMeterName = (meterName) => {
  if (typeof meterName !== 'string' || meterName.trim() === '') {
    return null;
  }
  if (EXCLUDED_METER_PATTERN.test(meterName)) {
    return null;
  }

  const normalized = meterName
    .toLowerCase()
    .replace(/[-_]+/g, ' ')
    .replace(/\btokens\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const match = KIND_PATTERNS.find((candidate) => candidate.pattern.test(normalized));
  if (match == null) {
    return null;
  }

  const modelName = normalized
    .replace(match.pattern, ' ')
    .replace(SCOPE_PATTERN, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (modelName === '') {
    return null;
  }

  return { kind: match.kind, modelKey: normalizeAzureModelKey(modelName) };
};

const RATE_FIELD_BY_KIND = {
  input: 'inputCadPerMillion',
  output: 'outputCadPerMillion',
  cached: 'cachedInputCadPerMillion',
};

/**
 * Collapses Azure retail meters into one suggestion per model. Meters are priced per 1K tokens
 * while the pricing tab is per million, and the lowest rate wins when regions disagree.
 */
const buildPriceSuggestions = (items) => {
  const suggestionsByModelKey = new Map();

  for (const item of items ?? []) {
    if (item?.unitOfMeasure !== SUPPORTED_UNIT_OF_MEASURE) {
      continue;
    }
    const price = item?.retailPrice;
    if (typeof price !== 'number' || !Number.isFinite(price) || price < 0) {
      continue;
    }

    const parsed = parseMeterName(item.meterName);
    if (parsed == null) {
      continue;
    }

    const field = RATE_FIELD_BY_KIND[parsed.kind];
    const cadPerMillion = price * TOKENS_PER_MILLION;
    const existing = suggestionsByModelKey.get(parsed.modelKey) ?? { modelKey: parsed.modelKey };

    if (existing[field] == null || cadPerMillion < existing[field]) {
      existing[field] = cadPerMillion;
    }
    suggestionsByModelKey.set(parsed.modelKey, existing);
  }

  return [...suggestionsByModelKey.values()].sort((left, right) =>
    left.modelKey.localeCompare(right.modelKey),
  );
};

module.exports = {
  SUPPORTED_UNIT_OF_MEASURE,
  TOKENS_PER_MILLION,
  buildPriceSuggestions,
  parseMeterName,
};
