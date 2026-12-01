/**
 * Bilingual static labels for the compact "Unclassified Only" composer legend.
 */

interface ClassificationMessage {
  en: string;
  fr: string;
}

/**
 * Persistent lead line shown in the ticker so the core policy is always visible.
 * Keep this short, explicit, and easy to scan.
 */
export const CLASSIFICATION_ANCHOR: ClassificationMessage = {
  en: 'UNCLASSIFIED ONLY',
  fr: 'NON CLASSIFIÉ SEULEMENT',
};

export const CLASSIFICATION_NO_PROTECTED_B: ClassificationMessage = {
  en: 'NO PROTECTED B',
  fr: 'PAS DE PROTÉGÉ B',
};

const isFrenchLanguage = (lang: string) => lang?.toLowerCase().startsWith('fr');

/**
 * Return the localized static anchor line used in the composer legend.
 */
export function getLocalizedAnchor(lang: string): string {
  return isFrenchLanguage(lang) ? CLASSIFICATION_ANCHOR.fr : CLASSIFICATION_ANCHOR.en;
}

export function getLocalizedNoProtectedB(lang: string): string {
  return isFrenchLanguage(lang)
    ? CLASSIFICATION_NO_PROTECTED_B.fr
    : CLASSIFICATION_NO_PROTECTED_B.en;
}
