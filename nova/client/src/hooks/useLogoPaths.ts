import { useMemo } from 'react';
import { useRecoilValue } from 'recoil';
import store from '~/store';

/**
 * Logo path configuration for the active language.
 * We expose both light (navy) and dark (white) variants for consistent theming.
 */
interface LogoPaths {
  /** Logo path for light backgrounds. */
  logoNavy: string;
  /** Logo path for dark backgrounds. */
  logoWhite: string;
  /** Text-only wordmark path for sidebar/header compositions. */
  wordmarkText: string;
}

/**
 * English (default) branding assets.
 */
const ENGLISH_LOGOS: LogoPaths = {
  logoNavy: '/assets/nova-identifier-en.svg',
  logoWhite: '/assets/nova-identifier-en.svg',
  wordmarkText: '/assets/nova-wordmark-text-en.svg',
};

/**
 * French branding assets.
 */
const FRENCH_LOGOS: LogoPaths = {
  logoNavy: '/assets/nova-identifier-fr.svg',
  logoWhite: '/assets/nova-identifier-fr.svg',
  wordmarkText: '/assets/nova-wordmark-text-fr.svg',
};

/**
 * Returns the correct logo paths based on the user's language selection.
 * French locales get SCT branding; all other languages fall back to TBS branding.
 */
export default function useLogoPaths(): LogoPaths {
  const langcode = useRecoilValue(store.lang);

  const logoPaths = useMemo(() => {
    // Normalize to safely detect any French locale (fr, fr-CA, fr-FR, etc.).
    const normalizedLang = (langcode ?? '').toLowerCase();
    const isFrench = normalizedLang.startsWith('fr');

    return isFrench ? FRENCH_LOGOS : ENGLISH_LOGOS;
  }, [langcode]);

  return logoPaths;
}
