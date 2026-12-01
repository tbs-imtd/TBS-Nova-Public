import type {
  ContentGovernance,
  LearningApplicability,
  LearningLabId,
  LearningModuleId,
  LearningRole,
  LearningSource,
} from '../learning/types';

export type FAQCategoryId =
  | 'getting-started'
  | 'privacy-security'
  | 'conversations-prompts'
  | 'files-documents'
  | 'models-features'
  | 'research-evidence'
  | 'agents-workflows'
  | 'accessibility-official-languages'
  | 'troubleshooting'
  | 'policies-responsible-use';

export interface FAQItemDraft {
  id: string;
  question: string;
  answer: string;
}

export interface FAQItemMetadata {
  keywords: string[];
  roles: LearningRole[];
  relatedModuleIds: LearningModuleId[];
  relatedLabIds: LearningLabId[];
  relatedRoute?: string;
  applicability: LearningApplicability;
  governance: ContentGovernance;
}

export type FAQItem = FAQItemDraft & FAQItemMetadata;

export interface FAQCategoryDraft {
  id: FAQCategoryId;
  title: string;
  description: string;
  icon: string;
  items: FAQItemDraft[];
}

export type FAQCategory = Omit<FAQCategoryDraft, 'items'> & {
  items: FAQItem[];
};

export interface FAQExperienceLabels {
  lastVerifiedLabel: string;
  sourcesLabel: string;
  relatedLearningLabel: string;
  openFeatureLabel: string;
  configurationNoticeLabel: string;
}

export interface FAQContentDraft {
  title: string;
  subtitle: string;
  searchPlaceholder: string;
  noResultsMessage: string;
  contactTitle: string;
  contactDescription: string;
  categories: FAQCategoryDraft[];
}

export type FAQContent = Omit<FAQContentDraft, 'categories'> & {
  contentVersion: string;
  labels: FAQExperienceLabels;
  categories: FAQCategory[];
  sources: LearningSource[];
};

export type FAQItemMetadataResolver = (
  item: FAQItemDraft,
  categoryId: FAQCategoryId,
) => FAQItemMetadata;

export interface FAQContentExtension {
  contentVersion: string;
  labels: FAQExperienceLabels;
  additionalCategories: FAQCategoryDraft[];
  additionalItemsByCategory: Partial<Record<FAQCategoryId, FAQItemDraft[]>>;
  resolveItemMetadata: FAQItemMetadataResolver;
  sources: LearningSource[];
}
