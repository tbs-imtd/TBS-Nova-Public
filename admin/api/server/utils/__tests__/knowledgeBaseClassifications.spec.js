const {
  normalizeDataClassifications,
  parseDataClassifications,
  buildKnowledgeBaseClassificationAccessFilter,
} = require('../knowledgeBaseClassifications');

describe('knowledgeBaseClassifications', () => {
  describe('normalizeDataClassifications', () => {
    it('normalizes arrays, scalars, and legacy both', () => {
      expect(normalizeDataClassifications(['unclassified', 'protected_b'])).toEqual([
        'unclassified',
        'protected_b',
      ]);
      expect(normalizeDataClassifications('protected_b')).toEqual(['protected_b']);
      expect(normalizeDataClassifications('both')).toEqual(['unclassified', 'protected_b']);
      expect(normalizeDataClassifications(undefined)).toBeNull();
    });
  });

  describe('parseDataClassifications', () => {
    it('accepts non-empty arrays of allowed values', () => {
      expect(parseDataClassifications(['unclassified'])).toEqual(['unclassified']);
      expect(parseDataClassifications(['protected_b', 'unclassified'])).toEqual([
        'unclassified',
        'protected_b',
      ]);
    });

    it('accepts legacy scalar strings', () => {
      expect(parseDataClassifications('PROTECTED_B')).toEqual(['protected_b']);
      expect(parseDataClassifications(' Both ')).toEqual(['unclassified', 'protected_b']);
    });

    it('rejects empty or invalid values', () => {
      expect(parseDataClassifications([])).toBeNull();
      expect(parseDataClassifications(['secret'])).toBeNull();
      expect(parseDataClassifications(['unclassified', 'secret'])).toBeNull();
      expect(parseDataClassifications(null)).toBeNull();
    });
  });

  describe('buildKnowledgeBaseClassificationAccessFilter', () => {
    it('matches protected_b access for Protected B chats', () => {
      expect(buildKnowledgeBaseClassificationAccessFilter('protected_b')).toEqual({
        $or: [{ dataClassification: 'protected_b' }, { dataClassification: 'both' }],
      });
    });

    it('matches unclassified access for unclassified chats', () => {
      expect(buildKnowledgeBaseClassificationAccessFilter('unclassified')).toEqual({
        $or: [
          { dataClassification: 'unclassified' },
          { dataClassification: 'both' },
          { dataClassification: { $exists: false } },
        ],
      });
    });
  });
});
