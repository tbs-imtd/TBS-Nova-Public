import { useCallback, useEffect } from 'react';
import { TOptions } from 'i18next';
import { useRecoilValue } from 'recoil';
import { useTranslation as useI18nextTranslation } from 'react-i18next';
import store from '~/store';

export type TranslationKeys = string;

type TranslationRuntime = {
  t: (phraseKey: string, options?: TOptions) => string;
  i18n: {
    language: string;
    changeLanguage: (lang: string) => void;
  };
};

const useRuntimeTranslation = useI18nextTranslation as () => TranslationRuntime;

export default function useLocalize() {
  const lang = useRecoilValue(store.lang);
  const { t, i18n } = useRuntimeTranslation();

  useEffect(() => {
    if (i18n.language !== lang) {
      i18n.changeLanguage(lang);
    }
  }, [lang, i18n]);

  return useCallback(
    (phraseKey: TranslationKeys, options?: TOptions) => t(String(phraseKey), options),
    [t],
  );
}
