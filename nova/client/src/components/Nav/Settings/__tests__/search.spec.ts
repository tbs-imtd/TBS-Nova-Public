import { normalize, matchesQuery, filterSettings } from '../search';
import { registry } from '../registry';

const ctx = {
  balanceEnabled: true,
  hasAnyPersonalizationFeature: true,
  hasMemoryOptOut: true,
  hasRemoteAgents: true,
  hasUserProvidedEndpoints: true,
  hasMultiConvo: true,
  hasPrompts: true,
  hasSkills: true,
  isLocalProvider: true,
  twoFactorEnabled: true,
  allowAccountDeletion: false,
  aboutEnabled: true,
  engineTTS: 'browser',
};

describe('normalize', () => {
  it('lowercases and strips diacritics', () => {
    expect(normalize('Café')).toBe('cafe');
    expect(normalize('  Théme  ')).toBe('theme');
  });
});

describe('matchesQuery', () => {
  const haystack = { label: 'Theme', keywords: ['dark', 'light', 'appearance'] };

  it('matches the label case-insensitively', () => {
    expect(matchesQuery('the', haystack)).toBe(true);
    expect(matchesQuery('THEME', haystack)).toBe(true);
  });

  it('matches a keyword synonym', () => {
    expect(matchesQuery('dark', haystack)).toBe(true);
  });

  it('returns false when nothing matches', () => {
    expect(matchesQuery('zzz', haystack)).toBe(false);
  });

  it('matches everything on empty query', () => {
    expect(matchesQuery('', haystack)).toBe(true);
    expect(matchesQuery('   ', haystack)).toBe(true);
  });
});

describe('filterSettings', () => {
  const localize = (key: (typeof registry)[number]['labelKey']) => key;

  it('does not return entries from a hidden tab', () => {
    expect(filterSettings(registry, 'prompt', ctx, localize)).toEqual([]);
  });

  it('does not return technical entries hidden from Nova users', () => {
    expect(filterSettings(registry, 'credentials', ctx, localize)).toEqual([]);
  });
});
