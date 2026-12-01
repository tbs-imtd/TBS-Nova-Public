import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

// Import your JSON translations
// Nova ships only English and French (Canada's two official languages).
import translationEn from './en/translation.json';
import translationFr from './fr/translation.json';

export const defaultNS = 'translation';

export const resources = {
  en: { translation: translationEn },
  fr: { translation: translationFr },
} as const;

export const i18nInitPromise = i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    fallbackLng: {
      default: ['en'],
    },
    fallbackNS: 'translation',
    ns: ['translation'],
    debug: false,
    defaultNS,
    resources,
    interpolation: { escapeValue: false },
  });

export async function initializeI18n() {
  await i18nInitPromise;
  return i18n.language;
}

export default i18n;
