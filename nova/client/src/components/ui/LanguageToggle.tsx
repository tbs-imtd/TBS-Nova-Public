import { useCallback } from 'react';
import Cookies from 'js-cookie';
import { useRecoilState } from 'recoil';
import { useLocalize } from '~/hooks';
import store from '~/store';
import { cn } from '~/utils';

export default function LanguageToggle({ className }: { className?: string }) {
  const localize = useLocalize();
  const [lang, setLang] = useRecoilState(store.lang);
  const normalizedLang = (lang ?? '').toLowerCase();
  const isFrench = normalizedLang.startsWith('fr');
  const nextLangValue = isFrench ? 'en-US' : 'fr-FR';
  const nextLangLabel = (
    isFrench ? localize('com_nav_lang_english') : localize('com_nav_lang_french')
  ).trim();

  const handleLanguageToggle = useCallback(() => {
    requestAnimationFrame(() => {
      document.documentElement.lang = nextLangValue;
    });
    setLang(nextLangValue);
    Cookies.set('lang', nextLangValue, { expires: 365 });
    localStorage.setItem('lang', nextLangValue);
  }, [nextLangValue, setLang]);

  return (
    <button
      type="button"
      onClick={handleLanguageToggle}
      className={cn(
        'inline-flex h-9 items-center justify-center rounded-lg border border-border-light bg-surface-secondary px-3 py-2 text-sm font-medium text-text-primary outline-none transition-all ease-in-out hover:bg-surface-hover focus:outline-none focus-visible:!outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-gc-navy dark:focus-visible:ring-gc-navy-light',
        className,
      )}
      aria-label={`${localize('com_nav_language')}: ${nextLangLabel}`}
    >
      {nextLangLabel}
    </button>
  );
}
