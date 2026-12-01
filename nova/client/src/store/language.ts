import { atom } from 'recoil';
import Cookies from 'js-cookie';
import { atomWithLocalStorage } from './utils';

export const normalizeSupportedLanguage = (lang?: string | null) =>
  (lang ?? '').toLowerCase().startsWith('fr') ? 'fr-FR' : 'en-US';

const getStoredLanguage = () => {
  const cookieLang = Cookies.get('lang');
  if (cookieLang) {
    return cookieLang;
  }

  if (typeof localStorage === 'undefined') {
    return typeof navigator !== 'undefined'
      ? navigator.language || navigator.languages?.[0]
      : undefined;
  }

  const localStorageLang = localStorage.getItem('lang');
  if (!localStorageLang) {
    return typeof navigator !== 'undefined'
      ? navigator.language || navigator.languages?.[0]
      : undefined;
  }

  try {
    return JSON.parse(localStorageLang);
  } catch {
    return localStorageLang;
  }
};

const defaultLang = () => {
  return normalizeSupportedLanguage(getStoredLanguage());
};

const lang = atomWithLocalStorage('lang', defaultLang());
const languageLoading = atom<boolean>({
  key: 'languageLoading',
  default: false,
});

export default { lang, languageLoading };
