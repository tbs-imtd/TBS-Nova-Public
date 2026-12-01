const fs = require('fs');
const path = require('path');
const { logger } = require('@librechat/data-schemas');

const MANIFEST_PATH = path.join(__dirname, '..', '..', 'data', 'learningContentManifest.json');

const EMPTY_MANIFEST = {
  contentVersion: null,
  modules: {},
  paths: {},
  labs: {},
  knowledgeChecks: {},
  helpIds: [],
};

let cachedManifest;

/**
 * Loads the generated content manifest once per process. A missing or corrupt
 * manifest degrades to "no known ids", which callers reject so fabricated
 * identifiers cannot enter progress or analytics when deployment artifacts drift.
 */
const getLearningContentManifest = () => {
  if (cachedManifest !== undefined) {
    return cachedManifest;
  }

  try {
    const raw = fs.readFileSync(MANIFEST_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    cachedManifest = {
      contentVersion: parsed.contentVersion ?? null,
      modules: parsed.modules ?? {},
      paths: parsed.paths ?? {},
      labs: parsed.labs ?? {},
      knowledgeChecks: parsed.knowledgeChecks ?? {},
      helpIds: new Set(parsed.helpIds ?? []),
    };
  } catch (error) {
    logger.warn(
      '[learningContentManifest] Unable to load learning content manifest; ' +
        'identifiers will be rejected. Run `npm run build:learning-manifest`.',
      error,
    );
    cachedManifest = { ...EMPTY_MANIFEST, helpIds: new Set() };
  }

  return cachedManifest;
};

const isKnownId = (collection, id) =>
  collection instanceof Set ? collection.has(id) : Object.hasOwn(collection, id);

const isKnownModuleId = (id) => isKnownId(getLearningContentManifest().modules, id);
const isKnownPathId = (id) => isKnownId(getLearningContentManifest().paths, id);
const isKnownLabId = (id) => isKnownId(getLearningContentManifest().labs, id);
const isKnownKnowledgeCheckId = (id) => isKnownId(getLearningContentManifest().knowledgeChecks, id);
const isKnownHelpId = (id) => isKnownId(getLearningContentManifest().helpIds, id);

const getModuleAudience = (id) => getLearningContentManifest().modules[id]?.audience ?? null;
const getPathAudience = (id) => getLearningContentManifest().paths[id]?.audience ?? null;
const getLabAudience = (id) => getLearningContentManifest().labs[id]?.audience ?? null;
const getKnowledgeCheckAudience = (id) =>
  getLearningContentManifest().knowledgeChecks[id]?.audience ?? null;
const getModuleDefinition = (id) => getLearningContentManifest().modules[id] ?? null;
const getPathDefinition = (id) => getLearningContentManifest().paths[id] ?? null;
const getLabDefinition = (id) => getLearningContentManifest().labs[id] ?? null;
const getKnowledgeCheckDefinition = (id) =>
  getLearningContentManifest().knowledgeChecks[id] ?? null;

/** Test seam: forces the next call to re-read the manifest from disk. */
const resetLearningContentManifestCache = () => {
  cachedManifest = undefined;
};

module.exports = {
  MANIFEST_PATH,
  getLearningContentManifest,
  isKnownModuleId,
  isKnownPathId,
  isKnownLabId,
  isKnownKnowledgeCheckId,
  isKnownHelpId,
  getModuleAudience,
  getPathAudience,
  getLabAudience,
  getKnowledgeCheckAudience,
  getModuleDefinition,
  getPathDefinition,
  getLabDefinition,
  getKnowledgeCheckDefinition,
  resetLearningContentManifestCache,
};
