import { useEffect } from 'react';
import { useRecoilValue, useSetRecoilState } from 'recoil';
import i18n from '~/locales/i18n';
import store from '~/store';
import { normalizeSupportedLanguage } from '~/store/language';

export default function LanguageSync() {
  const lang = useRecoilValue(store.lang);
  const setLanguageLoading = useSetRecoilState(store.languageLoading);

  useEffect(() => {
    const normalizedLanguage = normalizeSupportedLanguage(lang);
    document.documentElement.lang = normalizedLanguage;

    if (normalizeSupportedLanguage(i18n.language) === normalizedLanguage) {
      setLanguageLoading(false);
      return;
    }

    let isCurrentRequest = true;
    setLanguageLoading(true);

    i18n
      .changeLanguage(normalizedLanguage)
      .catch((error) => {
        console.error('[i18n] Failed to change language', error);
      })
      .finally(() => {
        if (isCurrentRequest) {
          setLanguageLoading(false);
        }
      });

    return () => {
      isCurrentRequest = false;
    };
  }, [lang, setLanguageLoading]);

  return null;
}
