import i18n from './i18n';
import English from './en/translation.json';
import French from './fr/translation.json';

type I18nRuntime = {
  isInitialized: boolean;
  init: () => Promise<unknown>;
  changeLanguage: (lang: string) => Promise<unknown>;
  t: (phraseKey: string) => string;
};

const runtimeI18n = i18n as I18nRuntime;

describe('i18next translation tests', () => {
  const englishKeys = Object.keys(English).sort();
  const frenchKeys = Object.keys(French).sort();

  // Ensure i18next is initialized before any tests run
  beforeAll(async () => {
    if (!runtimeI18n.isInitialized) {
      await runtimeI18n.init();
    }
  });

  it('keeps English and French translation keys aligned', () => {
    expect(frenchKeys).toEqual(englishKeys);
  });

  it('returns the English resource value for every key when English is active', () => {
    runtimeI18n.changeLanguage('en');

    for (const key of englishKeys) {
      expect(runtimeI18n.t(key)).toBe(English[key as keyof typeof English]);
    }
  });

  it('returns the French resource value for every key when French is active', () => {
    runtimeI18n.changeLanguage('fr');

    for (const key of frenchKeys) {
      expect(runtimeI18n.t(key)).toBe(French[key as keyof typeof French]);
    }
  });

  it('falls back to English for an invalid language code', () => {
    runtimeI18n.changeLanguage('invalid-code');
    expect(runtimeI18n.t('com_ui_examples')).toBe(English.com_ui_examples);
  });
});
