import Cookies from 'js-cookie';
import { atomWithLocalStorage } from './utils';

export const normalizeSupportedLanguage = (lang?: string | null) =>
  (lang ?? '').toLowerCase().startsWith('fr') ? 'fr-FR' : 'en-US';

const getStoredLanguage = () => {
  const cookieLang = Cookies.get('lang');
  if (cookieLang) {
    return cookieLang;
  }

  const localStorageLang = localStorage.getItem('lang');
  if (!localStorageLang) {
    return navigator.language || navigator.languages[0];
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

export default { lang };
