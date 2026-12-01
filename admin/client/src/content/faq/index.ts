import enContent, { getEnContent } from './en';
import frContent, { getFrContent } from './fr';
import type { FAQContent } from './types';

const isFrench = (langcode?: string) => (langcode ?? '').toLowerCase().startsWith('fr');

type GetFAQContentOptions = {
  langcode?: string;
  protectedBEnabled?: boolean;
};

export const getFAQContent = ({
  langcode,
  protectedBEnabled = false,
}: GetFAQContentOptions = {}): FAQContent =>
  isFrench(langcode) ? getFrContent(protectedBEnabled) : getEnContent(protectedBEnabled);

export { enContent, frContent, getEnContent, getFrContent };
export type { FAQCategory, FAQCategoryId, FAQContent, FAQItem } from './types';
