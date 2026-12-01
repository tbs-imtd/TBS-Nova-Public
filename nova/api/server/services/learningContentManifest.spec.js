const fs = require('fs');
const {
  MANIFEST_PATH,
  getLearningContentManifest,
  isKnownModuleId,
  isKnownPathId,
  isKnownLabId,
  isKnownKnowledgeCheckId,
  isKnownHelpId,
  getModuleAudience,
  getPathAudience,
  getKnowledgeCheckAudience,
  resetLearningContentManifestCache,
} = require('./learningContentManifest');

describe('learning content manifest', () => {
  afterEach(() => {
    jest.restoreAllMocks();
    resetLearningContentManifestCache();
  });

  it('loads the generated manifest', () => {
    const manifest = getLearningContentManifest();
    expect(manifest.contentVersion).toEqual(expect.any(String));
    expect(Object.keys(manifest.modules).length).toBeGreaterThan(0);
    expect(Object.keys(manifest.paths).length).toBeGreaterThan(0);
    expect(Object.keys(manifest.labs).length).toBeGreaterThan(0);
    expect(manifest.helpIds.size).toBeGreaterThan(0);
  });

  it('recognizes shipped identifiers and rejects fabricated ones', () => {
    expect(isKnownModuleId('getting-started')).toBe(true);
    expect(isKnownPathId('first-15-minutes')).toBe(true);
    expect(isKnownModuleId('totally-made-up-module')).toBe(false);
    expect(isKnownPathId('totally-made-up-path')).toBe(false);
    expect(isKnownLabId('totally-made-up-lab')).toBe(false);
    expect(isKnownKnowledgeCheckId('totally-made-up-check')).toBe(false);
    expect(isKnownHelpId('totally-made-up-help')).toBe(false);
  });

  it('exposes content audiences for server-derived events', () => {
    expect(getModuleAudience('getting-started')).toBe('beginner');
    expect(getPathAudience('first-15-minutes')).toEqual(expect.any(String));
    expect(getModuleAudience('totally-made-up-module')).toBeNull();
  });

  it('resolves knowledge check audiences from the related module', () => {
    const manifest = getLearningContentManifest();
    const [checkId, check] = Object.entries(manifest.knowledgeChecks)[0];
    expect(getKnowledgeCheckAudience(checkId)).toBe(getModuleAudience(check.moduleId));
  });

  it('rejects identifiers when the manifest cannot be read', () => {
    const readFileSync = fs.readFileSync;
    jest.spyOn(fs, 'readFileSync').mockImplementation((requestedPath, ...args) => {
      if (requestedPath === MANIFEST_PATH) {
        throw new Error('missing manifest');
      }
      return readFileSync(requestedPath, ...args);
    });
    resetLearningContentManifestCache();

    expect(isKnownModuleId('getting-started')).toBe(false);
    expect(isKnownModuleId('totally-made-up-module')).toBe(false);
    expect(isKnownHelpId('totally-made-up-help')).toBe(false);
    expect(getModuleAudience('getting-started')).toBeNull();
  });
});
