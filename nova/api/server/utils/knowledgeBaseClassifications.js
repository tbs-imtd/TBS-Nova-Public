const ALLOWED_DATA_CLASSIFICATIONS = ['unclassified', 'protected_b'];

const sortDataClassifications = (values) =>
  ALLOWED_DATA_CLASSIFICATIONS.filter((classification) => values.includes(classification));

const expandClassificationToken = (value) => {
  if (typeof value !== 'string') {
    return [];
  }
  const normalized = value.trim().toLowerCase();
  if (normalized === 'both') {
    return [...ALLOWED_DATA_CLASSIFICATIONS];
  }
  return ALLOWED_DATA_CLASSIFICATIONS.includes(normalized) ? [normalized] : [];
};

/** Coerce stored/API values into a unique allowed classification array. */
const normalizeDataClassifications = (value) => {
  let tokens;
  if (Array.isArray(value)) {
    tokens = value;
  } else if (value == null) {
    tokens = [];
  } else {
    tokens = [value];
  }

  const unique = [];
  for (const token of tokens) {
    for (const classification of expandClassificationToken(token)) {
      if (!unique.includes(classification)) {
        unique.push(classification);
      }
    }
  }
  return unique.length > 0 ? sortDataClassifications(unique) : null;
};

/**
 * Validate a write payload. Accepts an array of allowed values, or a legacy
 * scalar string (`unclassified` | `protected_b` | `both`).
 */
const parseDataClassifications = (value) => {
  if (Array.isArray(value)) {
    if (value.length === 0) {
      return null;
    }
    const unique = [];
    for (const entry of value) {
      if (typeof entry !== 'string') {
        return null;
      }
      const normalized = entry.trim().toLowerCase();
      if (!ALLOWED_DATA_CLASSIFICATIONS.includes(normalized)) {
        return null;
      }
      if (!unique.includes(normalized)) {
        unique.push(normalized);
      }
    }
    return unique.length > 0 ? sortDataClassifications(unique) : null;
  }

  if (typeof value === 'string') {
    return normalizeDataClassifications(value);
  }

  return null;
};

/**
 * Match KBs that grant access to the requested chat classification.
 * Works for array storage and legacy scalar/`both` values.
 */
const buildKnowledgeBaseClassificationAccessFilter = (requestedClassification) => {
  if (requestedClassification === 'protected_b') {
    return {
      $or: [{ dataClassification: 'protected_b' }, { dataClassification: 'both' }],
    };
  }
  return {
    $or: [
      { dataClassification: 'unclassified' },
      { dataClassification: 'both' },
      { dataClassification: { $exists: false } },
    ],
  };
};

module.exports = {
  ALLOWED_DATA_CLASSIFICATIONS,
  normalizeDataClassifications,
  parseDataClassifications,
  buildKnowledgeBaseClassificationAccessFilter,
};
