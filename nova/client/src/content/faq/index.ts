import enContent, { getEnContent } from './en';
import frContent, { getFrContent } from './fr';
import type { FAQContent } from './types';
export { validateFAQContent, validateFAQLocaleParity } from '../learning/validation';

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
export type {
  FAQCategory,
  FAQCategoryDraft,
  FAQCategoryId,
  FAQContent,
  FAQContentDraft,
  FAQContentExtension,
  FAQExperienceLabels,
  FAQItem,
  FAQItemDraft,
  FAQItemMetadata,
  FAQItemMetadataResolver,
} from './types';
