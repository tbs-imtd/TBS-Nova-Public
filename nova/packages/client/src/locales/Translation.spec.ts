// Unmock react-i18next for this test file since we're testing actual i18n functionality
jest.unmock('react-i18next');

import i18n from './i18n';
import English from './en/translation.json';
import French from './fr/translation.json';

describe('i18next translation tests', () => {
  const englishKeys = Object.keys(English).sort();
  const frenchKeys = Object.keys(French).sort();

  // Ensure i18next is initialized before any tests run
  beforeAll(async () => {
    if (!i18n.isInitialized) {
      await i18n.init();
    }
  });

  it('keeps English and French translation keys aligned', () => {
    expect(frenchKeys).toEqual(englishKeys);
  });

  it('returns the English resource value for every key when English is active', () => {
    i18n.changeLanguage('en');

    for (const key of englishKeys) {
      expect(i18n.t(key)).toBe(English[key as keyof typeof English]);
    }
  });

  it('returns the French resource value for every key when French is active', () => {
    i18n.changeLanguage('fr');

    for (const key of frenchKeys) {
      expect(i18n.t(key)).toBe(French[key as keyof typeof French]);
    }
  });

  it('falls back to English for an invalid language code', () => {
    i18n.changeLanguage('invalid-code');
    expect(i18n.t('com_ui_cancel')).toBe(English.com_ui_cancel);
  });
});
